/**
 * 精确验证：清空 localStorage → 重新加载 → 按固定步长拖拽，逐步核对宽度与持久化值。
 * 每一步都断言「期望值 == 实际值」，最后把宽度恢复默认，不污染用户数据。
 */
import fs from 'node:fs'
import path from 'node:path'

const PORT = Number(process.argv[2] || 9222)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

for (let i = 0; i < 60; i++) {
  try {
    const l = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()
    if (l.some((t) => t.type === 'page' && t.webSocketDebuggerUrl)) break
  } catch {}
  await sleep(500)
}
const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()
const page = list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl)
if (!page) throw new Error('找不到 CDP 页面目标')

const ws = new WebSocket(page.webSocketDebuggerUrl)
await new Promise((res, rej) => {
  ws.addEventListener('open', res, { once: true })
  ws.addEventListener('error', rej, { once: true })
})

let seq = 0
const pending = new Map()
ws.addEventListener('message', (ev) => {
  const m = JSON.parse(ev.data)
  const slot = pending.get(m.id)
  if (!slot) return
  pending.delete(m.id)
  m.error ? slot.reject(new Error(JSON.stringify(m.error))) : slot.resolve(m.result)
})
const send = (method, params = {}) =>
  new Promise((resolve, reject) => {
    const id = ++seq
    pending.set(id, { resolve, reject })
    ws.send(JSON.stringify({ id, method, params }))
  })
const evaluate = async (expression) => {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
  if (r.exceptionDetails) throw new Error('页面内报错: ' + JSON.stringify(r.exceptionDetails))
  return r.result.value
}

const SNAPSHOT = `(() => {
  const w = (s) => { const el = document.querySelector(s); return el ? Math.round(el.getBoundingClientRect().width) : null }
  return {
    filters: w('.filters'), content: w('.content'), detail: w('.detail'),
    storedFilters: localStorage.getItem('jt.filtersWidth'),
    storedDetail: localStorage.getItem('jt.detailWidth'),
  }
})()`

/** 单步拖拽：dx 正数向右 */
const drag = (index, dx) =>
  evaluate(`(async () => {
    const el = document.querySelectorAll('.resizer')[${index}]
    const b = el.getBoundingClientRect()
    const x0 = b.x + b.width / 2, y0 = b.y + 60
    const ev = (t, cx) => new PointerEvent(t, { bubbles: true, cancelable: true,
      clientX: cx, clientY: y0, button: 0, buttons: 1, pointerId: 1, pointerType: 'mouse', isPrimary: true })
    el.dispatchEvent(ev('pointerdown', x0))
    await new Promise((r) => setTimeout(r, 20))
    window.dispatchEvent(ev('pointermove', x0 + ${dx}))
    await new Promise((r) => requestAnimationFrame(r))
    window.dispatchEvent(ev('pointerup', x0 + ${dx}))
    await new Promise((r) => setTimeout(r, 80))
    return true
  })()`)

let failures = 0
function check(label, actual, expected) {
  const ok = actual === expected
  if (!ok) failures++
  console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${label}: 实际 ${actual} / 期望 ${expected}`)
}

// 1) 清空用户的宽度记忆并重新加载，拿到干净基线
await evaluate(`localStorage.removeItem('jt.filtersWidth'); localStorage.removeItem('jt.detailWidth'); true`)
await send('Page.reload')
await sleep(1500)
for (let i = 0; i < 40; i++) {
  if (await evaluate(`!!document.querySelector('.resizer')`)) break
  await sleep(250)
}
await evaluate(`document.querySelector('.list-row')?.click(); true`)
await sleep(400)

console.log('【基线：未拖拽过，应使用默认宽度 190 / 420】')
let s = await evaluate(SNAPSHOT)
console.log(' ', JSON.stringify(s))
check('左侧栏宽度', s.filters, 190)
check('详情栏宽度', s.detail, 420)
check('手柄数量', await evaluate(`document.querySelectorAll('.resizer').length`), 2)
check('详情栏在内容区右侧', s.detail !== null && s.content !== null, true)
check(
  '详情栏 x > 内容区 x',
  await evaluate(
    `Math.round(document.querySelector('.detail').getBoundingClientRect().x) > Math.round(document.querySelector('.content').getBoundingClientRect().x)`,
  ),
  true,
)

console.log('\n【左栏 +60px → 期望 190+60 = 250】')
await drag(0, 60)
s = await evaluate(SNAPSHOT)
console.log(' ', JSON.stringify(s))
check('左侧栏宽度', s.filters, 250)
check('已写入 localStorage', s.storedFilters, '250')

console.log('\n【左栏 -30px → 期望 250-30 = 220】')
await drag(0, -30)
s = await evaluate(SNAPSHOT)
check('左侧栏宽度', s.filters, 220)

console.log('\n【左栏 -600px → 期望夹到下限 150】')
await drag(0, -600)
s = await evaluate(SNAPSHOT)
check('左侧栏宽度', s.filters, 150)

console.log('\n【左栏 +600px → 期望夹到上限 380】')
await drag(0, 600)
s = await evaluate(SNAPSHOT)
check('左侧栏宽度', s.filters, 380)

console.log('\n【右栏 +80px（向左拖）→ 期望 420+80 = 500】')
await drag(1, -80)
s = await evaluate(SNAPSHOT)
console.log(' ', JSON.stringify(s))
check('详情栏宽度', s.detail, 500)
check('已写入 localStorage', s.storedDetail, '500')

console.log('\n【右栏继续向左拖 2000px → 期望夹到上限 760】')
await drag(1, -2000)
s = await evaluate(SNAPSHOT)
console.log(' ', JSON.stringify(s))
check('详情栏宽度', s.detail, 760)
check('内容区剩余宽度 ≥ 360', s.content >= 360, true)

console.log('\n【双击左手柄 → 期望恢复默认 190】')
await evaluate(`document.querySelectorAll('.resizer')[0].dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); true`)
await sleep(200)
s = await evaluate(SNAPSHOT)
check('左侧栏宽度', s.filters, 190)

console.log('\n【双击右手柄 → 期望恢复默认 420】')
await evaluate(`document.querySelectorAll('.resizer')[1].dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); true`)
await sleep(200)
s = await evaluate(SNAPSHOT)
console.log(' ', JSON.stringify(s))
check('详情栏宽度', s.detail, 420)

console.log('\n【键盘方向键 → 期望焦点手柄可用方向键微调】')
await evaluate(`document.querySelectorAll('.resizer')[1].focus(); true`)
for (let i = 0; i < 2; i++) {
  await evaluate(
    `document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, cancelable: true })); true`,
  )
  await sleep(80)
}
s = await evaluate(SNAPSHOT)
check('详情栏宽度（两次 ArrowLeft 各 +16）', s.detail, 452)

console.log(`\n===== ${failures === 0 ? '全部通过' : failures + ' 项失败'} =====`)

// 收尾：把宽度恢复默认，避免把测试用的尺寸留给用户
await evaluate(`localStorage.removeItem('jt.filtersWidth'); localStorage.removeItem('jt.detailWidth'); true`)
await sleep(100)

const shot = await send('Page.captureScreenshot', { format: 'png' })
const outDir = path.resolve(process.env.E2E_OUT_DIR || 'tests/.tmp')
fs.mkdirSync(outDir, { recursive: true })
const out = path.join(outDir, 'e2e-resize.png')
fs.writeFileSync(out, Buffer.from(shot.data, 'base64'))
console.log('截图:', out)

ws.close()
process.exit(failures === 0 ? 0 : 1)
