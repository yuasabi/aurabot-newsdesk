// 新闻抓取：拉到 D:\Aurabot\news\news.json（看板和播报共用）
// 打分不写死分类，全部由 interests.json 决定；她最近聊什么，我就把那块抬起来。
import { writeFileSync, mkdirSync, readFileSync, existsSync } from 'node:fs';
import net from 'node:net';
import { ProxyAgent } from 'undici';

const DIR = process.env.NEWSDESK_DIR || 'D:/Aurabot/news';
const OUT_JSON = `${DIR}/news.json`;
const OUT_MD = `${DIR}/news.md`;
const INTERESTS = `${DIR}/interests.json`;
const SEEN_FILE = `${DIR}/seen.json`;

const DEFAULTS = { maxItems: 12, perSourceCap: 4, windowHours: 48 };

const FEEDS = [
  { name: 'IT之家', url: 'https://www.ithome.com/rss/', fallback: '科技' },
  { name: '36氪', url: 'https://www.36kr.com/feed', fallback: '科技' },
  { name: '爱范儿', url: 'https://www.ifanr.com/feed', fallback: '科技' },
  { name: '机核', url: 'https://www.gcores.com/rss', fallback: '游戏' },
  { name: 'Steam', url: 'https://store.steampowered.com/feeds/news.xml', fallback: '游戏' },
  { name: 'The Verge', url: 'https://www.theverge.com/rss/index.xml', foreign: true, fallback: '科技' },
  { name: 'Ars Technica', url: 'https://arstechnica.com/feed/', foreign: true, fallback: '科技' },
  { name: 'RPS', url: 'https://www.rockpapershotgun.com/feed', foreign: true, fallback: '游戏' },
  { name: 'Yanko Design', url: 'https://www.yankodesign.com/feed/', foreign: true, fallback: '产品设计' },
  { name: 'Hackaday', url: 'https://hackaday.com/feed/', foreign: true, fallback: '硬件' },
];

function probePort(port, host = '127.0.0.1') {
  return new Promise((resolve) => {
    const s = net.connect({ port, host, timeout: 350 });
    const done = (ok) => { try { s.destroy(); } catch {} resolve(ok); };
    s.once('connect', () => done(true));
    s.once('timeout', () => done(false));
    s.once('error', () => done(false));
  });
}

async function detectProxy() {
  const env = process.env.HTTPS_PROXY || process.env.https_proxy || process.env.HTTP_PROXY || process.env.http_proxy;
  const cands = [];
  if (env) { try { cands.push(Number(new URL(env).port || 80)); } catch {} }
  cands.push(7890, 7891, 10808, 1080, 7897);
  for (const port of cands) {
    if (await probePort(port)) return 'http://127.0.0.1:' + port;
  }
  return '';
}

let AGENT = null;
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)';

function loadInterests() {
  try {
    if (!existsSync(INTERESTS)) return { topics: [], ...DEFAULTS };
    const raw = JSON.parse(readFileSync(INTERESTS, 'utf8'));
    const topics = Array.isArray(raw.topics) ? raw.topics : [];
    const num = (v, d) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : d);
    return {
      ...raw,
      topics: topics
        .filter((t) => t && t.name && Array.isArray(t.words))
        .map((t) => ({ name: String(t.name), weight: Number(t.weight) || 1, words: t.words.map(String) })),
      maxItems: num(raw.maxItems, DEFAULTS.maxItems),
      perSourceCap: num(raw.perSourceCap, DEFAULTS.perSourceCap),
      windowHours: num(raw.windowHours, DEFAULTS.windowHours),
    };
  } catch {
    return { topics: [], ...DEFAULTS };
  }
}

function strip(s = '') {
  return s.replace(/<!\[CDATA\[|\]\]>/g, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;|&#160;/g, ' ')
    .replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

function pick(block, tag) {
  const m = block.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, 'i'));
  return m ? strip(m[1]) : '';
}

function pickRaw(block, tag) {
  const m = block.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, 'i'));
  return m ? m[1] : '';
}

// 从 enclosure / media:content / media:thumbnail / 正文 img 里抓一张头图
function pickImage(block) {
  const attrs = [
    /<enclosure[^>]*url="([^"]+)"[^>]*(?:type="([^"]*)")?/i,
    /<media:content[^>]*url="([^"]+)"/i,
    /<media:thumbnail[^>]*url="([^"]+)"/i,
  ];
  for (const re of attrs) {
    const m = block.match(re);
    if (m && m[1] && /^https?:\/\//i.test(m[1])) {
      if (re === attrs[0] && m[2] && !/image/i.test(m[2])) continue;
      return m[1].replace(/&amp;/g, '&');
    }
  }
  const body = pickRaw(block, 'content:encoded') || pickRaw(block, 'description');
  const img = body.match(/<img[^>]*src=["']([^"']+)["']/i);
  if (img && /^https?:\/\//i.test(img[1])) return img[1].replace(/&amp;/g, '&');
  return '';
}

