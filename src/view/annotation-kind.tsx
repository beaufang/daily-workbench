import type HomePlugin from '../main';
import type { MessageKey } from '../i18n';
import { ANNOTATION_KINDS, ANNOTATION_KIND_META, type AnnotationKind } from '../note-annotations';
import { Icon } from './modal';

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
