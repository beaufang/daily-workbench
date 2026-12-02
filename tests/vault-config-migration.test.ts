import { expect, it } from 'vitest';
// @ts-expect-error
import { migrateVaultConfig } from '../scripts/migrate-vault-config.mjs';
import { restoreSettings } from '../src/settings';
import { readLists } from '../src/workbench/lists';

it('配置迁移保留清单顺序和隐藏状态，补齐旧版隐式默认，且可重复运行',()=>{
 const before={
  policy:{excludePaths:['Notes/Excluded']},
  featureSettings:{lists:[{name:'Projects',hidden:false},{name:'学习',hidden:true}],capture:{enabled:true}},
  sections:{records:'Journal'},
  listsCustomized:false,
  locale:'en',
  savedRecordFilters:[{name:'Saved',range:'all',text:'find',tags:[]}],
 };
 const next=migrateVaultConfig(before,['Notes','Clippings','Notes']);
 expect(readLists(restoreSettings(next))).toEqual([
  {name:'Projects',hidden:false},{name:'学习',hidden:true},{name:'工作',hidden:false},{name:'阅读',hidden:false},
 ]);
 expect(next.sections).toEqual({records:'Journal',workbench:'工作台',quickTask:'待跟进'});
 expect(next.reviewVaultFolders).toEqual(['Notes','Clippings']);
 expect(next.policy).toEqual(before.policy);
 expect(next.featureSettings.capture).toEqual(before.featureSettings.capture);
 expect(next.savedRecordFilters).toEqual(before.savedRecordFilters);
 expect(next).not.toHaveProperty('listsCustomized');
 expect(next).not.toHaveProperty('locale');
 expect(migrateVaultConfig(next,['Other'])).toEqual(next);
});

it('显式移除的默认清单和显式为空的回顾目录由现有配置决定',()=>{
 const before={
  listsCustomized:true,
  featureSettings:{lists:[{name:'Projects',hidden:false}]},
  reviewVaultFolders:[],
 };
 const next=migrateVaultConfig(before,['Notes']);
 expect(next.featureSettings.lists).toEqual(before.featureSettings.lists);
 expect(next.reviewVaultFolders).toEqual([]);
});
