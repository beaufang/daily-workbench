import { describe, expect, it } from 'vitest';
import { decodeEntities, extractPageTitle, isAutoFetchSafeUrl, markdownLink, normalizeTitle, plainUrlText } from '../src/link-title';

describe('plainUrlText', () => {
	it('接受 http 与 https 的纯链接并去除首尾空白', () => {
		expect(plainUrlText('https://example.com')).toBe('https://example.com');
		expect(plainUrlText('http://example.com/a?b=1&c=2#frag')).toBe('http://example.com/a?b=1&c=2#frag');
		expect(plainUrlText('  https://example.com/path\n')).toBe('https://example.com/path');
	});
	it('拒绝非链接、多行与无协议文本', () => {
		expect(plainUrlText('example.com')).toBeNull();
		expect(plainUrlText('ftp://example.com')).toBeNull();
		expect(plainUrlText('看看 https://example.com')).toBeNull();
		expect(plainUrlText('https://a.com\nhttps://b.com')).toBeNull();
		expect(plainUrlText('')).toBeNull();
	});
});

describe('decodeEntities', () => {
	it('解码常见命名实体', () => {
		expect(decodeEntities('A &amp; B')).toBe('A & B');
		expect(decodeEntities('&lt;title&gt;')).toBe('<title>');
		expect(decodeEntities('&quot;引号&quot;与&apos;单引&apos;')).toBe('"引号"与\'单引\'');
		expect(decodeEntities('a&nbsp;b')).toBe('a b');
	});
	it('解码数字与十六进制实体', () => {
		expect(decodeEntities('&#20013;')).toBe('中');
		expect(decodeEntities('&#x4e2d;')).toBe('中');
		expect(decodeEntities('&#X1F600;')).toBe('😀');
	});
	it('未知实体保持原样且不做二次解码', () => {
		expect(decodeEntities('&unknown;')).toBe('&unknown;');
		expect(decodeEntities('&#xZZ;')).toBe('&#xZZ;');
		expect(decodeEntities('&amp;#39;')).toBe('&#39;');
	});
});

describe('normalizeTitle', () => {
	it('折叠空白并去除首尾空白', () => {
		expect(normalizeTitle('  你好   世界 \n 标题 ')).toBe('你好 世界 标题');
	});
	it('空标题返回 null', () => {
		expect(normalizeTitle('   ')).toBeNull();
		expect(normalizeTitle('')).toBeNull();
	});
	it('超长标题截断到 120 字符并补省略号', () => {
		const long = '字'.repeat(200);
		const title = normalizeTitle(long);
		expect(title).not.toBeNull();
		expect(title!.length).toBe(120);
		expect(title!.endsWith('…')).toBe(true);
	});
	it('恰好 120 字符不截断', () => {
		expect(normalizeTitle('字'.repeat(120))).toBe('字'.repeat(120));
	});
});

describe('extractPageTitle', () => {
	it('提取标准、带属性、大小写与跨行标题', () => {
		expect(extractPageTitle('<html><head><title>示例页</title></head></html>')).toBe('示例页');
		expect(extractPageTitle('<title data-x="1">带属性</title>')).toBe('带属性');
		expect(extractPageTitle('<TITLE>大写标签</TITLE>')).toBe('大写标签');
		expect(extractPageTitle('<title>第一行\n第二行</title>')).toBe('第一行 第二行');
	});
	it('解码标题里的实体', () => {
		expect(extractPageTitle('<title>A &amp; B &lt;C&gt;</title>')).toBe('A & B <C>');
	});
	it('缺失或空标题返回 null', () => {
		expect(extractPageTitle('<html><body>没有标题</body></html>')).toBeNull();
		expect(extractPageTitle('<title>   </title>')).toBeNull();
		expect(extractPageTitle('')).toBeNull();
	});
});

describe('markdownLink', () => {
	it('组装普通链接', () => {
		expect(markdownLink('示例', 'https://example.com')).toBe('[示例](https://example.com)');
	});
	it('转义标题里的方括号', () => {
		expect(markdownLink('第 [1] 章', 'https://example.com')).toBe('[第 \\[1\\] 章](https://example.com)');
	});
	it('转义链接里的圆括号与空格', () => {
		expect(markdownLink('Wiki', 'https://example.com/wiki/A_(B) x')).toBe('[Wiki](https://example.com/wiki/A_%28B%29%20x)');
	});
});

describe('isAutoFetchSafeUrl', () => {
	it('允许公开 http/https 网址', () => {
		expect(isAutoFetchSafeUrl('https://example.com/article?page=2&lang=zh')).toBe(true);
		expect(isAutoFetchSafeUrl('http://[2606:4700:4700::1111]/docs')).toBe(true);
	});
	it('拒绝本地、内网、特殊保留 IP 与单段域名', () => {
		expect(isAutoFetchSafeUrl('http://localhost:3000')).toBe(false);
		expect(isAutoFetchSafeUrl('http://app.localhost/login')).toBe(false);
		expect(isAutoFetchSafeUrl('http://nas.local/share')).toBe(false);
		expect(isAutoFetchSafeUrl('http://intranet/docs')).toBe(false);
		expect(isAutoFetchSafeUrl('http://127.0.0.1:8080')).toBe(false);
		expect(isAutoFetchSafeUrl('http://10.0.0.5/api')).toBe(false);
		expect(isAutoFetchSafeUrl('http://172.16.0.1/status')).toBe(false);
		expect(isAutoFetchSafeUrl('http://192.168.1.1/')).toBe(false);
		expect(isAutoFetchSafeUrl('http://169.254.169.254/latest/meta-data/')).toBe(false);
		expect(isAutoFetchSafeUrl('http://100.64.0.1/')).toBe(false);
		expect(isAutoFetchSafeUrl('http://[::1]:8080/')).toBe(false);
		expect(isAutoFetchSafeUrl('http://[fe80::1]/')).toBe(false);
		expect(isAutoFetchSafeUrl('http://[::ffff:127.0.0.1]/')).toBe(false);
	});
	it('拒绝含账号密码、敏感查询参数及非 http/https 协议', () => {
		expect(isAutoFetchSafeUrl('https://user:pass@example.com/')).toBe(false);
		expect(isAutoFetchSafeUrl('https://example.com/?token=secret')).toBe(false);
		expect(isAutoFetchSafeUrl('https://example.com/?api_key=123')).toBe(false);
		expect(isAutoFetchSafeUrl('https://example.com/?access_token=xyz')).toBe(false);
		expect(isAutoFetchSafeUrl('https://s3.example.com/?X-Amz-Signature=abc')).toBe(false);
		expect(isAutoFetchSafeUrl('https://example.com/?password=1')).toBe(false);
		expect(isAutoFetchSafeUrl('ftp://example.com/file')).toBe(false);
		expect(isAutoFetchSafeUrl('not-a-url')).toBe(false);
	});
});
