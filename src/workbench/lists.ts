import type { HomeSettings } from '../settings';

export interface ListSetting { name:string; hidden:boolean }

const builtinLists=['工作','阅读','学习'] as const;
export function isManagedSection(name:string|undefined):boolean{return !!name&&!!cleanListName(name);}

export function cleanListName(input:string):string{
 const name=input.trim().replace(/\s+/g,' ');
 if(!name||name.length>40)return '';
 if(/^[#>]/.test(name)||/[|\[\]{}]/.test(name)||name.includes('<!--'))return '';
 return name;
}

export function readLists(settings:HomeSettings):ListSetting[] {
 const raw=settings.featureSettings.lists;
 if(!Array.isArray(raw))return builtinLists.map(name=>({name,hidden:false}));
 const lists:ListSetting[]=[];const seen=new Set<string>();
 const push=(name:string,hidden:boolean)=>{const key=cleanListName(name);if(!key||seen.has(key))return;seen.add(key);lists.push({name:key,hidden});};
 for(const entry of raw)if(entry&&typeof entry==='object'&&typeof (entry as {name?:unknown}).name==='string')push((entry as {name:string}).name,!!(entry as {hidden?:unknown}).hidden);
 return lists;
}

export function writeLists(settings:HomeSettings,lists:ListSetting[]):void{
 settings.featureSettings.lists=lists.map(list=>({name:list.name,hidden:list.hidden}));
}

export function mergeDiscovered(settings:HomeSettings,discovered:Iterable<string>):ListSetting[]|undefined {
 const lists=readLists(settings);const known=new Set(lists.map(list=>list.name));let changed=false;
 for(const name of discovered){const key=cleanListName(name);if(!key||known.has(key))continue;known.add(key);lists.push({name:key,hidden:false});changed=true;}
 return changed?lists:undefined;
}

export function visibleLists(lists:ListSetting[]):ListSetting[]{return lists.filter(list=>!list.hidden);}
