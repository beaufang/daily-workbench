import { useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { VNode } from 'preact';

export const BOARD_WINDOW_THRESHOLD=64;
const OVERSCAN=6;
const INITIAL_HEIGHT=88;
type Range={start:number;end:number};

export class CardLayout {
 private readonly offsets:Float64Array;
 private readonly heights:Float64Array;
 private dirty=0;
 private gap=8;

 constructor(readonly size:number){
  this.offsets=new Float64Array(size+1);
  this.heights=new Float64Array(size).fill(INITIAL_HEIGHT);
 }
 setGap(gap:number){
  if(Number.isFinite(gap)&&gap!==this.gap){this.gap=gap;this.dirty=0;}
 }
 measure(index:number,height:number){
  if(height>0&&this.heights[index]!==height){
   this.heights[index]=height;
   this.dirty=Math.min(this.dirty,index);
  }
 }
 private offset(index:number){
  while(this.dirty<index){
   const i=this.dirty++;
   this.offsets[i+1]=this.offsets[i]+this.heights[i]+this.gap;
  }
  return this.offsets[index];
 }
 spacer(from:number,to:number){return Math.max(0,this.offset(to)-this.offset(from)-this.gap);}
 private at(y:number){
  let low=0,high=this.size;
  while(low<high){
   const mid=(low+high)>>>1;
   if(this.offset(mid+1)<=y)low=mid+1;else high=mid;
  }
  return low;
 }
 ranges(top:number,height:number,pinned:readonly number[]){
  const ranges:Range[]=[{start:Math.max(0,this.at(top)-OVERSCAN),end:Math.min(this.size,this.at(top+height)+1+OVERSCAN)}];
  for(const i of pinned)if(i>=0&&i<this.size)ranges.push({start:Math.max(0,i-1),end:Math.min(this.size,i+2)});
  const merged:Range[]=[];
  for(const range of ranges.sort((a,b)=>a.start-b.start)){
   const last=merged.at(-1);
   if(last&&last.end>=range.start)last.end=Math.max(last.end,range.end);
   else merged.push(range);
  }
  return merged;
 }
}

interface Props {
 count:number;
 initial:number[];
 card:(index:number)=>VNode;
}

export function BoardWindow({count,initial,card}:Props){
 const body=useRef<HTMLDivElement>(null);
 const layout=useMemo(()=>new CardLayout(count),[count]);
 const [ranges,setRanges]=useState(()=>layout.ranges(0,900,initial));
 const observer=useRef<ResizeObserver|undefined>(undefined);
 const refresh=useRef<(()=>void)|undefined>(undefined);
 const drag=useRef(-1);
 const index=(el:Element|null)=>Number(el?.closest<HTMLElement>('[data-wb-card-index]')?.dataset.wbCardIndex??-1);
 useLayoutEffect(()=>{
  const el=body.current!;
  const pane=el.closest<HTMLElement>('.wb-col-tasks')!;
  const win=el.ownerDocument.defaultView!;
  const sync=()=>{
   const box=el.getBoundingClientRect(),viewport=pane.getBoundingClientRect();
   const active=el.ownerDocument.activeElement;
   const pinned=[drag.current,el.contains(active)?index(active):-1];
   const next=layout.ranges(viewport.top-box.top,viewport.height,pinned);
   setRanges(old=>old.length===next.length&&old.every((r,i)=>r.start===next[i].start&&r.end===next[i].end)?old:next);
  };
  refresh.current=sync;
  layout.setGap(parseFloat(win.getComputedStyle(el).rowGap));
  let frame=0;
  const schedule=()=>{
   if(!frame)frame=win.requestAnimationFrame(()=>{frame=0;sync();});
  };
  const resize=new win.ResizeObserver(entries=>{
   for(const entry of entries){
    const i=index(entry.target);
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
   resize.disconnect();observer.current=undefined;refresh.current=undefined;
  };
 },[layout]);
 useLayoutEffect(()=>{
  const resize=observer.current!,cards=Array.from(body.current!.querySelectorAll('[data-wb-card-index]'));
  for(const el of cards)resize.observe(el);
  return ()=>{for(const el of cards)resize.unobserve(el);};
 },[ranges]);
 const content:VNode[]=[];
 let end=0;
 const skip=(to:number)=>{
  if(to>end)content.push(<div key={'gap-'+end} aria-hidden="true" style={{height:layout.spacer(end,to)+'px'}}/>);
 };
 for(const range of ranges){
  skip(range.start);
  for(let i=range.start;i<range.end;i++)content.push(card(i));
  end=range.end;
 }
 skip(count);
 return <div class="wb-kcol-body" ref={body}
  onFocusIn={()=>refresh.current?.()}
  onDragStartCapture={event=>{drag.current=index(event.target as Element);}}
  onDragEndCapture={()=>{drag.current=-1;refresh.current?.();}}>
  {content}
 </div>;
}
