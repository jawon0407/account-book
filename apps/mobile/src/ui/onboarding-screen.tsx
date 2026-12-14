import {useEffect, useState} from "react";
import { Text } from "./app-typography";
import type {Profile} from "@account-book/contracts";
import type {SessionManager} from "../auth/session-manager";
import {errorMessage} from "../api/client-error";
import {Action,FormPage} from "./form-controls";
import {common} from "./theme";
import {hasProfileDecision} from "../profile/device-profile";
import {shouldOfferOptionalProfile} from "../profile/optional-profile";
import {OptionalProfileEditor} from "./optional-profile-editor";
import {initialResidence, ResidenceFields,validResidence} from "./residence-fields";

/** Only the server's rollout flag gates first entry. An older account need not confirm a country to open its ledger. */
export function OnboardingScreen({manager,userId,onDone}:{manager:SessionManager;userId:string;onDone():void}){
  const [profile,setProfile]=useState<Profile|null>(null),[value,choose]=useState(initialResidence());
  const [stage,setStage]=useState<"loading"|"country"|"optional"|"error">("loading");
  const [offer,setOffer]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(""),[revision,reload]=useState(0);
  const ownerReady=()=>{const s=manager.snapshot();return s.status==="ready"&&s.userId===userId;};
  useEffect(()=>{
    let live=true;setStage("loading");setError("");
    void manager.profile().then(async p=>{
      const decided=p.nativeSignupProfileEligible?await hasProfileDecision(userId).catch(()=>true):false;
      if(!live)return;
      const optional=shouldOfferOptionalProfile(p.nativeSignupProfileEligible,decided);
      setProfile(p);setOffer(optional);choose(initialResidence(p.residenceCountry,p.ledgerTimeZone));
      if(p.residenceRequired)setStage("country");else if(optional)setStage("optional");else onDone();
    }).catch(e=>{if(live){setStage("error");setError(errorMessage(e));}});
    return ()=>{live=false;};
  },[manager,userId,onDone,revision]);
  if(stage==="optional")return <OptionalProfileEditor userId={userId} isOwnerReady={ownerReady} onDone={onDone}/>;
  async function save(){if(busy||!profile||!validResidence(value)||!ownerReady())return;
    setBusy(true);setError("");
    try{await manager.updateProfile({residenceCountry:value.country,ledgerTimeZone:value.zone,expectedVersion:profile.version});if(ownerReady()){if(offer)setStage("optional");else onDone();}}
    catch(e){if(ownerReady())setError(errorMessage(e));} finally{setBusy(false);}
  }
  return <FormPage>
    <Text accessibilityRole="header" style={common.title}>내 장부 시작하기</Text>
    {stage==="loading" && <Text style={common.secondary}>장부 설정을 확인하고 있어요.</Text>}
    {stage==="country" && <><Text style={common.body}>거주 국가를 선택해 주세요. 이 지역의 시간을 기준으로 거래 날짜를 기록해요.</Text>
    <ResidenceFields value={value} onChange={choose} disabled={busy}/><Action label={busy?"저장 중…":"확인하고 계속"} disabled={busy||!validResidence(value)} action={()=>void save()}/></>}
    {!!error && <><Text accessibilityRole="alert" style={common.error}>{error}</Text><Action label="설정 다시 불러오기" secondary disabled={busy} action={()=>reload(n=>n+1)}/></>}
  </FormPage>;
}
