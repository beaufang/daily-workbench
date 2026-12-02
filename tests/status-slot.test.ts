import { expect,it } from 'vitest';
import { statusSlot } from '../src/workbench/status-slot';

it('所有状态组合仅占用一个主槽，剩余状态按优先级披露',()=>{
 const order=['now','clipboard','daySlice','filters'] as const;
 for(let mask=0;mask<16;mask++){
  const active={now:!!(mask&1),clipboard:!!(mask&2),daySlice:!!(mask&4),filters:!!(mask&8)};
  const [primary,...overflow]=order.filter(key=>active[key]);
  expect(statusSlot(active)).toEqual({primary,overflow});
 }
});
