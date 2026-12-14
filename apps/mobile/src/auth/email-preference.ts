import type { SessionStorage } from "./session-persistence";

const key = "account-book.remembered-email.v1";
/** Serialize device preference writes independently of login/session storage. */
export class RememberedEmail {
  private generation = 0;
  private writes: Promise<void> = Promise.resolve();
  constructor(private readonly storage: SessionStorage) {}
  async read() {
    await this.writes;
    return this.storage.get(key);
  }
  enable() {
    return ++this.generation;
  }
  disable() {
    ++this.generation;
    return this.queue(() => this.storage.remove(key));
  }
  success(address: string, ticket: number | null) {
    if (ticket === null || ticket !== this.generation) return Promise.resolve();
    return this.queue(async () => {
      if (ticket === this.generation)
        await this.storage.set(key, address.trim());
    });
  }
  private queue(action: () => Promise<void>) {
    const work = this.writes.then(action);
    this.writes = work.catch(() => {});
    return work;
  }
}
