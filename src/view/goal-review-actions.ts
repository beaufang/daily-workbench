import { setTooltip } from 'obsidian';
import type HomePlugin from '../main';
import { SourceError } from '../source';
import { splitReviewTasks, type GoalEvidence, type GoalReviewSnapshot } from '../workbench/goal-reviews';
import type { LongTermGoal } from '../workbench/long-term-goals';
import { button, errorText, icon, node } from './dom';

export function reviewBody(plugin:HomePlugin,parent:HTMLElement,review:GoalReviewSnapshot,label:string){
 const full=node('details',parent);
 node('summary',full,'',label);
 const detail=node('div',full,'wb-goal-review-detail');
 if(!review.noteLink)detail.textContent=plugin.data.sanitize(review.body,review.path).text;
 else full.addEventListener('toggle',()=>{
  if(!full.open)return;
  void plugin.goals.fullReview(review).then(snapshot=>{
   detail.textContent=plugin.data.sanitize(snapshot.body,snapshot.path).text;
  }).catch(error=>{detail.textContent=errorText(error);});
 });
}

export function reviewTaskEditor(plugin:HomePlugin,parent:HTMLElement,goal:LongTermGoal,adjustment:string,compact:boolean,changed:()=>Promise<void>){
 const t=plugin.t.bind(plugin);
 const panel=node(compact?'details':'section',parent,'wb-goal-convert');
 node(compact?'summary':'h4',panel,'',t('reviewConvert'));
 const rows=node('div',panel,'wb-goal-task-rows');
 const fields=new Map<HTMLInputElement,HTMLInputElement>();
 const add=(title:string)=>{
  const row=node('div',rows,'wb-goal-task-row');
  const check=node('input',row);check.type='checkbox';check.checked=true;
  const input=node('input',row);
  input.type='text';input.value=title;input.placeholder=t('reviewTaskTitle');input.setAttribute('aria-label',input.placeholder);
  const label=()=>check.setAttribute('aria-label',t('reviewConvert')+' · '+(input.value||input.placeholder));
  input.addEventListener('input',label);label();
  fields.set(input,check);
  const remove=button(row,'',()=>{fields.delete(input);row.remove();sync();},'wb-icon-button');
  icon(remove,'x');remove.setAttribute('aria-label',t('reviewDelete'));setTooltip(remove,t('reviewDelete'));
  return input;
 };
 const titles=splitReviewTasks(adjustment);
 for(const title of titles.length?titles:[''])add(title);
 const actions=node('div',panel,'wb-goal-task-actions');
 button(actions,t('reviewAdd'),()=>add('').focus(),'wb-text-button');
 const label=node('label',actions);
 const focus=node('input',label);focus.type='checkbox';label.appendText(t('reviewFocus'));
 const message=node('div',panel,'wb-form-status');message.setAttribute('role','status');
 const selected=()=>[...fields].filter(([input,check])=>check.checked&&input.value.trim()).map(([input])=>input.value.trim());
 const submit=button(actions,t('reviewConvert'),async()=>{
  if(panel.inert||!selected().length)return;
  panel.inert=true;
  try{
   const n=await plugin.goals.convertReviewTasks(plugin.goalTasks(goal.path),selected(),focus.checked);
   plugin.refresh(goal.path);
   rows.remove();actions.remove();message.className='wb-goal-converted';
   message.textContent=t('reviewCreated')+(n?' · '+n:'');
   await changed();
  }catch(error){message.textContent=errorText(error);}
  finally{panel.inert=false;}
 },'wb-primary');
 const sync=()=>{submit.disabled=!selected().length;};
 rows.addEventListener('input',sync);sync();
}

export function stalledTasks(plugin:HomePlugin,parent:HTMLElement,goal:LongTermGoal,e:GoalEvidence,changed:()=>Promise<void>){
 const tasks=e.blockerTasks.filter(task=>task.state==='pending'||task.state==='doing');
 if(!tasks.length)return;
 const t=plugin.t.bind(plugin);
 const panel=node('details',parent,'wb-goal-stalled');
 node('summary',panel,'',t('reviewHandle')+' · '+tasks.length);
 const source=plugin.goalTasks(goal.path);
 for(const task of tasks){
  const row=node('div',panel,'wb-goal-task-actions');
  node('span',row,'',task.title);
  const apply=async(pause:boolean)=>{
   if(row.inert)return;
   row.inert=true;
   try{
    const snapshot=await source.snapshot();
    const current=task.id&&!task.id.startsWith('line:')?snapshot.byId.get(task.id):
     [...snapshot.byId.values()].find(item=>item.line===task.line&&source.display(item)===task.title);
    if(!current||current.state!==task.state||current.due!==task.due||source.display(current)!==task.title)throw new SourceError('stale');
    if(pause)await source.setPaused(current,true);
    else if(!current.focused)await source.setFocused(current,true);
    flag.remove();hold.remove();
    node('span',row,'wb-label wb-goal-converted',t(pause?'reviewPaused':'reviewFlagged'));
    await changed();plugin.refresh(goal.path);
   }finally{row.inert=false;}
  };
  const flag=button(row,t('reviewFlag'),()=>apply(false),'wb-text-button');
  const hold=button(row,t('reviewPause'),()=>apply(true),'wb-text-button');
 }
}
