import {expect,it} from "vitest";
import {SourceMappingSaveSchema} from "./source-mappings.js";
const value={id:"11111111-1111-4111-8111-111111111111",expectedVersion:0,sourceApp:"com.android.shell",parserVersion:"kb-v1",accountSuffix:"569",accountId:"22222222-2222-4222-8222-222222222222",enabled:false};
it("allows explicit no-hint mappings, not full numbers or unsafe sources",()=>{
 expect(SourceMappingSaveSchema.safeParse(value).success).toBe(true);
 expect(SourceMappingSaveSchema.safeParse({...value,accountSuffix:null}).success).toBe(true);
 for(const patch of [{accountSuffix:"1234567"},{accountSuffix:"***569"},{sourceApp:"https://host"},{ownerId:"other"},{expectedVersion:-1}])
 expect(SourceMappingSaveSchema.safeParse({...value,...patch}).success).toBe(false);
});

it.each([
  "com.kakao.talk",
  "com.samsung.android.messaging",
  "com.google.android.apps.messaging",
  "com.android.messaging",
  "com.android.mms",
])("only allows a disabled update request for retired source %s", (sourceApp) => {
  const retired = { ...value, sourceApp };
  expect(SourceMappingSaveSchema.safeParse(retired).success).toBe(false);
  expect(SourceMappingSaveSchema.safeParse({
    ...retired, expectedVersion: 1, enabled: true,
  }).success).toBe(false);
  expect(SourceMappingSaveSchema.safeParse({
    ...retired, expectedVersion: 1,
  }).success).toBe(true);
});

it("keeps the message format available only to the synthetic shell", () => {
  const message = { ...value, parserVersion: "financial-message-v1", enabled: true };
  expect(SourceMappingSaveSchema.safeParse(message).success).toBe(true);
  expect(SourceMappingSaveSchema.safeParse({
    ...message, sourceApp: "com.kbstar.kbbank",
  }).success).toBe(false);
  expect(SourceMappingSaveSchema.safeParse({
    ...message, sourceApp: "com.kbstar.kbbank", parserVersion: "kb-v1",
  }).success).toBe(true);
});
