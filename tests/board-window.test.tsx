// @vitest-environment jsdom
import { render } from 'preact';
import { afterEach, expect, it, vi } from 'vitest';
import { BoardWindow, CardLayout } from '../src/view/board-window';

afterEach(()=>{
 document.body.replaceChildren();
 vi.unstubAllGlobals();
});

it('keeps measured variable heights and column gaps when skipping cards',()=>{
 const layout=new CardLayout(200);
 layout.setGap(10);
 expect(layout.spacer(0,200)).toBe(19590);
 layout.measure(5,120);layout.measure(1,44);
 expect(layout.spacer(0,200)).toBe(19578);
 expect(layout.spacer(5,6)).toBe(120);
 expect(layout.spacer(0,5)+10+120+10+layout.spacer(6,200)).toBe(layout.spacer(0,200));
 expect(layout.ranges(9800,400,[3,4,198,-1,200])).toEqual([
  {start:2,end:6},{start:94,end:111},{start:197,end:200}
 ]);
 expect(layout.ranges(0,100,[])).toEqual([{start:0,end:8}]);
 expect(layout.ranges(19577,300,[])).toEqual([{start:193,end:200}]);
});

it('renders a bounded window, preserves focus and drag across scroll and releases observers',async()=>{
 const disconnect=vi.fn();
 vi.stubGlobal('ResizeObserver',class{observe(){}unobserve(){}disconnect=disconnect;});
 const pane=document.body.appendChild(document.createElement('div'));
 pane.className='wb-col-tasks';
 pane.getBoundingClientRect=()=>new DOMRect(0,0,320,750);
 const card=(index:number)=><button key={index} data-wb-card-index={index}>{index}</button>;
 render(<BoardWindow count={10950} initial={[3000]} card={card}/>,pane);
 const body=pane.querySelector<HTMLElement>('.wb-kcol-body')!;
 const get=(i:number)=>body.querySelector<HTMLButtonElement>('[data-wb-card-index="'+i+'"]');
 const scroll=async(i:number)=>{
  body.getBoundingClientRect=()=>new DOMRect(0,-i*96,300,10950*96);
  pane.dispatchEvent(new Event('scroll'));await Promise.resolve();
 };
 const totalHeight=()=>[...Array.from(body.children)].reduce((sum,el)=>sum+(el.matches('button')?88:parseFloat((el as HTMLElement).style.height))+8,-8);
 expect(totalHeight()).toBe(10950*96-8);
 const button=get(3000)!;
 button.focus();
 await scroll(5000);
 expect(document.activeElement).toBe(button);
 expect(get(2999)&&get(3001)).not.toBeNull();
 expect(get(5000)).not.toBeNull();
 expect(get(0)).toBeNull();
 const dragged=get(5000)!;
 dragged.dispatchEvent(new Event('dragstart',{bubbles:true}));
 await scroll(10949);
 expect(get(5000)).toBe(dragged);
 expect(get(10949)).not.toBeNull();
 expect(totalHeight()).toBe(10950*96-8);
 expect(body.querySelectorAll('button').length).toBeLessThan(35);
 dragged.dispatchEvent(new Event('dragend',{bubbles:true}));
 button.blur();await scroll(0);
 expect(get(5000)).toBeNull();expect(get(3000)).toBeNull();
 expect(get(0)).not.toBeNull();
 render(null,pane);
 expect(disconnect).toHaveBeenCalledOnce();
 await scroll(5000);
 expect(pane.childElementCount).toBe(0);
});
