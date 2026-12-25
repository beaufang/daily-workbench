import type HomePlugin from '../main';
import type { MessageKey } from '../i18n';
import { ANNOTATION_KINDS, ANNOTATION_KIND_META, type AnnotationKind } from '../note-annotations';
import { button, node, icon } from './dom';

const ANNOTATION_KIND_KEYS:Record<AnnotationKind,MessageKey>={
 quote:'annKindQuote',
 question:'annKindQuestion',
 disagree:'annKindDisagree',
 action:'annKindAction',
};

export function annotationKindLabel(plugin:HomePlugin,kind:AnnotationKind):string {
 return plugin.t(ANNOTATION_KIND_KEYS[kind]);
}

export function renderAnnotationKindBadge(parent:HTMLElement,plugin:HomePlugin,kind:AnnotationKind):HTMLElement {
 const badge=node('span',parent,'wb-ann-kind-badge is-kind-'+kind);
 icon(badge,ANNOTATION_KIND_META[kind].icon);
 node('span',badge,'',annotationKindLabel(plugin,kind));
 return badge;
}

export function renderAnnotationKindPicker(
 parent:HTMLElement,
 plugin:HomePlugin,
 current:AnnotationKind|undefined,
 onChange:(next:AnnotationKind|undefined)=>void,
 compact=false
):{el:HTMLElement;sync(next:AnnotationKind|undefined):void}{
 let selected=current;
 const el=node('div',parent,'wb-ann-kind-picker'+(compact?' is-compact':''));
 el.setAttribute('role','group');
 el.setAttribute('aria-label',plugin.t('annKindLabel'));
 if(!compact)node('span',el,'wb-ann-kind-picker-label',plugin.t('annKindLabel'));
 const buttons=new Map<AnnotationKind,HTMLButtonElement>();
 const sync=(next:AnnotationKind|undefined)=>{
  selected=next;
  for(const [kind,btn] of buttons){
   const active=selected===kind;
   btn.classList.toggle('is-active',active);
   btn.setAttribute('aria-pressed',String(active));
  }
 };
 for(const kind of ANNOTATION_KINDS){
  const btn=button(el,'',()=>{
   const next=selected===kind?undefined:kind;
   sync(next);
   onChange(next);
  },'wb-ann-kind-chip is-kind-'+kind);
  btn.dataset.wbKind=kind;
  btn.dataset.wbFocus='ann-kind-'+kind;
  icon(btn,ANNOTATION_KIND_META[kind].icon);
  node('span',btn,'',annotationKindLabel(plugin,kind));
  buttons.set(kind,btn);
 }
 sync(current);
 return {el,sync};
}
