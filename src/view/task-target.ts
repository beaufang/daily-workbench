import type { Target } from '../settings';

export interface DestinationView {
 parent?:{path:string;name:string;childTerm:string};
 target?:Target;
 goal?:{title:string};
 goalPath?:string;
 goalSource?:boolean;
 listName?:string;
}

export const DESTINATION_LOADING_TEXT='正在读取写入位置…';
export const PARENT_UNAVAILABLE_TEXT='父任务所在笔记目前不可用。';

export function goalNameFromPath(path:string){
 return path.split('/').pop()?.replace(/\.md$/i,'')??'';
}

export function describeDestination(view:DestinationView){
 if(view.parent){
  if(!view.target)return PARENT_UNAVAILABLE_TEXT;
  return '写入：'+view.parent.path+' · 作为「'+view.parent.name+'」的'+view.parent.childTerm;
 }
 if(!view.target)return DESTINATION_LOADING_TEXT;
 return '写入：'+view.target.path
  +(view.goal?' · 目标「'+view.goal.title+'」'
   :view.goalPath?' · 目标「'+goalNameFromPath(view.goalPath)+'」'
   :view.goalSource?'':' · 清单「'+view.listName+'」');
}

export function destinationFailure(view:{goal?:boolean;goalSource?:boolean}){
 return view.goal||view.goalSource?'请检查目标笔记是否仍在指定目录。':'请启用核心日记，并在工作台设置中允许日记目录。';
}
