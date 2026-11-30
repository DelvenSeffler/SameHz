'use strict';

/** 检查 /en 渲染结果的翻译完整度 */

const fs = require('node:fs');
const seo = require('../lib/seo.js');

const html = fs.readFileSync('public/index.html', 'utf8');
const en = seo.toEnglish(html);

const head = en.split('<body')[0];
const body = en.split('<body')[1] || '';

const title = (en.match(/<title>([^<]+)<\/title>/) || [])[1];
const desc = (en.match(/name="description" content="([^"]*)"/) || [])[1];

console.log('title:', title);
console.log('description:', desc ? desc.slice(0, 90) + '…' : '(缺失)');

const CJK = /[\u4e00-\u9fff]/;
const headLeft = [...new Set((head.match(/[^<>]*[\u4e00-\u9fff][^<>]*/g) || []).map((s) => s.trim()).filter(Boolean))];
const bodyLeft = [...new Set((body.match(/[^<>]*[\u4e00-\u9fff][^<>]*/g) || []).map((s) => s.trim()).filter(Boolean))];

console.log('head 剩余中文片段:', headLeft.length);
headLeft.slice(0, 5).forEach((s) => console.log('  ·', s.slice(0, 70)));
console.log('body 剩余中文片段:', bodyLeft.length);
bodyLeft.slice(0, 10).forEach((s) => console.log('  ·', s.slice(0, 70)));

console.log('整体中文字符数:', (en.match(/[\u4e00-\u9fff]/g) || []).length);
