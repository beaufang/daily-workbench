import { marked, type Token, type Tokens } from 'marked';

export type Span={text:string;bold?:boolean;italic?:boolean;mark?:boolean;mono?:boolean;strike?:boolean};
export type Block={kind:'text'|'heading'|'quote'|'code'|'rule'|'image';runs:Span[];image?:string;bullet?:string};

export function shareContent(markdown:string,fallback=''){
 const blocks:Block[]=[];
 const clean=markdown.replace(/\r\n?/g,'\n')
  .replace(/^\uFEFF?---[ \t]*\n(?:.*\n)*?(?:---|\.\.\.)[ \t]*(?:\n|$)/,'')
  .replace(/<!--[\s\S]*?(?:-->|$)|%%[\s\S]*?(?:%%|$)/g,'')
  .replace(/[ \t]+\^[\w-]+[ \t]*$/gm,'');
 const walk=(tokens:Token[],quote=false,bullet?:string)=>{
  for(const token of tokens){
   if(token.type==='list'){
    token.items.forEach((item:Tokens.ListItem,i:number)=>{
     walk(item.tokens,quote,item.task?(item.checked?'☑':'☐'):token.ordered?String(Number(token.start)+i)+'.':'•');
    });
    continue;
   }
   if(token.type==='blockquote'){walk(token.tokens??[],true);continue;}
   if(token.type==='table'){
    for(const cells of [token.header,...token.rows]){
     blocks.push({kind:'text',runs:[{text:cells.map((c:Tokens.TableCell)=>c.text).join('   ·   '),bold:cells===token.header}]});
    }
    continue;
   }
   if(token.type==='hr'){blocks.push({kind:'rule',runs:[]});continue;}
   if(token.type==='code'){blocks.push({kind:'code',runs:[{text:token.text.replace(/\t/g,'  '),mono:true}]});continue;}
   if(!('tokens' in token)||!token.tokens)continue;
   const kind=token.type==='heading'?'heading':quote?'quote':'text';
   let runs:Span[]=[];
   const flush=()=>{
    if(runs.some(r=>r.text.trim())){blocks.push({kind,runs,bullet});bullet=undefined;}
    runs=[];
   };
   const image=(path:string)=>{flush();blocks.push({kind:'image',image:path,runs:[]});};
   const inline=(parts:Token[],style:Omit<Span,'text'>={})=>{
    for(const part of parts){
     if(part.type==='image'){image(part.href);continue;}
     if(part.type==='br'){runs.push({text:'\n'});continue;}
     if(part.type==='codespan'){runs.push({text:part.text,mono:true});continue;}
     if('tokens' in part&&part.tokens){
      inline(part.tokens,{...style,bold:style.bold||part.type==='strong',italic:style.italic||part.type==='em',strike:style.strike||part.type==='del'});
      continue;
     }
     if(part.type!=='text'&&part.type!=='escape')continue;
     for(const piece of String(part.text).split(/(!?\[\[[^\]\n]+\]\]|==[^=\n]+==)/g)){
      if(!piece)continue;
      if(piece.startsWith('![[')){image(piece.slice(3,-2).split('|')[0]);continue;}
      if(piece.startsWith('[[')){
       const [target,alias]=piece.slice(2,-2).split('|');
       runs.push({...style,text:alias||target.split('/').pop()||''});
      }else if(piece.startsWith('==')&&piece.endsWith('==')&&piece.length>4){
       runs.push({...style,text:piece.slice(2,-2),mark:true});
      }else runs.push({...style,text:piece});
     }
    }
   };
   inline(token.tokens);
   flush();
  }
 };
 walk(marked.lexer(clean));
 const title=blocks[0]?.kind==='heading'?blocks.shift()!.runs.map(r=>r.mark?'=='+r.text+'==':r.text).join(''):fallback;
 return {title,blocks};
}
