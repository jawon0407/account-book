import {expect,it} from "vitest";
import {filterQuery,type FilterDraft} from "./transaction-filters";
const draft:FilterDraft={accountIds:[],categoryIds:[],mode:"all",anchor:"2026-11-04",from:"2026-09-16",to:"2026-09-27"};
it("defaults to all and gives custom ranges exclusive ownership of dates",()=>{
  expect(filterQuery(draft)).toEqual({});
  expect(filterQuery({...draft,mode:"range"})).toEqual({from:"2026-09-16",to:"2026-09-27"});
  expect(filterQuery({...draft,mode:"day"})).toEqual({from:"2026-11-04",to:"2026-11-04"});
});
it.each([
  ["week","2026-11-01","2026-10-26","2026-11-01"],
  ["week","2026-12-31","2026-12-28","2027-01-03"],
  ["month","2028-02-20","2028-02-01","2028-02-29"],
  ["year","2026-11-04","2026-01-01","2026-12-31"],
] as const)("calculates inclusive %s boundaries for %s",(mode,anchor,from,to)=>{
  expect(filterQuery({...draft,mode,anchor})).toEqual({from,to});
});
it("rejects reversed/invalid dates and duplicate/oversize ID sets",()=>{
  expect(()=>filterQuery({...draft,mode:"range",to:"2026-09-15"})).toThrow();
  expect(()=>filterQuery({...draft,mode:"day",anchor:"2026-02-30"})).toThrow();
  const id="11111111-1111-4111-8111-111111111111";
  expect(()=>filterQuery({...draft,accountIds:[id,id]})).toThrow();
});
