import {useState,useSyncExternalStore} from "react";
import {Alert, Pressable, View} from "react-native";
import type {SessionManager} from "../auth/session-manager";
import {sizeOptions,textPreferences} from "../platform/text-size-preference";
import {Action,FormPage} from "./form-controls";
import {Text} from "./app-typography";
import {common,colors} from "./theme";

export function EnvironmentSettingsScreen({manager,onBack}:{manager:SessionManager;onBack:()=>void}){
  const saved=useSyncExternalStore(textPreferences.subscribe,textPreferences.snapshot);
  const [draft,select]=useState(saved), [busy,setBusy]=useState(false), [error,setError]=useState("");
  async function apply(){if(busy)return;setBusy(true);setError("");try{await textPreferences.apply(draft);}catch{setError("글자 크기를 저장하지 못했어요. 다시 시도해 주세요.");}finally{setBusy(false);}}
  const state=manager.snapshot();
  function logout(){Alert.alert("로그아웃할까요?","이 기기에서 현재 계정의 장부를 닫아요.",[{text:"취소",style:"cancel"},{text:"로그아웃",style:"destructive",onPress:()=>{if(manager.snapshot()===state)void manager.signOut().catch(()=>setError("로그아웃 상태를 확인해 주세요."));}}]);}
  return <FormPage>
    <Action label="내 정보로 돌아가기" secondary action={onBack}/>
    <Text accessibilityRole="header" style={common.title}>환경 설정</Text>
    <View style={{gap:8}}><Text style={common.title}>글자 크기</Text><Text style={common.secondary}>이 기기의 가계부에만 적용돼요.</Text></View>
    <View accessibilityRole="radiogroup">{sizeOptions.map(o=><Pressable key={o.id} disabled={busy} accessibilityRole="radio" accessibilityState={{checked:draft===o.id}} onPress={()=>select(o.id)} style={{minHeight:52,flexDirection:"row",alignItems:"center",gap:12}}>
      <View style={{width:22,height:22,borderRadius:11,borderWidth:2,borderColor:draft===o.id?colors.primary:colors.outline,alignItems:"center",justifyContent:"center"}}>{draft===o.id && <View style={{width:12,height:12,borderRadius:6,backgroundColor:colors.primary}}/>}</View>
      <Text style={common.body}>{o.label}</Text></Pressable>)}</View>
    <View style={{gap:8,padding:16,borderRadius:12,backgroundColor:colors.surface,borderWidth:1,borderColor:colors.outline}}>
      <Text style={common.secondary}>미리보기</Text><Text previewSize={draft} style={[common.body,{fontSize:18,lineHeight:27}]}>이번 달 지출 123,450원</Text></View>
    {!!error && <Text accessibilityRole="alert" style={common.error}>{error}</Text>}
    <Action label={busy?"저장 중…":"적용"} disabled={busy||draft===saved} action={()=>void apply()}/>
    <Action secondary label="로그아웃" action={logout}/>
  </FormPage>;
}
