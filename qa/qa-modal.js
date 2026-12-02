(() => {
 const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
 const modal=()=>[...document.querySelectorAll('.modal-container .modal-content.wb-modal, .wb-task-detail .wb-modal')].at(-1)||null;
 const mbutton=text=>[...(modal()?.querySelectorAll('button')||[])].find(button=>button.textContent.trim()===text)||null;
 const panelClose=()=>modal()?.closest('.wb-task-detail')?.querySelector('[aria-label="关闭任务详情"]')||null;
 const closeModals=async finalWait=>{
  for(let i=0;i<10;i++){
   const discard=[...(modal()?.querySelectorAll('.wb-gate button')||[])].find(button=>button.textContent.trim()==='放弃修改');
   if(discard){discard.click();await sleep(220);continue;}
   const floating=[...document.querySelectorAll('.modal-container .modal-close-button, .modal-container .modal-header-button')].at(-1);
   const target=floating||panelClose();
   if(!target)break;
   target.click();await sleep(220);
  }
  await sleep(finalWait||320);
 };
 return {modal,mbutton,panelClose,closeModals};
})()
