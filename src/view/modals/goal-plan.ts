import { Modal } from 'obsidian';
import { calendarDate, localCalendar } from '../../capture-service';
import type HomePlugin from '../../main';
import { parseGoalValue } from '../../workbench/goal-checkins';
import { currentPlanStart, describePlan, nextPlanStart, type GoalPlan } from '../../workbench/goal-reviews';
import type { LongTermGoal } from '../../workbench/long-term-goals';
import { button, errorText, node } from '../dom';

export function goalSelect(parent:HTMLElement,label:string,choices:string[][]){
 const select=node('select',node('label',parent,'wb-field',label));
 for(const [value,title] of choices)node('option',select,'',title).value=value;
 return select;
}

export function planEditor(plugin:HomePlugin,host:HTMLElement,goal:LongTermGoal,adjust:boolean,close:()=>void){
 const t=plugin.t.bind(plugin);
 const locale=plugin.resolvedLocale();
 const form=node('form',host,'wb-goal-plan');
 const today=calendarDate(localCalendar(plugin.capture.environment.now()));
 const old=goal.plan;
 if(old)node('div',form,'wb-hint',t('planCurrent')+' · '+describePlan(old,goal.metric,locale)+' · '+old.since);
 const grid=node('div',form,'wb-goal-grid');
 const cadence=goalSelect(grid,t('planCadence'),[['weekly',t('planWeekly')],['monthly',t('planMonthly')]]);
 const measure=goalSelect(grid,t('planKind'),[['days',t('goalDays')],['count',t('goalCount')],['metric',goal.metric?.name??t('planMetric')]]);
 cadence.value=old?.cadence??'weekly';
 measure.value=old?.kind??'days';
 measure.options[2].disabled=!goal.metric;
 if(!goal.metric&&measure.value==='metric')measure.value='days';
 const target=node('input',node('label',grid,'wb-field',t('planTarget')));
 target.inputMode='decimal';target.value=String(old?.target??4);
 const start=goalSelect(grid,t('planStart'),[['now',t('planNow')],['next',t('planLater')]]);
 start.value=old||adjust?'next':'now';
 start.disabled=!!old||adjust;
 if(!goal.metric)node('div',form,'wb-hint',t('planNeedsMetric'));
 const plan=():GoalPlan=>{
  const period=cadence.value as GoalPlan['cadence'];
  return {cadence:period,kind:measure.value as GoalPlan['kind'],target:parseGoalValue(target.value)??0,
   since:start.value==='next'?nextPlanStart(period,today):currentPlanStart(period,today)};
 };
 const preview=node('p',form,'wb-goal-facts');
 const update=()=>{
  const value=plan();
  preview.textContent=value.target?describePlan(value,goal.metric,locale)+' · '+t('planEffect').replace('{date}',value.since):t('goalInvalidValue');
 };
 form.addEventListener('input',update);form.addEventListener('change',update);update();
 const status=node('div',form,'wb-form-status');status.setAttribute('role','alert');
 const actions=node('div',form,'wb-modal-actions');
 const save=async(value:GoalPlan|null)=>{
  if(form.inert)return;
  if(value&&!value.target){status.textContent=t('goalInvalidValue');return;}
  form.inert=true;
  try{
   await plugin.goals.setPlan(goal,value);
   goal.version=await plugin.data.read(goal.path).catch(()=>goal.version);
   plugin.refresh(goal.path);
   if(adjust){
    host.replaceChildren();
    node('span',host,'wb-label wb-goal-plan-saved',t('planSaved'));
    close();
   }else close();
  }catch(error){
   status.textContent=(adjust?t('planFailure')+' ':'')+errorText(error);
   form.inert=false;
  }
 };
 if(old&&!adjust)button(actions,t('planClear'),()=>save(null),'wb-text-button');
 button(actions,t(adjust?'planSkip':'goalCancel'),close);
 node('button',actions,'wb-primary',t(adjust?'planConfirm':'goalSave')).type='submit';
 form.addEventListener('submit',event=>{event.preventDefault();void save(plan());});
}

export class GoalPlanModal extends Modal {
 constructor(plugin:HomePlugin,goal:LongTermGoal){
  super(plugin.app);
  this.modalEl.classList.add('wb-modal-host');
  this.contentEl.classList.add('wb-modal');
  this.titleEl.textContent=goal.title+' · '+plugin.t('planSetup');
  planEditor(plugin,this.contentEl,goal,false,()=>this.close());
 }
}
