import { createHash, randomUUID } from 'node:crypto';
import { constants, copyFileSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { isDeepStrictEqual, parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';

const initialLists=['工作','阅读','学习'];
const initialSections={records:'记录',workbench:'工作台',quickTask:'待跟进'};
const isObject=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);

export function migrateVaultConfig(settings,reviewFolders=[]){
 if(!isObject(settings)||!isObject(settings.featureSettings??{})||!isObject(settings.sections??{}))throw Error('工作台配置结构无效');
 const next=structuredClone(settings);
 next.featureSettings??={};
 const lists=next.featureSettings.lists??[];
 if(!Array.isArray(lists)||lists.some(list=>!isObject(list)||typeof list.name!=='string'))throw Error('清单配置结构无效');
 if(settings.listsCustomized!==true||!lists.length){
  const names=new Set(lists.map(list=>list.name.trim().replace(/\s+/g,' ')));
  for(const name of initialLists)if(!names.has(name))lists.push({name,hidden:false});
 }
 next.featureSettings.lists=lists;
 next.sections={...initialSections,...next.sections};
 delete next.listsCustomized;
 delete next.locale;
 if(!Object.hasOwn(next,'reviewVaultFolders')&&reviewFolders.length)next.reviewVaultFolders=[...new Set(reviewFolders)];
 return next;
}

function fingerprint(bytes){return createHash('sha256').update(bytes).digest('hex');}
function run(){
 const {values}=parseArgs({options:{
  vault:{type:'string'},
  'review-folder':{type:'string',multiple:true,default:[]},
  apply:{type:'boolean',default:false},
  expect:{type:'string'},
  backup:{type:'string'}
 }});
 if(!values.vault)throw Error('请提供 --vault <库目录>。默认仅预览。');
 const folders=values['review-folder'].map(folder=>folder.trim().replace(/\\/g,'/').replace(/\/$/,''));
 if(folders.some(folder=>!folder||folder.split('/').some(part=>!part||part.startsWith('.')||/^(private|node_modules)$/i.test(part)||/[\x00-\x1f:]/.test(part))||/\.mdenc$/i.test(folder)))throw Error('回顾目录必须是库内允许的相对路径');
 const path=join(resolve(values.vault),'.obsidian','plugins','daily-workbench','data.json');
 const original=readFileSync(path);
 const sha256=fingerprint(original);
 const settings=JSON.parse(original.toString('utf8').replace(/^\uFEFF/,''));
 const next=migrateVaultConfig(settings,folders);
 const fields=['sections','reviewVaultFolders','listsCustomized','locale'].filter(key=>!isDeepStrictEqual(settings[key],next[key]));
 if(!isDeepStrictEqual(settings.featureSettings?.lists,next.featureSettings.lists))fields.push('featureSettings.lists');
 const report={path,sha256,files:fields.length?1:0,fields,lists:next.featureSettings.lists.length,reviewFolders:next.reviewVaultFolders?.length??0};
 if(!values.apply||!fields.length){console.log(JSON.stringify(report,null,2));return;}
 if(values.expect!==sha256||!values.backup)throw Error('应用需提供预览的 --expect <sha256> 和 --backup <备份文件>。');
 const backup=resolve(values.backup);
 copyFileSync(path,backup,constants.COPYFILE_EXCL);
 const temporary=path+'.'+randomUUID()+'.tmp';
 const output=JSON.stringify(next,null,2)+'\n';
 try{
  writeFileSync(temporary,output,{flag:'wx'});
  if(fingerprint(readFileSync(path))!==sha256||fingerprint(readFileSync(backup))!==sha256)throw Error('配置在迁移期间变化，请重新预览');
  renameSync(temporary,path);
 }finally{
  rmSync(temporary,{force:true});
 }
 if(!isDeepStrictEqual(JSON.parse(readFileSync(path,'utf8')),next))throw Error('迁移后读回校验失败，请核对备份');
 console.log(JSON.stringify({...report,backup,applied:true},null,2));
}

if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 try{run();}catch(error){console.error(error instanceof SyntaxError?'工作台配置不是有效 JSON':error.message);process.exitCode=1;}
}
