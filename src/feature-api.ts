import type { App } from 'obsidian';
import type { HomeDataService } from './data-service';
import type { CaptureService } from './capture-service';
import type { MessageKey } from './i18n';
import type { HomeSettings, Target } from './settings';
interface FeatureContext {
 app:App; data:HomeDataService; settings:HomeSettings;
 save():Promise<void>; refresh():void; openTarget(target:Target):Promise<void>;
 t(key:MessageKey):string;
 button(parent:HTMLElement,label:string,action:()=>unknown):HTMLButtonElement;
 text(parent:HTMLElement,text:string,className?:string):HTMLElement;
}
export interface FeatureHost extends FeatureContext {
 readonly manifest:{id:string};
 capture:CaptureService;
 registerAction(id:string,label:string,action:()=>unknown):void;
 registerCommand(id:string,name:string,callback:()=>unknown):void;
 registerDaily(action:(date?:string)=>Promise<void>):void;
}
export type RegisterFeature=(host:FeatureHost)=>void;
export function openSettings(app:App,id:string){const setting=(app as App&{setting:{open():void;openTabById(id:string):void}}).setting;setting.open();setting.openTabById(id);}
