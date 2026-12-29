import type HomePlugin from '../main';
import type { MessageKey } from '../i18n';
import { ANNOTATION_KINDS, ANNOTATION_KIND_META, type AnnotationKind } from '../note-annotations';
import { render } from 'preact';
import { Icon } from './modal';
import { node } from './dom';

const ANNOTATION_KIND_KEYS:Record<AnnotationKind,MessageKey>={
 quote:'annKindQuote',
 question:'annKindQuestion',
 disagree:'annKindDisagree',
 action:'annKindAction',
};

export function annotationKindLabel(plugin:HomePlugin,kind:AnnotationKind):string {
 return plugin.t(ANNOTATION_KIND_KEYS[kind]);
}

export function AnnotationKindBadge({plugin,kind}:{plugin:HomePlugin;kind:AnnotationKind}){
 return <span class={'wb-ann-kind-badge is-kind-'+kind}><Icon name={ANNOTATION_KIND_META[kind].icon}/><span>{annotationKindLabel(plugin,kind)}</span></span>;
}

export function renderAnnotationKindBadge(parent:HTMLElement,plugin:HomePlugin,kind:AnnotationKind):HTMLElement {
 const badge=node('span',parent,'wb-ann-kind-badge is-kind-'+kind);
 render(<><Icon name={ANNOTATION_KIND_META[kind].icon}/><span>{annotationKindLabel(plugin,kind)}</span></>,badge);
 return badge;
}

interface KindProps {
 plugin:HomePlugin;
 selected?:AnnotationKind;
 change:(kind?:AnnotationKind)=>void;
 compact?:boolean;
}

function KindButtons({plugin,selected,change,compact}:KindProps){
 return <>
  {!compact&&<span class="wb-ann-kind-picker-label">{plugin.t('annKindLabel')}</span>}
  {ANNOTATION_KINDS.map(kind=><button type="button" key={kind}
   class={'wb-ann-kind-chip is-kind-'+kind+(selected===kind?' is-active':'')} aria-pressed={selected===kind}
   data-wb-kind={kind} data-wb-focus={'ann-kind-'+kind} onClick={()=>change(selected===kind?undefined:kind)}>
   <Icon name={ANNOTATION_KIND_META[kind].icon}/><span>{annotationKindLabel(plugin,kind)}</span>
  </button>)}
 </>;
}

export function AnnotationKindPicker(props:KindProps){
 return <div class={'wb-ann-kind-picker'+(props.compact?' is-compact':'')} role="group" aria-label={props.plugin.t('annKindLabel')}>
  <KindButtons {...props}/>
 </div>;
}

export function renderAnnotationKindPicker(parent:HTMLElement,plugin:HomePlugin,current:AnnotationKind|undefined,onChange:(kind?:AnnotationKind)=>void,compact=false){
 const el=node('div',parent,'wb-ann-kind-picker'+(compact?' is-compact':''));
 el.setAttribute('role','group');
 el.setAttribute('aria-label',plugin.t('annKindLabel'));
 const sync=(selected?:AnnotationKind)=>{
  render(<KindButtons plugin={plugin} selected={selected} compact={compact} change={next=>{sync(next);onChange(next);}}/>,el);
 };
 sync(current);
 return {el,sync};
}
