// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';
import { msg } from '../src/i18n';
import type HomePlugin from '../src/main';
import { GoalPanel, type GoalPanelHost } from '../src/view/goal-panel';
import { DEFAULT_GOAL_FOLDER } from '../src/workbench/long-term-goals';
import { goalFixture } from './goal-fixture';

vi.mock('../src/view/modals/share-note',()=>({openCustomShare:vi.fn()}));
vi.mock('../src/view/record-compose-parts',()=>({renderMarkdownPreview:vi.fn()}));

it('moves between goal tabs without leaving handlers or previous charts behind',async()=>{
 const path=DEFAULT_GOAL_FOLDER+'/阅读.md';
 const f=goalFixture(path,'---\ntype: long-term-goal\nstatus: active\ncheckin: true\n---\n## 任务\n## 打卡\n- 2026-12-10 完成一章\n');
 const goal=await f.goal();
 const plugin={data:f.data,t:(key:Parameters<typeof msg>[1])=>msg('zh',key),resolvedLocale:()=>'zh'} as unknown as HomePlugin;
 const host={goalRecords:()=>({items:[],failures:0}),render:vi.fn()} as unknown as GoalPanelHost;
 const changed=vi.fn((action:()=>void)=>action());
 const panel=new GoalPanel(plugin,host,changed);
 const parent=document.createElement('div');
 const createEl=(tag:string)=>parent.appendChild(document.createElement(tag));
 Object.assign(parent,{createEl});
 const mount=()=>{
  const controller=new AbortController();
  panel.render(parent,goal,'2026-12-10',controller.signal);
  return ()=>{controller.abort();expect(parent.querySelector('button')).toBeNull();parent.replaceChildren();};
 };
 const button=(name:string)=>parent.querySelector<HTMLButtonElement>('[data-wb-focus="'+name+'"]')!;
 const dispose=mount();
 expect(parent.querySelectorAll('.wb-goal-day')).toHaveLength(14);
 button('goal-stats').click();
 dispose();
 const close=mount();
 expect(parent.querySelectorAll('.wb-goal-column')).toHaveLength(7);
 button('goal-bucket-2026-12-10').click();
 close();
 const finish=mount();
 expect(parent.querySelector('.wb-goal-timeline')?.textContent).toContain('完成一章');
 expect(changed).toHaveBeenCalledTimes(2);
 finish();
});
