export function invokeProbeRoutes(steps: {
  classify(): "rule" | "end";
  rule(): "infer" | "validate" | "end";
  infer(): Promise<void>;
  validate(): void;
}): Promise<void>;
