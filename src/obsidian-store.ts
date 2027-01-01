import { App, TFile, TFolder } from 'obsidian';
import { type SafeStore, SourceError } from './source';
export function obsidianStore(app:App):SafeStore {
 const file=(path:string)=>{const value=app.vault.getAbstractFileByPath(path);if(!(value instanceof TFile))throw new SourceError('missing');return value;};
 return {
  async children(path){const folder=path?app.vault.getAbstractFileByPath(path):app.vault.getRoot();return folder instanceof TFolder?folder.children.map(f=>{if(f instanceof TFolder)return {path:f.path,folder:true};const st='stat' in f?(f as {stat:{mtime:number;size:number}}).stat:undefined;return st?{path:f.path,folder:false,mtime:st.mtime,size:st.size}:{path:f.path,folder:false};}):[];},
  async stat(path){const value=app.vault.getAbstractFileByPath(path);if(!value)return null;if(!(value instanceof TFile))return {path:value.path,folder:true};const end=app.metadataCache.getFileCache(value)?.frontmatterPosition?.end.offset;return {path:value.path,folder:false,mtime:value.stat.mtime,size:value.stat.size,frontmatterEnd:typeof end==='number'?end:undefined};},
  async metadata(path){return app.metadataCache.getFileCache(file(path))?.frontmatter||{};},
  async read(path){return app.vault.read(file(path));},
  async process(path,transform){let output='';await app.vault.process(file(path),text=>output=transform(text));return output;},
  async updateFrontmatter(path,mutate){
   const target=file(path);
   let done=false;
   let finish:(()=>void)|undefined;
   const settled=new Promise<void>(resolve=>{finish=resolve;});
   const ref=app.metadataCache.on('changed',changed=>{
    if(changed.path===target.path&&!done){done=true;finish?.();}
   });
   try{
    await app.fileManager.processFrontMatter(target,fm=>mutate(fm as Record<string,unknown>));
    if(!done){
     await new Promise<void>(resolve=>{
      const timer=window.setTimeout(resolve,250);
      void settled.then(()=>{window.clearTimeout(timer);resolve();});
     });
    }
   }finally{
    app.metadataCache.offref(ref);
   }
  },
  async create(path,text){await app.vault.create(path,text);},
  async createBinary(path,data){await app.vault.createBinary(path,data);},
  async trash(path){await app.fileManager.trashFile(file(path));},
  async rmdir(path){const value=app.vault.getAbstractFileByPath(path);if(value instanceof TFolder&&value.children.length===0)await app.fileManager.trashFile(value);},
  async mkdir(path){if(!app.vault.getAbstractFileByPath(path))await app.vault.createFolder(path);}
 };
}
