import { marked, type Token, type Tokens } from 'marked';
import { fenceClose, fenceOpen } from '../markdown';

export type Span={text:string;bold?:boolean;italic?:boolean;mark?:boolean;mono?:boolean;strike?:boolean};
export type Table={rows:Span[][][];align:Tokens.Table['align']};
export type ShareMetric={label:string;value:string;sub?:string};
export type ShareHeatmapCell={level:0|1|2|3|4;future?:boolean;pad?:boolean};
export type ShareVisual={kind:'heatmap';cells:ShareHeatmapCell[];columns:number;caption?:string}|{kind:'bars';items:{label:string;value:number}[];caption?:string};
export type Block={runs:Span[];image?:string;bullet?:string}&(
 {kind:'text'|'heading'|'quote'|'code'|'rule'|'image'}|{kind:'table';table:Table}|{kind:'mermaid';source:string}|{kind:'metrics';metrics:ShareMetric[]}|{kind:'visual';visual:ShareVisual}
);

function inline(parts:Token[],push:(span:Span)=>void,image?:(path:string)=>void,style:Omit<Span,'text'>={}){
 for(const part of parts){
  if(part.type==='image'){const img=part as Tokens.Image;if(image)image(img.href);else push({...style,text:img.text});continue;}
  if(part.type==='br'||part.type==='html'&&/^<br\s*\/?>$/i.test(part.raw)){push({text:'\n'});continue;}
  if(part.type==='codespan'){push({...style,text:(part as Tokens.Codespan).text,mono:true});continue;}
  if('tokens' in part&&part.tokens){
   inline(part.tokens,push,image,{...style,bold:style.bold||part.type==='strong',italic:style.italic||part.type==='em',strike:style.strike||part.type==='del'});
   continue;
  }
  if(part.type!=='text'&&part.type!=='escape')continue;
  for(let piece of String(part.text).split(/(!?\[\[[^\]\n]+\]\]|==[^=\n]+==)/g)){
   if(!piece)continue;
   if(image&&piece.startsWith('![[')){image(piece.slice(3,-2).split('|')[0]);continue;}
   if(piece.startsWith('![['))piece=piece.slice(1);
   if(piece.startsWith('[[')){
    const [target,alias]=piece.slice(2,-2).split('|');
    push({...style,text:alias||target.split('/').pop()||''});
   }else if(piece.startsWith('==')&&piece.endsWith('==')&&piece.length>4){
    push({...style,text:piece.slice(2,-2),mark:true});
   }else push({...style,text:piece});
  }
 }
}

function stripDiagramComments(text:string){
 if(!text.includes('%%')||!/mermaid/i.test(text))return text;
 let fence:ReturnType<typeof fenceOpen>=null,diagram=false;
 return text.split('\n').filter(raw=>{
  const line=raw.replace(/^(?: {0,3}>[ \t]?)+/,'');
  if(fence){
   if(fenceClose(line,fence))fence=null;
   else if(diagram&&/^\s*%%/.test(line))return false;
  }else{
   fence=fenceOpen(line);
   diagram=!!fence&&/^mermaid(?:\s|$)/i.test(line.trimStart().slice(fence.length).trimStart());
  }
  return true;
 }).join('\n');
}

export type ShareOptions={title?:string;annotation?:'record'|'note';headerLabel?:string};

export function shareContent(markdown:string,{title:fallback='',annotation,headerLabel}:ShareOptions={}){
 const blocks:Block[]=[];
 const clean=stripDiagramComments(markdown.replace(/\r\n?/g,'\n')
  .replace(/^\uFEFF?---[ \t]*\n(?:.*\n)*?(?:---|\.\.\.)[ \t]*(?:\n|$)/,''))
  .replace(/<!--[\s\S]*?(?:-->|$)|%%[\s\S]*?(?:%%|$)/g,'')
  .replace(/[ \t]+\^[\w-]+[ \t]*$/gm,'');
 const walk=(tokens:Token[],quote=false,bullet?:string)=>{
  for(const token of tokens){
   if(token.type==='list'){
    const list=token as Tokens.List;
    list.items.forEach((item:Tokens.ListItem,i:number)=>{
     walk(item.tokens,quote,item.task?(item.checked?'☑':'☐'):list.ordered?String(Number(list.start)+i)+'.':'•');
    });
    continue;
   }
   if(token.type==='blockquote'){walk(token.tokens??[],true);continue;}
   if(token.type==='table'){
    const table=token as Tokens.Table;
    const rows=[table.header,...table.rows].map((cells,i)=>cells.map(cell=>{
     const runs:Span[]=[];
     inline(cell.tokens,span=>runs.push(span),undefined,{bold:i===0});
     return runs;
    }));
    blocks.push({kind:'table',runs:[],table:{rows,align:table.align}});
    continue;
   }
   if(token.type==='hr'){blocks.push({kind:'rule',runs:[]});continue;}
   if(token.type==='code'){
    const code=token as Tokens.Code;
    if(/^mermaid(?:\s|$)/i.test(code.lang??'')){blocks.push({kind:'mermaid',source:code.text,runs:[]});continue;}
    blocks.push({kind:'code',runs:[{text:code.text.replace(/\t/g,'  '),mono:true}]});continue;
   }
   if(!('tokens' in token)||!token.tokens)continue;
   const kind=token.type==='heading'?'heading':quote?'quote':'text';
   let runs:Span[]=[];
   const flush=()=>{
    if(runs.some(r=>r.text.trim())){blocks.push({kind,runs,bullet});bullet=undefined;}
    runs=[];
   };
   const image=(path:string)=>{flush();blocks.push({kind:'image',image:path,runs:[]});};
   inline(token.tokens,span=>runs.push(span),image);
   flush();
  }
 };
 walk(marked.lexer(annotation==='record'?clean.replace(/^[^\n]*(?:\n|$)/,''):clean));
 const title=blocks[0]?.kind==='heading'?blocks.shift()!.runs.map(r=>r.mark?'=='+r.text+'==':r.text).join(''):fallback;
 return {title,blocks,annotation:!!annotation,...(headerLabel?{headerLabel}:{})};
}
