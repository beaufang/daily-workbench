import { Modal, type App } from 'obsidian';
import { button, errorText, node } from '../dom';

export class GoalNameModal extends Modal {
 constructor(app:App,private readonly save:(name:string)=>Promise<void>){super(app);}
 onOpen(){
  this.modalEl.classList.add('wb-modal-host');
  this.titleEl.textContent='新建目标';
  this.contentEl.classList.add('wb-modal');
  const form=node('form',this.contentEl);
  const label=node('label',form,'wb-field','目标名称');
  const name=node('input',label);name.required=true;name.maxLength=120;
  const status=node('p',form,'wb-form-status');status.setAttribute('role','status');
  const actions=node('div',form,'wb-modal-actions');
  const cancel=button(actions,'取消',()=>this.close());
  const submit=node('button',actions,'wb-primary','新建');submit.type='submit';
  form.addEventListener('submit',event=>{
   event.preventDefault();
   if(submit.disabled)return;
   submit.disabled=cancel.disabled=name.readOnly=true;
   status.textContent='';
   void this.save(name.value).then(()=>this.close()).catch(error=>{
    status.textContent=errorText(error);
    submit.disabled=cancel.disabled=name.readOnly=false;
    name.focus();
   });
  });
  name.focus();
 }
}