function biliCookie() {
  const cands = [
    process.env.BILI_COOKIE || '',
    'D:/deepseekharness/Dafiyu/dsh-home/plugins-data/aurabot/config.json',
  ];
  if (cands[0]) return cands[0];
  try {
    const cfg = JSON.parse(readFileSync(cands[1], 'utf8'));
    const b = cfg.bili || {};
    const parts = [];
    if (b.SESSDATA) parts.push('SESSDATA=' + b.SESSDATA);
    if (b.biliJct) parts.push('bili_jct=' + b.biliJct);
    return parts.join('; ');
  } catch {
    return '';
  }
}

async function grabBiliHot() {
  try {
    const cookie = biliCookie();
    const r = await fetch('https://api.bilibili.com/x/web-interface/ranking/v2?rid=0&type=all', {
      headers: { 'User-Agent': UA, Referer: 'https://www.bilibili.com/', ...(cookie ? { Cookie: cookie } : {}) },
      signal: AbortSignal.timeout(15000),
    });
    if (!r.ok) return [];
    const j = await r.json();
    const list = (j && j.data && j.data.list) || [];
    return list.map((x) => ({
      source: 'B站热门',
      title: String(x.title || '').trim(),
      link: x.bvid ? 'https://www.bilibili.com/video/' + x.bvid : '',
      ts: x.pubdate ? x.pubdate * 1000 : 0,
    })).filter((x) => x.title);
  } catch {
    return [];
  }
}


async function grabZhihuHot() {
  try {
    const r = await fetch('https://api.zhihu.com/topstory/hot-lists/total?limit=30', {
      headers: { 'User-Agent': UA, Referer: 'https://www.zhihu.com/hot' },
      signal: AbortSignal.timeout(12000),
    });
    if (!r.ok) return [];
    const j = await r.json();
    const arr = (j && j.data) || [];
    const out = [];
    for (const it of arr) {
      const t = it && it.target;
      const title = String((t && t.title) || '').trim();
      if (!title) continue;
      const id = t && (t.id || t.question && t.question.id);
      out.push({ source: '知乎热榜', title, link: id ? 'https://www.zhihu.com/question/' + id : '', ts: 0 });
    }
    return out;
  } catch {
    return [];
  }
}

async function grabBaiduHot() {
  try {
    const r = await fetch('https://top.baidu.com/api/board?platform=pc&tab=realtime', {
      headers: { 'User-Agent': UA, Referer: 'https://top.baidu.com/board?tab=realtime' },
      signal: AbortSignal.timeout(12000),
    });
    if (!r.ok) return [];
    const j = await r.json();
    const cards = (j && j.data && j.data.cards) || [];
    const out = [];
    for (const c of cards) {
      for (const it of c.content || []) {
        const title = String(it.word || '').trim();
        if (!title) continue;
        out.push({ source: '百度热搜', title, link: it.url || '', ts: 0 });
      }
    }
    return out;
  } catch {
    return [];
  }
}

async function grab(feed) {
  if (feed.foreign && AGENT === null) return [];
  try {
    const r = await fetch(feed.url, {
      headers: { 'User-Agent': UA },
      signal: AbortSignal.timeout(feed.foreign ? 20000 : 15000),
      ...(feed.foreign && AGENT ? { dispatcher: AGENT } : {}),
    });
    if (!r.ok) return [];
    const xml = await r.text();
    const out = [];
    for (const block of xml.split(/<item[\s>]/).slice(1)) {
      const title = pick(block, 'title');
      const link = pick(block, 'link') || pick(block, 'guid');
      const dateRaw = pick(block, 'pubDate') || pick(block, 'updated');
      if (!title || !link) continue;
      const ts = Date.parse(dateRaw);
      out.push({
        source: feed.name,
        title,
        url: link,
        image: pickImage(block),
        ts: Number.isFinite(ts) ? ts : 0,
      });
    }
    return out;
  } catch {
    return [];
  }
}

function hitWord(title, w) {
  const low = title.toLowerCase();
  const word = String(w || '').toLowerCase().trim();
  if (!word) return false;
  // 纯英文/数字词按整词匹配，别让 UI 命中 building、iF 命中 wifi
  if (/^[a-z0-9][a-z0-9 .+\-]*$/.test(word)) {
    const safe = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp('(^|[^a-z0-9])' + safe + '([^a-z0-9]|$)', 'i').test(low);
  }
  return low.includes(word);
}

