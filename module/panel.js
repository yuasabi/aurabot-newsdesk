const { useState, useEffect } = React

return function Panel({ settings }) {
  const [items, setItems] = useState([])
  const [builtAt, setBuiltAt] = useState('')
  const [total, setTotal] = useState(0)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')

  const load = async () => {
    const r = await call('/items')
    if (!r) return
    setItems(r.items || [])
    setBuiltAt(r.builtAt || '')
    setTotal(r.total || 0)
    setErr(r.error || '')
  }

  useEffect(() => { load() }, [])

  const rebuild = async () => {
    setBusy(true)
    const r = await call('/rebuild', {})
    setBusy(false)
    if (r && r.items) {
      setItems(r.items)
      setBuiltAt(r.builtAt || '')
      if (r.message) toast(r.message)
      if (!r.ok) setErr(r.message || '抓取失败')
    }
  }

  const when = builtAt ? new Date(builtAt).toLocaleString('zh-CN') : '还没跑过'

  return h('div', null,
    h(ui.Card, { title: '今日新闻' },
      h('div', { className: 'ab-muted ab-small' }, `上次抓：${when}　共 ${total} 条`),
      h('div', { style: { marginTop: '10px', display: 'flex', gap: '8px' } },
        h(ui.Btn, { onClick: rebuild, disabled: busy }, busy ? '抓取中…' : '重新抓一轮'),
        h(ui.Btn, { onClick: load }, '刷新列表')
      ),
      err ? h('p', { className: 'ab-small', style: { color: '#c0392b' } }, err) : null
    ),
    items.length === 0
      ? h(ui.Empty, null, '还没有内容，点上面「重新抓一轮」')
      : h('div', { style: { marginTop: '12px', display: 'flex', flexDirection: 'column', gap: '8px' } },
          items.map((x, i) =>
            h(ui.Card, { key: i },
              h('a', {
                href: x.url, target: '_blank', rel: 'noreferrer',
                style: { color: 'inherit', textDecoration: 'none', fontWeight: 600 },
              }, x.title),
              h('div', { className: 'ab-muted ab-small', style: { marginTop: '4px' } },
                `${x.source}${x.time ? ' · ' + new Date(x.time).toLocaleString('zh-CN') : ''}`)
            )
          )
        )
  )
}
