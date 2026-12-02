export interface TextSelection {anchor:number;head:number}
export type TextFormat={kind:'wrap';marker:string}|{kind:'link'};
interface FormattedText {text:string;selection:TextSelection}

export function formatText(text:string,selection:TextSelection,format:TextFormat):FormattedText {
 const start=Math.min(selection.anchor,selection.head),end=Math.max(selection.anchor,selection.head);
 if(format.kind==='link'){
  const value='['+text.slice(start,end)+']()';const cursor=start+(start===end?1:value.length-1);
  return {text:text.slice(0,start)+value+text.slice(end),selection:{anchor:cursor,head:cursor}};
 }
 const marker=format.marker,m=marker.length;let from=start,to=end;
 if(start===end){
  const word=/[\p{L}\p{N}\p{M}_]/u;
  while(from>0&&word.test(text[from-1]))from--;
  while(to<text.length&&word.test(text[to]))to++;
 }
 let output='',offset=from,cursor=0;const mapped=new Map<number,number>();
 for(const line of text.slice(from,to).split('\n')){
  const begin=offset,finish=begin+line.length;
  const inside=line.length>=2*m&&line.startsWith(marker)&&line.endsWith(marker);
  const outside=!inside&&text.slice(begin-m,begin)===marker&&text.slice(finish,finish+m)===marker;
  const left=outside?begin-m:begin,right=outside?finish+m:finish;
  output+=text.slice(cursor,left);const base=output.length;
  const wrap=!inside&&!outside&&(line.length>0||from===to);
  output+=inside?line.slice(m,-m):wrap?marker+line+marker:line;
  for(const pos of [selection.anchor,selection.head])if(pos>=begin&&pos<=finish){
   mapped.set(pos,base+(inside?Math.max(0,Math.min(line.length-2*m,pos-begin-m)):pos-begin+(wrap?m:0)));
  }
  cursor=right;offset=finish+1;
 }
 output+=text.slice(cursor);
 return {text:output,selection:{anchor:mapped.get(selection.anchor)??selection.anchor,head:mapped.get(selection.head)??selection.head}};
}
