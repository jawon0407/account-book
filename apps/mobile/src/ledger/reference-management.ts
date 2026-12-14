import {
  CreateAccountInputSchema, CreateCategoryInputSchema, UpdateAccountInputSchema, UpdateCategoryInputSchema,
  type Account, type Category, type AccountKind, type CategoryKind,
} from "@account-book/contracts";
import type { SessionManager } from "../auth/session-manager";
import { ClientError, errorMessage } from "../api/client-error";

export type ReferenceScope = "accounts" | "categories";
export type ReferenceRow = Account | Category;
export type ReferenceDraft = { original: ReferenceRow | null; name: string; kind: AccountKind | CategoryKind; key: string; parentId: string | null };
type Manager = Pick<SessionManager, "accounts" | "categories" | "createAccount" | "updateAccount" | "archiveAccount" |
  "createCategory" | "updateCategory" | "archiveCategory">;
export type ReferenceState = Readonly<{ items: ReferenceRow[]; loading: boolean; saving: boolean;
  loaded: boolean; draft: ReferenceDraft | null; error: string; notice: string; blocked: boolean }>;

/** 관리 화면의 비동기 수명. 원장/잔액은 수정하지 않고 생성·이름 변경·보관만 수행한다. */
export class ReferenceManagement {
  private state: ReferenceState = { items: [], loading: false, saving: false, loaded: false, draft: null, error: "", notice: "", blocked: false };
  private listeners = new Set<() => void>();
  private generation = 0;
  private disposed = false;
  public constructor(private readonly manager: Manager, public readonly scope: ReferenceScope, private readonly uuid: () => string) {}
  public snapshot = () => this.state;
  public subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  /** React 개발 모드의 effect 재설정에서도 새 조회만 허용한다. */
  public activate() { this.disposed = false; }
  /** 화면 종료 후 결과가 입력/목록에 반영되지 않도록 모든 진행 중 응답을 무효화한다. */
  public dispose() { this.disposed = true; this.generation++; this.listeners.clear(); }
  private publish(patch: Partial<ReferenceState>) {
    if (this.disposed) return;
    this.state = { ...this.state, ...patch }; this.listeners.forEach(listener => listener());
  }
  /** 보관 항목까지 조회한다. 오래된 목록 요청은 최신 요청을 덮어쓸 수 없다. */
  public async load() {
    if (this.disposed || this.state.saving || this.state.draft) return;
    const generation = ++this.generation;
    this.publish({ loading: true, error: "", loaded: false });
    try {
      const result = await this.manager[this.scope](true);
      if (generation === this.generation) this.publish({ items: result.items, loaded: true });
    } catch (cause) {
      if (generation === this.generation) this.publish({ items: [], error: errorMessage(cause) });
    } finally { if (generation === this.generation) this.publish({ loading: false }); }
  }
  /** @param row 생략하면 새 항목, 전달하면 목록에서 선택한 활성 항목만 편집한다. */
  public begin(row?: ReferenceRow) {
    if (this.disposed || this.state.loading || this.state.saving || !this.state.loaded || this.state.draft) return;
    if (row && (row.archivedAt !== null || !this.state.items.some(item => item.id === row.id && item.version === row.version))) return;
    this.publish({ draft: { original: row ?? null, name: row?.name ?? "", kind: row?.kind ?? (this.scope === "accounts" ? "bank" : "expense"), key: this.uuid(), parentId: row && "parentId" in row ? row.parentId ?? null : null }, error: "", notice: "", blocked: false });
  }
  public edit(patch: Partial<Pick<ReferenceDraft, "name" | "kind" | "parentId">>) {
    if (this.disposed || this.state.saving || this.state.blocked || !this.state.draft) return;
    if (this.state.draft.original && (patch.kind !== undefined || patch.parentId !== undefined)) return;
    this.publish({ draft: { ...this.state.draft, ...patch, ...(patch.kind && patch.kind !== this.state.draft.kind ? {parentId:null} : {}) }, error: "" });
  }
  public changed() { const d = this.state.draft; return Boolean(d && (!d.original ? d.name.trim() : d.name.trim() !== d.original.name)); }
  /** 결과 불명 이후에는 다시 조회한 목록에서 확인하도록 한다. 새로운 생성 키로 자동 재시도하지 않는다. */
  public cancel() {
    if (this.state.saving) return;
    const uncertain = this.state.blocked;
    this.publish({ draft: null, blocked: false, error: "", notice: uncertain ? "저장됐을 수 있어요. 목록에서 같은 항목이 있는지 확인한 뒤 새로 만들어 주세요." : this.state.notice });
    void this.load();
  }
  public async save() {
    const draft = this.state.draft;
    if (this.disposed || !draft || this.state.saving || this.state.blocked || !this.changed()) return;
    const original = draft.original, name = draft.name.trim();
    const value = this.scope === "accounts"
      ? original ? UpdateAccountInputSchema.safeParse({ name, expectedVersion: original.version }) : CreateAccountInputSchema.safeParse({ name, kind: draft.kind, idempotencyKey: draft.key })
      : original ? UpdateCategoryInputSchema.safeParse({ name, expectedVersion: original.version }) : CreateCategoryInputSchema.safeParse({ name, kind: draft.kind, idempotencyKey: draft.key, sortOrder: 0, ...(draft.parentId ? {parentId:draft.parentId} : {}) });
    if (!value.success) { this.publish({ error: this.scope === "accounts" ? "계좌 이름을 1~80자로 입력해 주세요." : "카테고리 이름을 1~50자로 입력해 주세요." }); return; }
    await this.write(async () => {
      if (this.scope === "accounts") return original
        ? this.manager.updateAccount(original.id, UpdateAccountInputSchema.parse(value.data))
        : this.manager.createAccount(CreateAccountInputSchema.parse(value.data));
      return original ? this.manager.updateCategory(original.id, UpdateCategoryInputSchema.parse(value.data))
        : this.manager.createCategory(CreateCategoryInputSchema.parse(value.data));
    }, "저장했습니다.");
  }
  /** @param row 중앙 확인창에서 사용자가 보관을 승인한 기존 항목. */
  public async archive(row: ReferenceRow) {
    if (this.disposed || this.state.loading || this.state.saving || !this.state.loaded || this.state.draft || row.archivedAt !== null) return;
    if (!this.state.items.some(item => item.id === row.id && item.version === row.version)) return;
    await this.write(() => this.scope === "accounts" ? this.manager.archiveAccount(row.id, { expectedVersion: row.version })
      : this.manager.archiveCategory(row.id, { expectedVersion: row.version }), "보관했습니다. 기존 거래는 유지돼요.");
  }
  private async write(operation: () => Promise<ReferenceRow>, notice: string) {
    const generation = ++this.generation;
    this.publish({ saving: true, error: "" });
    try {
      const row = await operation();
      if (generation !== this.generation || this.disposed) return;
      const found = this.state.items.some(item => item.id === row.id);
      this.publish({ items: found ? this.state.items.map(item => item.id === row.id ? row : item) : [...this.state.items, row], draft: null, blocked: false, notice });
    } catch (cause) {
      if (generation !== this.generation || this.disposed) return;
      const definite = cause instanceof ClientError && ["LEDGER_VALIDATION_FAILED", "AUTH_RATE_LIMITED"].includes(cause.code);
      const conflict = cause instanceof ClientError && cause.code === "LEDGER_VERSION_CONFLICT";
      this.publish({ blocked: !definite, loaded: this.state.draft ? this.state.loaded : false,
        error: conflict ? "다른 곳에서 수정했어요. 목록을 새로 확인한 뒤 다시 열어 주세요."
          : definite ? "입력 또는 요청 한도를 확인한 뒤 다시 시도해 주세요."
          : "처리 결과를 확정할 수 없어요. 저장됐을 수도 있으니 목록을 새로 확인해 주세요." });
    } finally { if (generation === this.generation) this.publish({ saving: false }); }
  }
}
