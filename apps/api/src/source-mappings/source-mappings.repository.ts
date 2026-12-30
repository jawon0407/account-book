import {SourceMappingSchema,SourceMappingSaveSchema,notificationMappingRestriction,type SourceMappingSave} from "@account-book/contracts";
import {CoreError} from "../core/core-error.js";
import {input} from "../core/validation.js";
import {boundedRows,isoTimestamp,safeInteger} from "../core/serialization.js";
import {UserDatabase,type DbClient} from "../core/user-database.js";
function mapping(row:Record<string,unknown>) {
  return SourceMappingSchema.parse({id:row.id,sourceApp:row.source_app,parserVersion:row.parser_version,
    accountSuffix:row.account_suffix,accountId:row.account_id,enabled:row.enabled,version:safeInteger(row.version),updatedAt:isoTimestamp(row.updated_at)});
}
/** 앱 출처는 은행 소유권 증거가 아니다. 사용자가 명시적으로 저장한 연결만 적용한다. */
export class SourceMappingsRepository {
  constructor(private readonly database:UserDatabase){}
  list(userId:string) {return this.database.run(userId,async client=>({items:boundedRows((await client.query(
    "select * from finance.notification_source_mappings where user_id=$1 order by updated_at desc,id limit 1001",[userId])).rows).map(mapping)}));}
  /** expectedVersion=0은 새 연결. 응답 유실 때 같은 ID/버전으로 덮어쓰지 않고 목록 확인을 요구한다. */
  save(userId:string,raw:SourceMappingSave) {
    const value=input(SourceMappingSaveSchema,raw);
    return this.database.run(userId,async client=>{
      // 다른 ID의 동시 생성도 직렬화하고 접수/규칙 저장과 사용자→계좌 잠금 순서를 맞춘다.
      await client.query('select user_id from "user".users where user_id=$1 for update',[userId]);
      await client.query("select pg_advisory_xact_lock(hashtextextended($1,0))",[`${userId}:source-mapping:${value.id}`]);
      const old=(await client.query<{
        version:string;source_app:string;parser_version:string;account_suffix:string|null;account_id:string;
      }>("select version,source_app,parser_version,account_suffix,account_id from finance.notification_source_mappings where user_id=$1 and id=$2 for update",[userId,value.id])).rows[0];
      if((old?safeInteger(old.version):0)!==value.expectedVersion)throw new CoreError("LEDGER_VERSION_CONFLICT",409);
      const wasRetired=old && notificationMappingRestriction(old.source_app,old.parser_version);
      if(wasRetired || notificationMappingRestriction(value.sourceApp,value.parserVersion)){
        if(!old || value.enabled || old.source_app!==value.sourceApp || old.parser_version!==value.parserVersion ||
          old.account_suffix!==value.accountSuffix || old.account_id!==value.accountId)
          throw new CoreError("LEDGER_VALIDATION_FAILED",400);
        const result=await client.query("update finance.notification_source_mappings set enabled=false where user_id=$1 and id=$2 returning *",[userId,value.id]);
        return mapping(result.rows[0]);
      }
      // 비활성 연결도 목록에 남는다. 한도에서는 신규 생성만 막고 기존 수정은 허용한다.
      if(!old && (await client.query("select 1 from finance.notification_source_mappings where user_id=$1 offset $2 limit 1",[userId,999])).rowCount)
        throw new CoreError("LEDGER_VALIDATION_FAILED",400);
      const account=(await client.query("select archived_at from finance.accounts where user_id=$1 and id=$2 for update",[userId,value.accountId])).rows[0];
      if(!account)throw new CoreError("LEDGER_NOT_FOUND",404);
      if(value.enabled && account.archived_at!==null)throw new CoreError("LEDGER_ACCOUNT_UNAVAILABLE",409);
      const result=await client.query(`insert into finance.notification_source_mappings(user_id,id,source_app,parser_version,account_suffix,account_id,enabled)
        values($1,$2,$3,$4,$5,$6,$7) on conflict(user_id,id) do update set source_app=excluded.source_app,parser_version=excluded.parser_version,
        account_suffix=excluded.account_suffix,account_id=excluded.account_id,enabled=excluded.enabled returning *`,
      [userId,value.id,value.sourceApp,value.parserVersion,value.accountSuffix,value.accountId,value.enabled]);
      return mapping(result.rows[0]);
    });
  }
}
/** 동일 출처·형식·단서의 활성 연결이 한 계좌만 가리킬 때만 지정한다. null 단서는 명시적 기본 연결끼리만 비교한다. */
export async function resolveSourceAccount(client:DbClient,userId:string,sourceApp:string,parserVersion:string,accountSuffix:string|null):Promise<{accountId:string|null;reason:"matched"|"no_match"|"ambiguous"|"archived"}> {
  const rows=await client.query(`select distinct m.account_id from finance.notification_source_mappings m
    join finance.accounts a on a.id=m.account_id and a.user_id=m.user_id and a.archived_at is null
    where m.user_id=$1 and m.enabled and m.source_app=$2 and m.parser_version=$3 and m.account_suffix is not distinct from $4::text limit 2`,
  [userId,sourceApp,parserVersion,accountSuffix]);
  if(rows.rows.length>1)return {accountId:null,reason:"ambiguous"};
  if(rows.rows.length===0){
    const old=await client.query("select 1 from finance.notification_source_mappings where user_id=$1 and enabled and source_app=$2 and parser_version=$3 and account_suffix is not distinct from $4::text limit 1",[userId,sourceApp,parserVersion,accountSuffix]);
    return {accountId:null,reason:old.rowCount?"archived":"no_match"};
  }
  const id=rows.rows[0].account_id as string;
  const account=await client.query("select id from finance.accounts where user_id=$1 and id=$2 and archived_at is null for update",[userId,id]);
  return account.rowCount===1?{accountId:id,reason:"matched"}:{accountId:null,reason:"archived"};
}
