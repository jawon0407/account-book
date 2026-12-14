import {useEffect,useState} from "react";
import { Modal } from "react-native";
import { Text } from "./app-typography";
import {SafeAreaView} from "react-native-safe-area-context";
import type {Account,Category} from "@account-book/contracts";
import type {SessionManager} from "../auth/session-manager";
import {errorMessage} from "../api/client-error";
import {categoryChoices} from "../ledger/category-label";
import {filterQuery,type FilterDraft,type SearchFilters,type PeriodMode} from "../ledger/transaction-filters";
import {calendarAnchorFor} from "../ledger/register-view";
import {Action,ChoiceField,Field,FormPage} from "./form-controls";
import {MultiChoiceField} from "./multi-choice-field";
import {common} from "./theme";
/** 선택 목록은 본인 API에서 조회한다. 필터는 명시적인 적용 전까지 조회 결과를 바꾸지 않는다. */
export function TransactionFilterScreen({manager,value,onApply,onClose}:{manager:SessionManager;value:SearchFilters;onApply(value:SearchFilters):void;onClose():void}) {
  const [draft,setDraft]=useState<FilterDraft>({accountIds:value.accountIds??[],categoryIds:value.categoryIds??[],mode:value.from||value.to?"range":"all",anchor:"",from:value.from??"",to:value.to??""});
  const [choices,setChoices]=useState<{accounts:Account[];categories:Category[]}|null>(null),[error,setError]=useState("");
  useEffect(()=>{let alive=true;void Promise.all([manager.accounts(true),manager.categories(true),manager.profile()]).then(([accounts,categories,profile])=>{
    if(!alive)return;
    setChoices({accounts:accounts.items,categories:categories.items});
    setDraft(current=>({...current,anchor:calendarAnchorFor(value,profile.ledgerTimeZone??undefined)??""}));
  }).catch(cause=>{if(alive)setError(errorMessage(cause));});return()=>{alive=false;};},[manager]);
  const patch=(value:Partial<FilterDraft>)=>{setDraft(current=>({...current,...value}));setError("");};
  return <Modal visible onRequestClose={onClose} animationType="none"><SafeAreaView style={common.page}><FormPage>
    <Text accessibilityRole="header" style={common.title}>거래 검색</Text>
    <Text style={common.secondary}>계좌·카테고리는 복수 선택, 기간은 한 가지만 선택해요. 대분류에는 소분류 거래도 포함돼요. 날짜는 거래에 저장된 장부 기준 날짜예요.</Text>
    <MultiChoiceField label="계좌" value={draft.accountIds} options={(choices?.accounts??[]).map(row=>({id:row.id,name:`${row.name}${row.archivedAt?" (보관)":""}`}))} disabled={!choices} onChange={accountIds=>patch({accountIds})}/>
    <MultiChoiceField label="카테고리" value={draft.categoryIds} options={categoryChoices(choices?.categories??[]).map(row=>({id:row.id,name:`${row.name}${row.archivedAt?" (보관)":""}`}))} disabled={!choices} onChange={categoryIds=>patch({categoryIds})}/>
    <ChoiceField label="기간" value={draft.mode} disabled={!choices} options={[{id:"all",name:"전체 기간"},{id:"day",name:"1일"},{id:"week",name:"1주 (월~일)"},{id:"month",name:"1개월"},{id:"year",name:"1년"},{id:"range",name:"직접 기간 지정"}]} onChange={mode=>{if(mode)patch({mode:mode as PeriodMode});}}/>
    {draft.mode==="range"?<><Field label="시작일 (YYYY-MM-DD)" value={draft.from} onChangeText={from=>patch({from})} maxLength={10}/><Field label="종료일 (포함)" value={draft.to} onChangeText={to=>patch({to})} maxLength={10}/></>:draft.mode!=="all"?<Field label="기준 날짜 (YYYY-MM-DD)" value={draft.anchor} onChangeText={anchor=>patch({anchor})} maxLength={10}/>:null}
    {error?<Text accessibilityRole="alert" style={common.error}>{error}</Text>:null}
    <Action label="검색 적용" disabled={!choices} action={()=>{try{onApply(filterQuery(draft));}catch{setError("날짜와 선택 항목을 확인해 주세요. 시작일은 종료일보다 늦을 수 없어요.");}}}/>
    <Action label="계좌·카테고리·기간 선택 해제" secondary action={()=>onApply({})}/><Action label="취소" secondary action={onClose}/>
  </FormPage></SafeAreaView></Modal>;
}
