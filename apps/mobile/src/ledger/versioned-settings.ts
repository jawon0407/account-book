import type {z} from "zod";
import {errorMessage} from "../api/client-error";
export type SettingsState<T,D>={items:T[];draft:D|null;loading:boolean;saving:boolean;loaded:boolean;blocked:boolean;error:string};
/** 설정 초안은 계정별 메모리에 유지한다. 응답 유실/충돌은 재전송하지 않고 목록 재확인을 요구한다. */
export class VersionedSettings<T extends {id:string},D> {
  private state:SettingsState<T,D>={items:[],draft:null,loading:false,saving:false,loaded:false,blocked:false,error:""};
  private listeners=new Set<()=>void>(); private generation=0; private disposed=false;
  constructor(private readonly list:()=>Promise<{items:T[]}>,private readonly write:(draft:D)=>Promise<T>,private readonly schema:z.ZodType<D>) {}
  snapshot=()=>this.state;
  subscribe=(listener:()=>void)=>{this.listeners.add(listener);return()=>{this.listeners.delete(listener);};};
  private publish(patch:Partial<SettingsState<T,D>>){if(this.disposed)return;this.state={...this.state,...patch};this.listeners.forEach(l=>l());}
  async load(){if(this.disposed||this.state.saving||this.state.draft)return;const generation=++this.generation;
    this.publish({loading:true,loaded:false,error:""});
    try{const result=await this.list();if(generation===this.generation)this.publish({items:result.items,loaded:true});}
    catch(error){if(generation===this.generation)this.publish({items:[],error:errorMessage(error)});}
    finally{if(generation===this.generation)this.publish({loading:false});}}
  begin(draft:D){if(!this.disposed&&this.state.loaded&&!this.state.saving&&!this.state.draft)this.publish({draft,blocked:false,error:""});}
  edit(patch:Partial<D>){if(this.state.draft&&!this.state.saving&&!this.state.blocked)this.publish({draft:{...this.state.draft,...patch},error:""});}
  cancel(){if(this.state.saving)return;this.publish({draft:null,blocked:false,error:""});void this.load();}
  async save(){if(this.disposed||!this.state.draft||this.state.saving||this.state.blocked)return;
    const parsed=this.schema.safeParse(this.state.draft);if(!parsed.success){this.publish({error:"입력한 조건과 연결할 항목을 확인해 주세요."});return;}
    const generation=++this.generation;this.publish({saving:true,error:""});
    try{const row=await this.write(parsed.data);if(generation===this.generation)this.publish({items:[row,...this.state.items.filter(i=>i.id!==row.id)],draft:null});}
    catch{if(generation===this.generation)this.publish({blocked:true,error:"저장 결과를 확인해 주세요. 목록으로 돌아가 새로 확인한 뒤 수정할 수 있어요."});}
    finally{if(generation===this.generation)this.publish({saving:false});}}
  dispose(){this.disposed=true;this.generation++;this.state={items:[],draft:null,loading:false,saving:false,loaded:false,blocked:false,error:""};this.listeners.clear();}
}