function classify(title, topics) {
  let best = null;
  let bestScore = 0;
  let hits = [];
  for (const t of topics) {
    const matched = t.words.filter((w) => hitWord(title, w));
    if (matched.length === 0) continue;
    const s = t.weight * Math.min(matched.length, 3);
    if (s > bestScore) {
      bestScore = s;
      best = t.name;
      hits = matched;
    }
  }
  return { topic: best, score: bestScore, hits };
}

const interests = loadInterests();
const topics = interests.topics.length
  ? interests.topics
  : [{ name: '科技', weight: 5, words: ['发布', '新品', '芯片', 'AI'] }];

const windowMs = interests.windowHours * 3600e3;
const now = Date.now();
const proxyUrl = await detectProxy();
AGENT = proxyUrl ? new ProxyAgent(proxyUrl) : null;
console.log('proxy:', proxyUrl || '(none)');
const hot = await grabBaiduHot();
const hotHit = hot.filter((x) => classify(x.title, topics).score > 0).slice(0, 6);
console.log('baidu hot:', hot.length, 'hit:', hotHit.length);
const zhihuRaw = await grabZhihuHot();
const zhihuHit = zhihuRaw.filter((x) => classify(x.title, topics).score > 0).slice(0, 6);
console.log('zhihu hot:', zhihuRaw.length, 'hit:', zhihuHit.length);
const bili = await grabBiliHot();
const biliHit = bili.filter((x) => classify(x.title, topics).score > 0).slice(0, 6);
console.log('bili hot:', bili.length, 'hit:', biliHit.length);
const all = (await Promise.all(FEEDS.map(grab))).flat().concat(hotHit).concat(biliHit);
const fresh = all.filter((x) => !x.ts || now - x.ts < windowMs);

const seen = new Set();
const scored = [];
for (const it of fresh) {
const NOISE_WORDS = ['创业板指', '沪深', '恒指', '恒生', ' ETF', 'ETF ', '成交额', '涨超', '跌超', '概念持续反弹', '融资余额', '北向资金', '回购', '股价', '涨停', '跌停', '午间休盘'];
function isNoise(title) { return NOISE_WORDS.some((w) => title.includes(w.trim())); }
  if (isNoise(it.title)) continue;
  const key = it.title.replace(/[\s\p{P}]/gu, '').slice(0, 24);
  if (seen.has(key)) continue;
  seen.add(key);
  const c = classify(it.title, topics);
  const feedDef = FEEDS.find((f) => f.name === it.source);
  let topic = c.topic;
  let score = c.score;
  let hits = c.hits;
  if (!topic && feedDef && feedDef.foreign) {
    topic = feedDef.fallback || '科技';
    const w = (topics.find((x) => x.name === topic) || {}).weight || 4;
    score = Math.max(1, Math.round(w / 2));
    hits = [topic];
  }
  if (!score) continue;
  scored.push({ ...it, topic: topic || '其它', score, hits });
}


const keyOf = (s) => String(s || '').replace(/[\s\p{P}]/gu, '').slice(0, 24);
const history = (() => {
  const map = new Map();
  try {
    const raw = JSON.parse(readFileSync(SEEN_FILE, 'utf8'));
    if (Array.isArray(raw)) {
      for (const entry of raw) {
        if (Array.isArray(entry)) map.set(String(entry[0]), Number(entry[1]) || 0);
        else if (typeof entry === 'string') map.set(entry, 0);
      }
    }
  } catch {}
  return map;
})();
const nowTs = Date.now();

// 口味画像：interests 的静态权重 + feedback.json 里点过的反馈（按天衰减）
function buildAffinity() {
  const base = new Map();
  for (const t of topics) base.set(t.name, 1);
  const acc = new Map();
  try {
    const list = JSON.parse(readFileSync(FEEDBACK_FILE, 'utf8'));
    for (const rec of list) {
      const topic = rec.topic || '';
      if (!topic) continue;
      const weight = rec.vote === 'up' ? 1 : rec.vote === 'down' ? -1.2 : rec.vote === 'click' ? 0.6 : 0;
      const ageDays = Math.max(0, (nowTs - (Date.parse(rec.at) || nowTs)) / 864e5);
      acc.set(topic, (acc.get(topic) || 0) + weight * Math.exp(-ageDays / 10));
    }
  } catch {}
  const out = new Map();
  for (const [name, w0] of base) {
    const raw = acc.get(name) || 0;
    out.set(name, Math.min(2.2, Math.max(0.25, 1 + Math.tanh(raw / 3) * 0.9)));
  }
  return out;
}

const affinity = buildAffinity();
const halfLifeH = Number(process.env.NEWS_HALF_LIFE_H || 20);

function freshness(ts) {
  if (!ts) return 0.75;
  const hours = Math.max(0, (nowTs - ts) / 36e5);
  return Math.pow(0.5, hours / halfLifeH);
}

