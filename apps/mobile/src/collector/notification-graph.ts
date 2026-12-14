import { invokeProbeRoutes } from "./probe-routes.mjs";
import { z } from "zod";

export interface GraphFrame { title: string; body: string }
export interface GraphInput { sourcePackage: string; read(): GraphFrame }
export const candidateSchema = z.object({
  direction: z.enum(["IN", "OUT"]),
  amountKrw: z.number().int().positive().max(999_999_999_999),
  counterparty: z.string().min(1).max(80).nullable(),
}).strict();
export type GraphCandidate = z.infer<typeof candidateSchema>;
export interface GraphDependencies {
  current(): boolean;
  rule(frame: GraphFrame): GraphCandidate | null;
  infer(frame: GraphFrame): Promise<unknown>;
}
export type GraphDecision =
  | { decision: "IGNORE" | "REMIND" | "REVIEW_NO_POST" }
  | ({ decision: "STORE" | "STORE_NEEDS_METADATA"; source: "RULE" | "ON_DEVICE_AI" } & GraphCandidate);

const review = { decision: "REVIEW_NO_POST" } as const;
const ignore = { decision: "IGNORE" } as const;

// Accept only the synthetic KRW evidence grammar. A plausible number anywhere
// in the message (especially after 잔액) is not evidence for the movement.
function verify(frame: GraphFrame, output: unknown, source: "RULE" | "ON_DEVICE_AI"): GraphDecision {
  const parsed = candidateSchema.safeParse(output);
  if (!parsed.success) return review;
  const tokens = [...(frame.title + "\n" + frame.body).matchAll(
    /(입금|출금)[ \t]*([1-9][0-9]{0,2}(?:,[0-9]{3})+|[1-9][0-9]*)원?(?=\s|$)/gu,
  )];
  const {direction, amountKrw, counterparty} = parsed.data;
  if (!tokens.length || tokens.some(t =>
    (t[1] === "입금" ? "IN" : "OUT") !== direction || Number(t[2]!.replaceAll(",", "")) !== amountKrw)) return review;
  // Counterparty is optional. Do not accept an owner or an arbitrary substring
  // merely because it occurs somewhere in the input.
  const observed = /^([^\r\n]{1,80}?)\s+(?:오픈뱅킹|체크카드|전자금융)(?:입금|출금)\s*[0-9]/u.exec(frame.body)?.[1];
  const name = counterparty === observed ? counterparty : null;
  return {decision: name ? "STORE" : "STORE_NEEDS_METADATA", source, direction, amountKrw, counterparty: name};
}

/** Dry-run verifier for the isolated probe, not a production collector or writer.
 * No text, model answer or name is passed through LangGraph state or checkpoints. */
export async function runNotificationGraph(input: GraphInput, deps: GraphDependencies): Promise<GraphDecision> {
  if (input.sourcePackage !== "com.accountbook.syntheticprobe" || !deps.current()) return ignore;
  let frame: GraphFrame | undefined;
  let candidate: unknown;
  let result: GraphDecision = review;
  let source: "RULE" | "ON_DEVICE_AI" = "RULE";
  try {
    await invokeProbeRoutes({
    classify() {
      if (!deps.current()) { result = ignore; return "end"; }
      frame = input.read();
      const text = frame.title + "\n" + frame.body;
      if (frame.title.length > 100 || frame.body.length > 2048 || /인증번호|인증코드|OTP|광고|승인|취소/iu.test(text)) result = ignore;
      else if (/결제\s*예정\s*금액/u.test(text)) result = {decision:"REMIND"};
      else if (/예정|실패|한도\s*안내/u.test(text)) result = ignore;
      else if (/입금|출금/u.test(text)) return "rule";
      else result = ignore;
      return "end";
    },
    rule() {
      if (!deps.current()) return "end";
      candidate = deps.rule(frame!);
      return candidate ? "validate" : "infer";
    },
    async infer() {
      if (deps.current()) { source = "ON_DEVICE_AI"; candidate = await deps.infer(frame!); }
    },
    validate() {
      if (deps.current()) result = verify(frame!, candidate, source);
    },
    });
    return deps.current() ? result : ignore;
  } catch {
    return deps.current() ? review : ignore;
  } finally { frame = undefined; candidate = undefined; }
}
