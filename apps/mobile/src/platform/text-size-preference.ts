export type TextSizePreference = "system" | "large" | "extraLarge";
export const sizeOptions = [{ id:"system", label:"기기 설정 따름" },{id:"large",label:"크게"},{id:"extraLarge",label:"더 크게"}] as const;
export const fontFactor = (p:TextSizePreference) => ({system:1,large:1.2,extraLarge:1.4})[p];
export class TextPreferenceStore {
  private value: TextSizePreference = "system";
  private changed = 0;
  private listeners = new Set<()=>void>();
  constructor(private io:{read():Promise<string|null>;write(v:TextSizePreference):Promise<void>}) {}
  snapshot = () => this.value;
  subscribe = (listener:()=>void) => { this.listeners.add(listener); return ()=>{this.listeners.delete(listener);}; };
  private set(v:TextSizePreference){this.value=v; this.listeners.forEach(l=>l());}
  async restore() {const rev=this.changed;const raw=await this.io.read(); if(rev===this.changed)this.set(sizeOptions.find(o=>o.id===raw)?.id??"system");}
  async apply(v:TextSizePreference) {const rev=++this.changed; await this.io.write(v); if(rev===this.changed)this.set(v);}
}
const key="accountbook.device.text-size.v1";
export const textPreferences=new TextPreferenceStore({
  async read(){return (await import("expo-secure-store")).getItemAsync(key);},
  async write(v){await (await import("expo-secure-store")).setItemAsync(key,v);}
});
