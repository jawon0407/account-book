import {expect,it,vi} from "vitest";
import {z} from "zod";
import {VersionedSettings} from "./versioned-settings";
const schema=z.object({id:z.string(),name:z.string().min(1)});
it("retains uncertain drafts, blocks retry and clears only on explicit refresh",async()=>{
 const write=vi.fn().mockRejectedValue(new Error("lost")),model=new VersionedSettings(async()=>({items:[]}),write,schema);
 await model.load();model.begin({id:"fixed",name:"name"});await model.save();await model.save();
 expect(write).toHaveBeenCalledTimes(1);expect(model.snapshot()).toMatchObject({blocked:true,draft:{id:"fixed"}});
 model.cancel();await model.load();expect(model.snapshot().draft).toBe(null);
});
it("cannot resurrect another account's settings after disposal",async()=>{
 let resolve!:(value:{items:{id:string;name:string}[]})=>void;
 const model=new VersionedSettings<z.infer<typeof schema>,z.infer<typeof schema>>(()=>new Promise(r=>{resolve=r;}),async value=>value,schema);
 const pending=model.load();model.dispose();resolve({items:[{id:"private",name:"private"}]});await pending;
 expect(model.snapshot().items).toEqual([]);expect(model.snapshot().draft).toBe(null);
});
