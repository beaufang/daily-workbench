import type { Target } from '../../settings';
import type { BatchTaskNode } from '../../workbench/batch-outline';
import type { WorkbenchRecord } from '../../workbench/parse';
import type { WorkbenchService } from '../../workbench/service';

export interface BatchAddResultInfo {
 list:string;
 goalPath?:string;
 ids:string[];
 total:number;
 undo:()=>Promise<void>;
}

export interface BatchAddOptions {
 list:string;
 parent?:WorkbenchRecord;
 goalPath?:string;
 focused?:boolean;
 source?:WorkbenchService;
 modalTitle?:string;
 created?:(info:BatchAddResultInfo)=>void;
}

export interface BatchCommitInput {
 source:WorkbenchService;
 parent?:WorkbenchRecord;
 goalPath?:string;
 goalName:string;
 defaultList:string;
 roots:BatchTaskNode[];
 target:Target;
}

export interface BatchAddHandle {
 isDirty:()=>boolean;
 isBusy:()=>boolean;
 focusInput:()=>void;
 submit:()=>void;
}
