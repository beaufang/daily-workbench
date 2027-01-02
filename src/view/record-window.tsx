import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { VNode } from 'preact';
import type { RecordEntry } from '../record-service';
import type { DayGroupModel } from '../record-timeline';
import { CardLayout } from './board-window';
import { nextAccessibleNameId, runAction } from './dom';
import { Icon } from './modal';

export const RECORD_VIRTUAL_THRESHOLD=48;

export interface MonthBucket {
 month:string;
 label:string;
 count:number;
 firstIndex:number;
}

export function buildMonthBuckets(items:readonly RecordEntry[],today:string):MonthBucket[] {
 const buckets:MonthBucket[]=[];
 const byMonth=new Map<string,MonthBucket>();
 const thisYear=today.slice(0,4);
 for(let i=0;i<items.length;i++){
  const ym=items[i].date.slice(0,7);
  let bucket=byMonth.get(ym);
  if(!bucket){
   const [year,month]=ym.split('-');
   const label=year===thisYear?(+month)+'月':year+'年'+(+month)+'月';
   bucket={month:ym,label,count:0,firstIndex:i};
   byMonth.set(ym,bucket);
   buckets.push(bucket);
  }
  bucket.count++;
 }
 return buckets;
}

export function TimelineMonthJump({buckets,activeMonth,label,onJump}:{
 buckets:readonly MonthBucket[];
 activeMonth?:string;
 label:string;
 onJump:(bucket:MonthBucket)=>void;
}){
 const labelId=useMemo(()=>nextAccessibleNameId(),[]);
 if(buckets.length<3)return null;
 return <div class="wb-timeline-jump" role="group" aria-labelledby={labelId}>
  <span hidden id={labelId}>{label}</span>
  <span class="wb-timeline-jump-icon" aria-hidden="true"><Icon name="calendar"/></span>
  <div class="wb-timeline-jump-list">
   {buckets.slice(0,18).map(bucket=><button type="button" key={bucket.month}
    class={'wb-timeline-jump-pill'+(activeMonth===bucket.month?' is-active':'')}
    data-wb-jump-month={bucket.month}
    onClick={()=>runAction(()=>onJump(bucket))}>
    <span>{bucket.label}</span>
    <span class="wb-timeline-jump-count">{String(bucket.count)}</span>
   </button>)}
  </div>
 </div>;
}

export type FlatTimelineItem =
 | {kind:'day';key:string;group:DayGroupModel}
 | {kind:'row';key:string;row:RecordEntry;firstInDay:boolean;lastInDay:boolean;onlyInDay:boolean};

export function flattenTimelineGroups(groups:readonly DayGroupModel[],rowKey:(row:RecordEntry)=>string):FlatTimelineItem[] {
 const list:FlatTimelineItem[]=[];
 for(const group of groups){
  list.push({kind:'day',key:'day:'+group.date,group});
  const total=group.rows.length;
  for(let i=0;i<total;i++){
   const row=group.rows[i];
   list.push({
    kind:'row',
    key:'row:'+rowKey(row),
    row,
    firstInDay:i===0,
    lastInDay:i===total-1,
    onlyInDay:total===1,
   });
  }
 }
 return list;
}

interface VirtualProps {
 items:readonly FlatTimelineItem[];
 pinnedIndices:readonly number[];
 scrollToIndex?:number;
 scrollToken:number;
 renderItem:(item:FlatTimelineItem,index:number)=>VNode;
 onVisibleRows:(rows:RecordEntry[])=>void;
}

