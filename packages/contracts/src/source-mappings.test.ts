import {expect,it} from "vitest";
import {SourceMappingSaveSchema} from "./source-mappings.js";
const value={id:"11111111-1111-4111-8111-111111111111",expectedVersion:0,sourceApp:"com.android.shell",parserVersion:"kb-v1",accountSuffix:"569",accountId:"22222222-2222-4222-8222-222222222222",enabled:false};
it("allows explicit no-hint mappings, not full numbers or unsafe sources",()=>{
 expect(SourceMappingSaveSchema.safeParse(value).success).toBe(true);
 expect(SourceMappingSaveSchema.safeParse({...value,accountSuffix:null}).success).toBe(true);
 for(const patch of [{accountSuffix:"1234567"},{accountSuffix:"***569"},{sourceApp:"https://host"},{ownerId:"other"},{expectedVersion:-1}])
 expect(SourceMappingSaveSchema.safeParse({...value,...patch}).success).toBe(false);
});
