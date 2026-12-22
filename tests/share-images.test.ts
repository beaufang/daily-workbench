import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { shareContent } from '../src/share/content';
import { externalImages, loadExternalImages } from '../src/share/images';

const request=vi.hoisted(()=>vi.fn());
vi.mock('obsidian',()=>({requestUrl:request}));
const url='https://images.example.org/file?width=700&format=png';
const bytes=new Uint8Array([137,80,78,71,13,10,26,10]).buffer;
const ok={status:200,arrayBuffer:bytes};

describe('分享文章中的外链图片',()=>{
 beforeEach(()=>{vi.stubGlobal('window',globalThis);request.mockReset();});
 afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals();});
 it('保留无扩展名图床的参数，排除本地、内网、凭据和敏感链接，点击前不发请求',async()=>{
  const {blocks}=shareContent(['![[本地.png]]',url,url,'http://127.0.0.1/a.jpg','https://user:pass@example.org/p','https://example.org/p?token=x','file:///path'].map(s=>s.startsWith('!')?s:'![]('+s+')').join('\n\n'));
  const links=externalImages(blocks.flatMap(b=>b.image?[b.image]:[]));
  expect(links).toEqual([url]);
  expect(request).not.toHaveBeenCalled();
  request.mockResolvedValue(ok);
  const accept=vi.fn();
  await loadExternalImages(links,accept,()=>false);
  expect(request).toHaveBeenCalledTimes(1);
  expect(request).toHaveBeenCalledWith(expect.objectContaining({url}));
  expect(accept).toHaveBeenCalledWith(url,bytes);
 });
 it('一张图片失败仍继续加载，过滤非位图、超大响应和错误状态',async()=>{
  const links=['err','html','large','404','ok'].map(s=>url+s);
  request.mockRejectedValueOnce(Error('offline')).mockResolvedValueOnce({status:200,arrayBuffer:new TextEncoder().encode('<svg/>').buffer})
   .mockResolvedValueOnce({status:200,arrayBuffer:new ArrayBuffer(20_000_001)}).mockResolvedValueOnce({...ok,status:404}).mockResolvedValueOnce(ok);
  const accept=vi.fn();
  await loadExternalImages(links,accept,()=>false);
  expect(accept).toHaveBeenCalledTimes(1);
  expect(accept).toHaveBeenCalledWith(links[4],bytes);
 });
 it('关闭预览后不写回迟到的结果，不再请求排队图片',async()=>{
  let closed=false;
  request.mockImplementation(async()=>{closed=true;return ok;});
  const accept=vi.fn();
  await loadExternalImages([url,url+'2',url+'3'],accept,()=>closed);
  expect(accept).not.toHaveBeenCalled();
  expect(request).toHaveBeenCalledTimes(1);
 });
 it('前两张超时也会继续加载后面的图片',async()=>{
  vi.useFakeTimers();
  const stalled=new Promise(()=>{});
  request.mockReturnValueOnce(stalled).mockReturnValueOnce(stalled).mockResolvedValue(ok);
  const accept=vi.fn();
  const loaded=loadExternalImages([url+'1',url+'2',url+'3'],accept,()=>false);
  await vi.advanceTimersByTimeAsync(15_000);
  await loaded;
  expect(accept).toHaveBeenCalledWith(url+'3',bytes);
 });
 it('图床无响应时结束等待',async()=>{
  vi.useFakeTimers();
  request.mockReturnValue(new Promise(()=>{}));
  const accept=vi.fn();
  const loaded=loadExternalImages([url],accept,()=>false);
  await vi.advanceTimersByTimeAsync(15_000);
  await loaded;
  expect(accept).not.toHaveBeenCalled();
 });
});