for (const it of scored) {
  const key = keyOf(it.title);
  const seenAt = history.has(key) ? history.get(key) : 0;
  const seenHours = seenAt ? (nowTs - seenAt) / 36e5 : 999;
  // 给过两次以上、或一小时内刚给过的，重罚；一天前给过的只轻罚
  const seenPenalty = seenHours < 1 ? 0.05 : seenHours < 24 ? 0.35 : 0.8;
  const aff = affinity.get(it.topic) || 1;
  const rel = (it.score || 0) + 2;
  it._aff = aff;
  it._score = rel * aff * freshness(it.ts) * seenPenalty;
  // 探索分：低分但没见过的，留一点随机性
  it._explore = (history.has(key) ? 0 : 1) * Math.random() * 3;
}

const pool = scored.slice();
const byScore = pool.slice().sort((a, b) => b._score - a._score);

const chosen = [];
const perSource = new Map();
const perTopic = new Map();
const maxPerTopic = Number(interests.perTopicCap) || Math.max(2, Math.ceil(interests.maxItems / 2.4));
const take = (it) => {
  chosen.push(it);
  perSource.set(it.source, (perSource.get(it.source) || 0) + 1);
  perTopic.set(it.topic, (perTopic.get(it.topic) || 0) + 1);
};
const allowed = (it) =>
  (perSource.get(it.source) || 0) < interests.perSourceCap &&
  (perTopic.get(it.topic) || 0) < maxPerTopic;

const exploreSlots = Math.max(1, Math.round(interests.maxItems * 0.17));
for (const it of byScore) {
  if (chosen.length >= interests.maxItems - exploreSlots) break;
  if (!allowed(it)) continue;
  take(it);
}

// 剩下的名额里，抽一条「没露过面但分不高」的，制造点新鲜感
const explorePool = byScore
  .filter((it) => !chosen.includes(it) && !history.has(keyOf(it.title)) && allowed(it))
  .sort((a, b) => b._explore - a._explore);
for (const it of explorePool) {
  if (chosen.length >= interests.maxItems) break;
  if (!allowed(it)) continue;
  take(it);
}
for (const it of byScore) {
  if (chosen.length >= interests.maxItems) break;
  if (chosen.includes(it)) continue;
  if (!allowed(it)) continue;
  take(it);
}

const picked = chosen;

// 没有头图的，去文章页找 og:image（12 条以内，别把站点打疼）
async function findOgImage(url) {
  try {
    const r = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(8000) });
    if (!r.ok) return '';
    const html = (await r.text()).slice(0, 400000);
    const m = html.match(/<meta[^>]+property=["']og:image["'][^>]*content=["']([^"']+)["']/i)
      || html.match(/<meta[^>]+content=["']([^"']+)["'][^>]*property=["']og:image["']/i)
      || html.match(/<meta[^>]+name=["']twitter:image["'][^>]*content=["']([^"']+)["']/i);
    return m && /^https?:\/\//i.test(m[1]) ? m[1].replace(/&amp;/g, '&') : '';
  } catch {
    return '';
  }
}

await Promise.all(picked.filter((x) => !x.image).map(async (x) => {
  const img = await findOgImage(x.url);
  if (img) x.image = img;
}));

mkdirSync(DIR, { recursive: true });
const payload = {
  builtAt: new Date().toISOString(),
  total: fresh.length,
  interestsUpdatedAt: interests.updatedAt || null,
  topics: topics.map((t) => t.name).sort((a, b) => {
    const wa = topics.find((x) => x.name === a)?.weight || 0;
    const wb = topics.find((x) => x.name === b)?.weight || 0;
    return wb - wa;
  }),
  settings: { maxItems: interests.maxItems, perSourceCap: interests.perSourceCap, windowHours: interests.windowHours },
  items: picked,
};
writeFileSync(OUT_JSON, JSON.stringify(payload, null, 2), 'utf8');
try {
  for (const it of picked) history.set(keyOf(it.title), nowTs);
  const entries = Array.from(history.entries()).sort((a, b) => b[1] - a[1]).slice(0, 800);
  writeFileSync(SEEN_FILE, JSON.stringify(entries), 'utf8');
} catch {}

const md = ['# 今日新闻', '', `抓了 ${fresh.length} 条，挑了 ${picked.length} 条`, '']
  .concat(picked.map((x, i) => `${i + 1}. [${x.topic}] ${x.title}\n   ${x.url}`))
  .join('\n');
writeFileSync(OUT_MD, md, 'utf8');

console.log(`ok total=${fresh.length} picked=${picked.length} withImage=${picked.filter((x) => x.image).length}`);
for (const x of picked) console.log(`- [${x.score}][${x.topic}] ${x.source} | ${x.title.slice(0, 40)}`);
