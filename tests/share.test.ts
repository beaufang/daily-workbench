import { describe, expect, it } from 'vitest';
import { shareContent } from '../src/share/content';
import { paginate } from '../src/share/layout';
import { themes } from '../src/share/art';

describe('分享图片',()=>{
 it('清理属性和批注元数据，保留双链显示名、任务、重点和本地图片',()=>{
  const {title,blocks}=shareContent('---\nsecret: hidden\n---\n# 有风的日子\n\n<!-- wb:star -->\n%%注释%%\n[[目录/书|读书]]与**旅行**，==明天== ^block\n\n> 海边\n\n- [x] 完成\n\n![[照片.png|200]]','文件');
  expect(title).toBe('有风的日子');
  expect(blocks.map(b=>b.kind)).toEqual(['text','quote','text','image']);
  expect(blocks[0].runs.map(r=>r.text).join('')).toBe('读书与旅行，明天');
  expect(blocks[0].runs.find(r=>r.bold)?.text).toBe('旅行');
  expect(blocks[0].runs.find(r=>r.mark)?.text).toBe('明天');
  expect(blocks[2].bullet).toBe('☑');
  expect(blocks[3].image).toBe('照片.png');
 });
 it('各比例按字形分页，无漏段、超宽、重复或孤立的小标题',()=>{
  const text='春天来了，去海边。👨‍👧‍👦'.repeat(73)+'x'.repeat(91);
  const {blocks}=shareContent(text+'\n\n## 末章\n\n最后一行');
  for(const theme of themes)for(const height of [1080,1350,1440]){
   const pages=paginate('标题',blocks,theme,height,()=>46,new Map());
   expect(pages.length).toBeGreaterThan(1);
   expect(pages.flat(2).flatMap(r=>r.runs.map(g=>g.text)).join('')).toBe('标题'+text+'末章最后一行');
   for(const page of pages){
    expect(page.at(-1)?.kind).not.toBe('heading');
    expect(page.reduce((sum,r)=>sum+r.height+r.gap,0)).toBeLessThanOrEqual(height-286);
    expect(page.every(r=>r.runs.reduce((sum,g)=>sum+g.width,0)<=896)).toBe(true);
    expect(page.every(r=>!/^([，。]|‍)/.test(r.runs[0]?.text))).toBe(true);
   }
  }
 });
 it('不把正文中的分隔线当作文件属性',()=>{
  expect(shareContent('开场\n\n---\n\n保留\n\n---\n\n结尾').blocks.map(b=>b.kind)).toEqual(['text','rule','text','rule','text']);
 });
});
