import type HomePlugin from '../../main';
import { BatchAddForm } from '../batch-add/form';
import type { BatchAddOptions } from '../batch-add/types';
import { TaskEntryModal } from './task-entry';

export type { BatchAddOptions, BatchAddResultInfo } from '../batch-add/types';

export class BatchAddModal extends TaskEntryModal {
 constructor(plugin:HomePlugin,private readonly options:BatchAddOptions){super(plugin,'放弃未保存的批量任务？');}

 onOpen(){
  this.modalEl.classList.add('wb-modal-host','wb-batch-add-modal');
  this.contentEl.classList.add('wb-modal','wb-batch-add');
  const {parent,modalTitle,source,created}=this.options;
  const title=modalTitle||(parent?'批量添加'+(parent.depth===2?'孙任务':'子任务'):'批量添加任务');
  this.mount(title,<BatchAddForm plugin={this.plugin} options={this.options} taskSource={source??this.plugin.workbench}
   handle={this.handle} requestClose={()=>this.close()} onWritten={info=>this.written(()=>created?.(info))}/>);
 }
}