export function RecordVirtualList({items,pinnedIndices,scrollToIndex,scrollToken,renderItem,onVisibleRows}:VirtualProps){
 const host=useRef<HTMLDivElement>(null);
 const layout=useMemo(()=>new CardLayout(items.length),[items.length]);
 const [ranges,setRanges]=useState(()=>layout.ranges(0,1100,pinnedIndices));
 const observer=useRef<ResizeObserver|undefined>(undefined);
 const refresh=useRef<(()=>void)|undefined>(undefined);
 const pinnedRef=useRef(pinnedIndices);
 pinnedRef.current=pinnedIndices;
 const indexOf=(el:Element|null)=>Number(el?.closest<HTMLElement>('[data-wb-vrow-index]')?.dataset.wbVrowIndex??-1);

 useLayoutEffect(()=>{
  const el=host.current;
  if(!el)return;
  const pane=el.closest<HTMLElement>('.wb-col-records')??el.parentElement;
  if(!pane)return;
  const win=el.ownerDocument.defaultView!;
  const sync=()=>{
   const box=el.getBoundingClientRect();
   const viewport=pane.getBoundingClientRect();
   const active=el.ownerDocument.activeElement;
   const activeIdx=el.contains(active)?indexOf(active):-1;
   const next=layout.ranges(viewport.top-box.top,viewport.height,[...pinnedRef.current,activeIdx]);
   setRanges(old=>old.length===next.length&&old.every((r,i)=>r.start===next[i].start&&r.end===next[i].end)?old:next);
  };
  refresh.current=sync;
  layout.setGap(4);
  let frame=0;
  const schedule=()=>{
   if(!frame)frame=win.requestAnimationFrame(()=>{frame=0;sync();});
  };
  const resize=new win.ResizeObserver(entries=>{
   for(const entry of entries){
    const i=indexOf(entry.target);
    if(i>=0)layout.measure(i,entry.borderBoxSize?.[0]?.blockSize??entry.target.getBoundingClientRect().height);
   }
   schedule();
  });
  observer.current=resize;
  resize.observe(pane);
  resize.observe(el);
  pane.addEventListener('scroll',sync,{passive:true});
  schedule();
  return ()=>{
   win.cancelAnimationFrame(frame);
   pane.removeEventListener('scroll',sync);
   resize.disconnect();
   observer.current=undefined;
   refresh.current=undefined;
  };
 },[layout]);

 useLayoutEffect(()=>{
  const el=host.current;
  const resize=observer.current;
  if(!el||!resize)return;
  const rows=Array.from(el.querySelectorAll('[data-wb-vrow-index]'));
  for(const row of rows)resize.observe(row);
  return ()=>{for(const row of rows)resize.unobserve(row);};
 },[ranges,items]);

 useEffect(()=>{
  const visible:RecordEntry[]=[];
  for(const range of ranges){
   for(let i=range.start;i<range.end;i++){
    const item=items[i];
    if(item&&item.kind==='row')visible.push(item.row);
   }
  }
  onVisibleRows(visible);
 },[ranges,items,onVisibleRows]);

 useEffect(()=>{
  if(scrollToIndex===undefined||scrollToIndex<0||scrollToIndex>=items.length)return;
  const el=host.current;
  if(!el)return;
  const pane=el.closest<HTMLElement>('.wb-col-records');
  if(!pane)return;
  const boxTop=el.getBoundingClientRect().top-pane.getBoundingClientRect().top+pane.scrollTop;
  const targetY=boxTop+layout.spacer(0,scrollToIndex);
  pane.scrollTo({top:Math.max(0,targetY-12)});
  refresh.current?.();
 },[scrollToIndex,scrollToken,layout,items.length]);

 const content:VNode[]=[];
 let end=0;
 const skip=(to:number)=>{
  if(to>end)content.push(<div key={'vgap-'+end} class="wb-record-vgap" aria-hidden="true" style={{height:layout.spacer(end,to)+'px'}}/>);
 };
 for(const range of ranges){
  skip(range.start);
  for(let i=range.start;i<range.end;i++){
   const item=items[i];
   if(!item)continue;
   content.push(<div key={item.key} class={'wb-record-vslot'+(item.kind==='day'?' is-day':' is-row'+(item.firstInDay?' is-first':'')+(item.lastInDay?' is-last':'')+(item.onlyInDay?' is-only':''))} data-wb-vrow-index={i}>
    {renderItem(item,i)}
   </div>);
  }
  end=range.end;
 }
 skip(items.length);
 return <div class="wb-record-vlist" ref={host} onFocusIn={()=>refresh.current?.()}>{content}</div>;
}
