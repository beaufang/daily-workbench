(() => {
 const pause=(ms=300)=>new Promise(r=>setTimeout(r,ms));
 const assert=(ok,label)=>{if(!ok)throw new Error(label);};
 const home=()=>document.querySelector('.daily-workbench');
 const click=(scope,label)=>{const b=Array.from(scope.querySelectorAll('button')).find(b=>b.textContent===label);assert(b,'Button unavailable: '+label);b.click();};
 const set=(el,value)=>{assert(el,'Input missing');el.value=value;for(const type of ['input','change'])el.dispatchEvent(new el.ownerDocument.defaultView.Event(type,{bubbles:true}));};
 const row=(scope,label)=>Array.from(scope.querySelectorAll('.setting-item')).find(r=>r.querySelector('.setting-item-name')?.textContent===label);
 const modal=()=>Array.from(document.querySelectorAll('.modal-content')).at(-1);
 window.qaUI={pause,assert,home,click,set,row,modal};
 return {ready:true};
})()
