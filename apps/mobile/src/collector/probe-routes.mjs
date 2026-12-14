import { Annotation, END, START, StateGraph } from "@langchain/langgraph/web";

// The SDK sees route labels only; there is no checkpointer or remote model.
const routes = Annotation.Root({ next: Annotation() });
export async function invokeProbeRoutes(steps) {
  const graph = new StateGraph(routes)
    .addNode("classify", () => ({next: steps.classify()}))
    .addNode("rule", () => ({next: steps.rule()}))
    .addNode("infer", async () => { await steps.infer(); return {next: "validate"}; })
    .addNode("validate", () => { steps.validate(); return {next: "end"}; })
    .addEdge(START, "classify")
    .addConditionalEdges("classify", s => s.next, {rule: "rule", end: END})
    .addConditionalEdges("rule", s => s.next, {infer: "infer", validate: "validate", end: END})
    .addEdge("infer", "validate")
    .addEdge("validate", END)
    .compile();
  await graph.invoke({next: "rule"});
}
