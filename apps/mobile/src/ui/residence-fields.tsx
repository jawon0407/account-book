import { residenceCountries, zonesForCountry } from "@account-book/contracts";
import { Text } from "./app-typography";
import { ChoiceField } from "./form-controls";
import { common } from "./theme";

export type Residence = { country: string; zone: string };
export function initialResidence(country?: string | null, zone?: string | null): Residence {
  const zones = zonesForCountry(country ?? "");
  return { country: country ?? "", zone: zones.length === 1 ? zones[0]! : zone && zones.includes(zone) ? zone : "" };
}
export function validResidence(value: Residence) { return zonesForCountry(value.country).includes(value.zone); }
const countries = [{ id: null, name: "국가 선택" }, ...residenceCountries.map(c => ({id:c.code, name:c.name}))];
const cities: Record<string,string> = {"Asia/Seoul":"서울", "America/New_York":"뉴욕", "America/Los_Angeles":"로스앤젤레스", "America/Chicago":"시카고", "America/Denver":"덴버", "Pacific/Honolulu":"호놀룰루"};
const label = (z:string) => cities[z] ? cities[z]+" · "+z : z.replaceAll("_"," ");
export function ResidenceFields({value, onChange, disabled}: {value:Residence; onChange:(v:Residence)=>void; disabled:boolean}) {
  const zones = zonesForCountry(value.country);
  return <>
    <ChoiceField label="거주 국가 (필수)" value={value.country || null} options={countries} disabled={disabled} onChange={code => onChange(initialResidence(code))}/>
    {zones.length > 1 ? <ChoiceField label="거주 지역 (필수)" value={value.zone || null} options={[{id:null,name:"지역 선택"},...zones.map(z=>({id:z,name:label(z)}))]} disabled={disabled} onChange={z=>onChange({...value,zone:z??""})}/> :
    value.country ? <Text style={common.secondary}>{zones.length === 1 ? "장부 시간대: "+label(zones[0]!) : "이 국가의 시간대는 아직 제공하지 않아요."}</Text> : null}
  </>;
}
