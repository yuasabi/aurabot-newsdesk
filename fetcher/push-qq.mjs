// 从新闻台的 news.json 取前 N 条，拼成一条 QQ 消息发给主人
// 用法: node push-qq.mjs [条数] [--refresh]
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const NEWS_DIR = 'D:/Aurabot/news';
const NEWS_JSON = path.join(NEWS_DIR, 'news.json');
const API = 'http://127.0.0.1:3000';
const TOKEN = 'xp2TDYPnjvzIh0t5bvrknoUeRplxTdVHy8RxwS6t96Q';
const OWNER = 2667445389;

const args = process.argv.slice(2);
const n = parseInt(args.find(a => /^\d+$/.test(a)) || '5', 10);
const refresh = args.includes('--refresh');

if (refresh) {
  console.log('[refresh] 跑 feed.mjs …');
  const r = spawnSync(process.execPath, [path.join(NEWS_DIR, 'feed.mjs')], { cwd: NEWS_DIR, encoding: 'utf8', timeout: 180000 });
  console.log('[refresh]', (r.stdout || '').trim().slice(-200), (r.stderr || '').trim().slice(-200));
}

const data = JSON.parse(fs.readFileSync(NEWS_JSON, 'utf8'));
const items = (data.items || []).slice(0, n);
if (!items.length) { console.log('no items'); process.exit(0); }

const hour = new Date().getHours();
const greet = hour < 11 ? '早上好' : hour < 18 ? '下午好' : '晚上好';

const lines = items.map((it, i) => {
  const t = (it.title || '').replace(/\s+/g, ' ').trim();
  return `${i + 1}. ${t}（${it.source || '未知'}）`;
});

const text = `${greet}，今天值得看的 ${items.length} 条\n\n${lines.join('\n')}\n\n要看详情去侧栏新闻台点。`;

const res = await fetch(`${API}/send_private_msg`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}` },
  body: JSON.stringify({ user_id: OWNER, message: [{ type: 'text', data: { text } }] })
});
const j = await res.json().catch(() => ({}));
console.log(JSON.stringify({ sent: res.status, retcode: j.retcode, text }, null, 2));
