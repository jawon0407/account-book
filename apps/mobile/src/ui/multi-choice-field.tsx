import {useState} from "react";
import { FlatList, Modal, Pressable, View } from "react-native";
import { Text } from "./app-typography";
import {SafeAreaView} from "react-native-safe-area-context";
import {Action} from "./form-controls";
import {common} from "./theme";
/** 선택 없음은 전체. 전체라는 가짜 ID를 저장하지 않으며 최대 30개만 요청한다. */
export function MultiChoiceField({label,value,options,disabled,onChange}:{label:string;value:string[];options:{id:string;name:string}[];disabled:boolean;onChange(value:string[]):void}) {
  const [open,setOpen]=useState(false);
  return <View style={{gap:8}}>
    <Action label={`${label}: ${value.length ? `${value.length}개 선택` : "전체"}`} secondary disabled={disabled} action={()=>setOpen(true)}/>
    <Modal visible={open} onRequestClose={()=>setOpen(false)} animationType="none"><SafeAreaView style={common.page}>
      <View style={[common.container,{flex:1,gap:16,paddingTop:16}]}>
        <Text accessibilityRole="header" style={common.title}>{label}</Text>
        <Text style={common.secondary}>최대 30개를 선택할 수 있어요. 선택을 지우면 전체를 조회해요.</Text>
        <Action label="전체 (선택 지우기)" secondary action={()=>onChange([])}/>
        <FlatList data={options} keyExtractor={row=>row.id} renderItem={({item})=>{
          const checked=value.includes(item.id),locked=!checked&&value.length>=30;
          return <Pressable accessibilityRole="checkbox" accessibilityState={{checked,disabled:locked}} disabled={locked}
            style={[common.input,{marginBottom:8,justifyContent:"center"}]}
            onPress={()=>onChange(checked?value.filter(id=>id!==item.id):[...value,item.id])}>
            <Text style={common.body}>{checked?"✓ ":""}{item.name}</Text>
          </Pressable>;
        }}/>
        <Action label="선택 완료" action={()=>setOpen(false)}/>
      </View>
    </SafeAreaView></Modal>
  </View>;
}
