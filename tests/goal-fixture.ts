import { HomeDataService } from '../src/data-service';
import { defaultSettings } from '../src/settings';
import type { SafeStore } from '../src/source';
import { LongTermGoals } from '../src/workbench/long-term-goals';

export function goalFixture(path:string,text:string){
 const files:Record<string,string>={[path]:text};
 const store:SafeStore={
  async children(){return Object.keys(files).map(path=>({path,folder:false}));},
  async read(p){return files[p];},
  async stat(p){return p in files?{path:p,folder:false}:p.endsWith('.md')?null:{path:p,folder:true};},
  async process(p,apply){return files[p]=apply(files[p]);},
  async create(p,text){files[p]=text;},
  async trash(p){delete files[p];},
  async mkdir(){},async metadata(){return {};}
 };
 const data=new HomeDataService(store,defaultSettings());
 const goals=new LongTermGoals(data,{
  parse:source=>Object.fromEntries(source.trim().split(/\r?\n/).map(row=>row.split(': '))),
  stringify:()=>{throw Error('禁止重排 YAML');}
 },()=>false);
 return {goals,files,data,store,goal:async()=>(await goals.list())[0]};
}
