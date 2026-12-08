import { readFileSync, existsSync } from 'node:fs'
import { spawn } from 'node:child_process'

const BASE = process.env.NEWSDESK_DIR || 'D:/Aurabot/news'
const FILE = `${BASE}/news.json`
const SCRIPT = `${BASE}/feed.mjs`

function read() {
  try {
    if (!existsSync(FILE)) return { builtAt: '', total: 0, items: [] }
    return JSON.parse(readFileSync(FILE, 'utf8'))
  } catch {
    return { builtAt: '', total: 0, items: [], error: 'news.json 读不出来' }
  }
}

function rebuild() {
  return new Promise((resolve) => {
    const p = spawn(process.execPath, [SCRIPT], { windowsHide: true })
    let out = ''
    p.stdout.on('data', (d) => { out += String(d) })
    p.stderr.on('data', (d) => { out += String(d) })
    p.on('exit', (code) => resolve({ ok: code === 0, code, out: out.slice(-800) }))
    p.on('error', (e) => resolve({ ok: false, code: -1, out: String(e) }))
  })
}

export default {
  id: 'newsdesk',
  name: '新闻台',
  api: 1,
  settings: [
    { key: 'note', label: '说明', type: 'text', hint: '列表来自 D:/Aurabot/news/news.json，点刷新会重抓微博以外的四个源' },
  ],
  panel: 'panel.js',
  setup(api) {
    api.route('/items', async () => {
      const data = read()
      return { builtAt: data.builtAt || '', total: data.total || 0, items: data.items || [], error: data.error || '' }
    })

    api.route('/rebuild', async () => {
      const r = await rebuild()
      const data = read()
      return { ok: r.ok, message: r.ok ? `抓到 ${data.total} 条，挑了 ${(data.items || []).length} 条` : `抓取失败：${r.out}`, items: data.items || [], builtAt: data.builtAt || '' }
    })

    // 主人 QQ 里 /新闻 直接回今天那份
    api.command({
      name: '新闻',
      desc: '看今天抓的新闻',
      run: async () => {
        const data = read()
        if (!data.items?.length) return '还没抓，先在面板点一下刷新'
        return data.items.map((x, i) => `${i + 1}. ${x.title}（${x.source}）\n${x.url}`).join('\n\n')
      },
    })
  },
}
