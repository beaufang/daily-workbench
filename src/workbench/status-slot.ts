const order=['now','clipboard','daySlice','filters'] as const;
export type TaskStatus=typeof order[number];

export function statusSlot(active:Record<TaskStatus,boolean>){
 const [primary,...overflow]=order.filter(status=>active[status]);
 return {primary,overflow};
}
