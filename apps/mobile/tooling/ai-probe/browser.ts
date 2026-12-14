import {candidateSchema, runNotificationGraph} from "../../src/collector/notification-graph";

declare const Probe: {
  active(): boolean;
  frame(): string;
  requestInference(): void;
  finish(value: string, kind: string, candidate: string, route: string): void;
};

// Only a schema-checked synthetic candidate may reach the independent native grader.
// The raw answer is neither retained nor sent back to the model.
let kind = "NONE", candidate = "", route = "NONE";
void runNotificationGraph({
  sourcePackage: "com.accountbook.syntheticprobe",
  read: () => JSON.parse(Probe.frame()),
}, {
  current: () => Probe.active(),
  rule: () => null, // The proof must traverse the real model branch on every run.
  infer: () => new Promise(resolve => {
    Object.assign(globalThis, {receiveProbeAnswer: (raw: string) => {
      // Match only a whole, line-delimited block. JSON.parse must consume the entire body.
      const fenced = /^```(?:json)?[ \t]*\r?\n([\s\S]*?)\r?\n[ \t]*```$/i.exec(raw.trim());
      route = fenced ? "UNWRAPPED" : "DIRECT";
      try {
        const value: unknown = JSON.parse(fenced ? fenced[1]! : raw);
        const typed = candidateSchema.safeParse(value);
        kind = typed.success ? "TYPED" : "SCHEMA";
        if (typed.success) candidate = JSON.stringify(typed.data);
        resolve(value);
      } catch {
        kind = !raw.trim() ? "EMPTY" : !fenced && raw.trimStart().startsWith("```") ? "FENCE" : "JSON";
        resolve(null);
      }
    }});
    Probe.requestInference();
  }),
}).then(d => Probe.finish(JSON.stringify(d),kind,candidate,route), () => Probe.finish("{}",kind,candidate,route));
