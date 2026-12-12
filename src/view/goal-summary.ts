import type { MessageKey } from '../i18n';
import type { goalMetricStats } from '../workbench/goal-checkins';
import type { weeklyGoals } from '../workbench/long-term-goals';

interface Translator {t(key:MessageKey):string}

export function checkinCount(plugin:Translator,count:number){
 return plugin.t(count===1?'goalOnce':'goalTimes').replace('{n}',String(count));
}

type Stats=ReturnType<typeof goalMetricStats>;

export function quantity(value:number,unit:string){
 return Number(value.toPrecision(12))+' '+unit;
}

export function metricSummary(plugin:Translator,stats:Pick<Stats,'metric'|'sum'|'missingCount'>){
 if(!stats.metric)return '';
 if(stats.sum===undefined)return plugin.t('goalMissing');
 const total=quantity(stats.sum,stats.metric.unit);
 return stats.missingCount?plugin.t('goalPartial').replace('{v}',total).replace('{n}',String(stats.missingCount)):total;
}

export function weekSummary(plugin:Translator,stats:Stats){
 return [plugin.t('goalWeekDays').replace('{n}',String(stats.days)),metricSummary(plugin,stats)].filter(Boolean).join(' · ');
}

export function weeklyGoalLines(plugin:Translator,items:ReturnType<typeof weeklyGoals>){
 return items.map(({goal,stats,completed})=>{
  const parts:string[]=[];
  if(goal.checkinEnabled||stats.count>0)parts.push(weekSummary(plugin,stats));
  if(completed>0||!parts.length)parts.push(plugin.t('goalCompleted').replace('{n}',String(completed)));
  return {goal,summary:parts.join(' · ')};
 });
}

export function weeklyGoalMarkdown(plugin:Translator,rows:ReturnType<typeof weeklyGoalLines>){
 if(!rows.length)return '';
 return ['','### '+plugin.t('goalWeekReview'),...rows.map(({goal,summary})=>'- '+goal.title+' · '+summary),''].join('\n');
}
