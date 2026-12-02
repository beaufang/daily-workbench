import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';

const guard = readFileSync(join(__dirname,'../qa/qa-window-guard.js'),'utf8');
function fixture(minimized:boolean) {
  class Window {
    minimized=minimized; top=false; focused=0;
    isMinimized(){return this.minimized;}
    isAlwaysOnTop(){return this.top;}
    minimize(){this.minimized=true;}
    setAlwaysOnTop(value:boolean){this.top=value;}
    focus(){this.focused++;}
    show(){this.focused++;}
    moveTop(){this.focused++;}
  }
  const win = new Window();
  const context = {require:()=>({getCurrentWindow:()=>win}),qaSessionContext:{id:'first'},qaWindowState:undefined as any};
  const inject = () => runInNewContext(guard,context);
  return {win,context,inject};
}
describe('后台窗口守卫',()=>{
  it('同一轮清理再次注入仍按运行前最小化状态恢复',()=>{
    const {win,context,inject} = fixture(true);inject();
    win.minimized=false;inject();context.qaWindowState.restore();
    expect(win.minimized).toBe(true);
  });
  it('新一轮采纳新的初始状态且阻止提前台',()=>{
    const {win,context,inject} = fixture(true);inject();
    context.qaSessionContext.id='second';win.minimized=false;inject();
    win.focus();win.show();win.moveTop();win.setAlwaysOnTop(true);context.qaWindowState.restore();
    expect(win.minimized).toBe(false);expect(win.focused).toBe(0);expect(win.top).toBe(false);
    expect(context.qaWindowState.blocked).toEqual(['focus','show','moveTop','setAlwaysOnTop']);
  });
});
