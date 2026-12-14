import {expect,it} from "vitest";
import {transactionTarget} from "./transaction-target.js";
const a="11111111-1111-4111-8111-111111111111",b="22222222-2222-4222-8222-222222222222";
it("normalizes bounded multi-ID filters but rejects duplicate keys and conflicting legacy fields",()=>{
  expect(transactionTarget(new URLSearchParams({accountIds:`${b},${a}`,review:"uncategorized"})))
    .toBe(`/v1/transactions?accountIds=${a}%2C${b}&review=uncategorized`);
  for(const input of [`accountIds=${a}&accountIds=${b}`,`accountIds=${a},${a}`,`accountId=${a}&accountIds=${b}`,"accountIds=",`categoryIds=${a}&categoryId=${b}`])
    expect(()=>transactionTarget(new URLSearchParams(input))).toThrow();
});
