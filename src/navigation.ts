export const NAV_GROUPS=[
 ['工作与计划','Work & planning'],
 ['阅读与整理','Reading & writing'],
 ['回顾与工具','Review & tools']
] as const;

export const NAV_ITEMS=[
 {id:'goals',group:0,icon:'target',zh:'长期目标',en:'Goals',terms:'计划 配额 习惯 进度 补打 goals habits'},
 {id:'checkin',group:0,icon:'calendar-check',zh:'快速打卡',en:'Check in',terms:'目标 签到 记录打卡 checkin habit'},
 {id:'board',group:0,icon:'columns-3',zh:'任务看板',en:'Board',terms:'分组 排期 tasks kanban'},
 {id:'triage',group:0,icon:'list-filter',zh:'整理任务',en:'Triage',terms:'静置任务 无日期 积压 stale tasks'},
 {id:'studio',group:1,icon:'pen-line',zh:'独立写作',en:'Writing',terms:'长文 编辑 标签页 速记 studio compose'},
 {id:'vault',group:1,icon:'book-open',zh:'待消化笔记',en:'Reading list',terms:'待读 继续阅读 未读 回顾 unread notes'},
 {id:'highlights',group:1,icon:'highlighter',zh:'高亮摘录',en:'Highlights',terms:'划线 引文 批注 回顾 excerpts'},
 {id:'random',group:1,icon:'shuffle',zh:'随机漫步',en:'Random',terms:'回顾记录 随机回看 笔记 星标 review records'},
 {id:'daily',group:2,icon:'list-checks',zh:'今日收口',en:'Wrap up',terms:'日复盘 今日小结 日报 顺延 daily review'},
 {id:'weekly',group:2,icon:'chart-column',zh:'本周复盘',en:'Week',terms:'周报 周总结 每周 月度回望 月复盘 月报 年度回望 年复盘 年报 周期回望 周期复盘 weekly monthly yearly annual period review'},
 {id:'history',group:2,icon:'history',zh:'历史上的今天',en:'On this day',terms:'往年 回顾 history memories'},
 {id:'settings',group:2,icon:'settings-2',zh:'工作台设置',en:'Settings',terms:'配置 偏好 主题 来源 preferences'}
] as const;

export type NavItem=typeof NAV_ITEMS[number];
export type NavId=NavItem['id'];
export interface NavigationPrefs {pins:NavId[]; recent:NavId[]}
export const PIN_LIMIT=2;

export function navItem(id:NavId){return NAV_ITEMS.find(item=>item.id===id)!;}

function knownIds(value:unknown,limit:number){
 if(!Array.isArray(value))return [];
 const valid=value.filter((id):id is NavId=>NAV_ITEMS.some(item=>item.id===id));
 return [...new Set(valid)].slice(0,limit);
}

export function navigationPrefs(raw:unknown):NavigationPrefs{
 const value=raw&&typeof raw==='object'?raw as Partial<NavigationPrefs>:{};
 return {pins:Array.isArray(value.pins)?knownIds(value.pins,PIN_LIMIT):['goals'],recent:knownIds(value.recent,3)};
}

export function findNavigation(query:string){
 const words=query.trim().toLowerCase().split(/\s+/);
 return NAV_ITEMS.filter(item=>{
  const search=[item.zh,item.en,item.terms].join(' ').toLowerCase();
  return words.every(word=>search.includes(word));
 });
}
