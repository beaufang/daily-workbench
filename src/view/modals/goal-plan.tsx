import { Modal } from 'obsidian';
import { render } from 'preact';
import { calendarDate, localCalendar } from '../../capture-service';
import type HomePlugin from '../../main';
import { parseGoalValue } from '../../workbench/goal-checkins';
import { currentPlanStart, describePlan, nextPlanStart, type GoalPlan } from '../../workbench/goal-reviews';
import type { LongTermGoal } from '../../workbench/long-term-goals';
import { errorText, runAction } from '../dom';

export function planEditor(plugin:HomePlugin,host:HTMLElement,goal:LongTermGoal,adjust:boolean,close:()=>void){
 const t=plugin.t.bind(plugin);
 const locale=plugin.resolvedLocale();
 const today=calendarDate(localCalendar(plugin.capture.environment.now()));
 const old=goal.plan;
 const fixed=!!old||adjust;
 let cadence=old?.cadence??'weekly';
 let kind=old?.kind==='metric'&&!goal.metric?'days':old?.kind??'days';
 let target=String(old?.target??4);
 let next=fixed;
 let busy=false,error='',saved=false,disposed=false;

 const save=async(value:GoalPlan|null)=>{
  if(busy||disposed)return;
  if(value&&!value.target){error=t('goalInvalidValue');update();return;}
  busy=true;
  update();
  try{
   await plugin.goals.setPlan(goal,value);
  }catch(reason){
   error=(adjust?t('planFailure')+' ':'')+errorText(reason);
   busy=false;
   update();
   return;
  }
  goal.version=await plugin.data.read(goal.path).catch(()=>goal.version);
  plugin.refresh(goal.path);
  if(disposed)return;
  saved=true;
  if(adjust)update();
  close();
 };
 const update=()=>{
  if(disposed)return;
  const plan:GoalPlan={cadence,kind,target:parseGoalValue(target)??0,
   since:next?nextPlanStart(cadence,today):currentPlanStart(cadence,today)};
  const preview=plan.target?describePlan(plan,goal.metric,locale)+' · '+t('planEffect').replace('{date}',plan.since):t('goalInvalidValue');
  render(<>
   {adjust&&!saved&&<h4>{t('planAdjust')}</h4>}
   {saved?<span class="wb-label wb-goal-plan-saved">{t('planSaved')}</span>:
    <form class="wb-goal-plan" inert={busy} onSubmit={event=>{event.preventDefault();runAction(()=>save(plan));}}>
     {old&&<div class="wb-hint">{t('planCurrent')+' · '+describePlan(old,goal.metric,locale)+' · '+old.since}</div>}
     <div class="wb-goal-grid">
      <label class="wb-field">{t('planCadence')}<select value={cadence} onChange={e=>{cadence=e.currentTarget.value as GoalPlan['cadence'];update();}}>
       <option value="weekly">{t('planWeekly')}</option><option value="monthly">{t('planMonthly')}</option>
      </select></label>
      <label class="wb-field">{t('planKind')}<select value={kind} onChange={e=>{kind=e.currentTarget.value as GoalPlan['kind'];update();}}>
       <option value="days">{t('goalDays')}</option><option value="count">{t('goalCount')}</option>
       <option value="metric" disabled={!goal.metric}>{goal.metric?.name??t('planMetric')}</option>
      </select></label>
      <label class="wb-field">{t('planTarget')}<input inputMode="decimal" value={target} onInput={e=>{target=e.currentTarget.value;update();}}/></label>
      <label class="wb-field">{t('planStart')}<select disabled={fixed} value={next?'next':'now'} onChange={e=>{next=e.currentTarget.value==='next';update();}}>
       <option value="now">{t('planNow')}</option><option value="next">{t('planLater')}</option>
      </select></label>
     </div>
     {!goal.metric&&<div class="wb-hint">{t('planNeedsMetric')}</div>}
     <p class="wb-goal-facts">{preview}</p>
     <div class="wb-form-status" role="alert">{error}</div>
     <div class="wb-modal-actions">
      {old&&!adjust&&<button type="button" class="wb-text-button" onClick={()=>runAction(()=>save(null))}>{t('planClear')}</button>}
      <button type="button" onClick={close}>{t(adjust?'planSkip':'goalCancel')}</button>
      <button type="submit" class="wb-primary">{t(adjust?'planConfirm':'goalSave')}</button>
     </div>
    </form>}
  </>,host);
 };
 update();
 return ()=>{disposed=true;render(null,host);};
}

export class GoalPlanModal extends Modal {
 private unmount?:()=>void;
 constructor(private readonly plugin:HomePlugin,private readonly goal:LongTermGoal){super(plugin.app);}
 onOpen(){
  this.modalEl.classList.add('wb-modal-host');
  this.contentEl.classList.add('wb-modal');
  this.titleEl.textContent=this.goal.title+' · '+this.plugin.t('planSetup');
  this.unmount=planEditor(this.plugin,this.contentEl,this.goal,false,()=>this.close());
 }
 onClose(){this.unmount?.();this.unmount=undefined;}
}
