import type { Hotkey } from 'obsidian';
import type { TextFormat } from './format-text';

export const EDITOR_FORMATS=[
 {id:'editor:toggle-bold',format:{kind:'wrap',marker:'**'},defaults:[{modifiers:['Mod'],key:'B'}]},
 {id:'editor:toggle-italics',format:{kind:'wrap',marker:'*'},defaults:[{modifiers:['Mod'],key:'I'}]},
 {id:'editor:toggle-strikethrough',format:{kind:'wrap',marker:'~~'},defaults:[]},
 {id:'editor:toggle-highlight',format:{kind:'wrap',marker:'=='},defaults:[]},
 {id:'editor:toggle-code',format:{kind:'wrap',marker:'`'},defaults:[]},
 {id:'editor:insert-link',format:{kind:'link'},defaults:[{modifiers:['Mod'],key:'K'}]}
] satisfies {id:string;format:TextFormat;defaults:Hotkey[]}[];

function hotkeys(value:unknown):Hotkey[]|undefined {
 if(!Array.isArray(value))return undefined;
 const result:Hotkey[]=[];
 for(const item of value){
  if(!item||typeof item!=='object')return undefined;
  const entry=item as Record<string,unknown>;
  if(typeof entry.key!=='string'||!Array.isArray(entry.modifiers))return undefined;
  const modifiers:Hotkey['modifiers']=[];
  for(const mod of entry.modifiers as unknown[]){if(mod!=='Mod'&&mod!=='Ctrl'&&mod!=='Meta'&&mod!=='Alt'&&mod!=='Shift')return undefined;modifiers.push(mod);}
  result.push({key:entry.key,modifiers});
 }
 return result;
}
export function effectiveFormatKeys(app:unknown,id:string,fallback:Hotkey[]):Hotkey[] {
 if(!app||typeof app!=='object'||!('hotkeyManager' in app))return fallback;
 const manager=(app as {hotkeyManager?:unknown}).hotkeyManager;if(!manager||typeof manager!=='object')return fallback;
 const api=manager as {getHotkeys?:(id:string)=>unknown;getDefaultHotkeys?:(id:string)=>unknown};
 try{
  if(typeof api.getHotkeys==='function'){
   const custom=hotkeys(api.getHotkeys(id));if(custom)return custom;
  }
  if(typeof api.getDefaultHotkeys==='function')return hotkeys(api.getDefaultHotkeys(id))??fallback;
 }catch{return fallback;}
 return fallback;
}
export function matchesHotkey(event:Pick<KeyboardEvent,'key'|'ctrlKey'|'metaKey'|'altKey'|'shiftKey'>,hotkey:Hotkey,mac:boolean){
 const mods=new Set(hotkey.modifiers.map(mod=>mod==='Mod'?(mac?'Meta':'Ctrl'):mod));
 return event.key.toLowerCase()===hotkey.key.toLowerCase()&&event.ctrlKey===mods.has('Ctrl')&&event.metaKey===mods.has('Meta')&&event.altKey===mods.has('Alt')&&event.shiftKey===mods.has('Shift');
}
