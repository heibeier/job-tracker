/**
 * 跟进提醒端到端验证（跑在隔离数据目录上）。
 *
 * 全程只用 JS 调用 window.api / DOM.click()，不注入真实鼠标事件。
 * 日期全部按「今天」动态推导，避免写死日期隔天就失效。
 */
const PORT = Number(process.argv[2] || 9224)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

function addDays(dateStr, n) {
  const [y, m, d] = dateStr.split('-').map(Number)
  const t = new Date(Date.UTC(y, m - 1, d) + n * 86400000)
  const p = (x) => String(x).padStart(2, '0')
  return `${t.getUTCFullYear()}-${p(t.getUTCMonth() + 1)}-${p(t.getUTCDate())}`
}

for (let i = 0; i < 80; i++) {
  try {
    const l = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()
    if (l.some((t) => t.type === 'page' && t.webSocketDebuggerUrl)) break
  } catch {}
  await sleep(500)
}
const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()
const page = list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl)
const ws = new WebSocket(page.webSocketDebuggerUrl)
await new Promise((res, rej) => {
  ws.addEventListener('open', res, { once: true })
  ws.addEventListener('error', rej, { once: true })
})
let seq = 0
const pending = new Map()
ws.addEventListener('message', (ev) => {
  const m = JSON.parse(ev.data)
  const s = pending.get(m.id)
  if (!s) return
  pending.delete(m.id)
  m.error ? s.reject(new Error(JSON.stringify(m.error))) : s.resolve(m.result)
})
const send = (method, params = {}) =>
  new Promise((resolve, reject) => {
    const id = ++seq
    pending.set(id, { resolve, reject })
    ws.send(JSON.stringify({ id, method, params }))
  })
const evaluate = async (e) => {
  const r = await send('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true })
  if (r.exceptionDetails) throw new Error('页面内报错: ' + JSON.stringify(r.exceptionDetails))
  return r.result.value
}

let fail = 0
function check(label, actual, expected) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected)
  if (!ok) fail++
  console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${label}: ${JSON.stringify(actual)}${ok ? '' : ` / 期望 ${JSON.stringify(expected)}`}`)
}

for (let i = 0; i < 60; i++) {
  if (await evaluate(`!!document.querySelector('.list-row')`)) break
  await sleep(250)
}
const today = await evaluate(`(() => { const d=new Date(); const p=n=>String(n).padStart(2,'0'); return d.getFullYear()+'-'+p(d.getMonth()+1)+'-'+p(d.getDate()) })()`)
console.log(`今天 = ${today}\n`)

// 读主进程里的真实数据（走 IPC，等于看磁盘）
const byId = async (id) =>
  evaluate(
    `window.api.get(${JSON.stringify(id)}).then(a => a ? {followUpAt:a.followUpAt, status:a.status, followUpDisabled:a.followUpDisabled, followUpHistory:a.followUpHistory} : null)`,
  )

console.log('【1】启动时补算存量记录 + 不覆盖手动指定 + 终态不补算 + 尊重手动关闭')
{
  const e = await byId('t-e-backfill')
  check('E 跟进日期为空 → 补算为 今天+4', e.followUpAt, addDays(today, 4))
  const f = await byId('t-f-manual')
  check('F 手动指定 → 原样保留', f.followUpAt, addDays(today, 5))
  const d = await byId('t-d-terminated')
  check('D 终态残留日期 → 原样保留且不算到期', d.followUpAt, addDays(today, -20))
  const g = await byId('t-g-disabled')
  check('G 手动关闭 → 保持空（不补算）', g.followUpAt, '')
  check('G followUpDisabled = true', g.followUpDisabled, true)
}

console.log('\n【2】到期判定：只有 A、B 该提醒')
const dueInfo = await evaluate(`(() => {
  const item = document.querySelector('.filter-item.due')
  const dueRows = [...document.querySelectorAll('.list-row.due')].map(r => r.querySelector('.company').childNodes[0].textContent.trim())
  return {
    侧栏入口存在: !!item,
    侧栏文案: item ? item.textContent.replace(/\\s+/g,' ').trim() : null,
    到期行数: dueRows.length,
    到期记录: dueRows.sort(),
  }
})()`)
console.log(' ', JSON.stringify(dueInfo, null, 0))
check('侧栏「该跟进了」入口存在', dueInfo.侧栏入口存在, true)
check('侧栏计数为 2', /该跟进了\s*2/.test(dueInfo.侧栏文案 ?? ''), true)
check('到期行数', dueInfo.到期行数, 2)
check('到期记录就是 A 和 B', dueInfo.到期记录, ['逾期科技A', '逾期科技B'])

console.log('\n【3】列表行上的逾期徽标')
const badges = await evaluate(`[...document.querySelectorAll('.list-row.due .due-badge')].map(b => b.textContent.trim()).sort()`)
console.log(' ', JSON.stringify(badges))
check('A 显示逾期 13 天', badges.includes('待跟进 13天'), true)
check('B 显示逾期 3 天', badges.includes('待跟进 3天'), true)

console.log('\n【4】点开到期记录 → 详情顶部出现跟进条和「已完成跟进」')
await evaluate(`[...document.querySelectorAll('.list-row')].find(r => r.textContent.includes('逾期科技A')).click(); true`)
await sleep(400)
const bar = await evaluate(`(() => {
  const b = document.querySelector('.followup-bar')
  return b ? {
    文案: b.textContent.replace(/\\s+/g,' ').trim(),
    是到期态: b.classList.contains('due'),
    有完成按钮: !!b.querySelector('button'),
  } : null
})()`)
console.log(' ', JSON.stringify(bar))
check('跟进条显示为到期态', bar?.是到期态, true)
check('文案含「已逾期 13 天」', /已逾期 13 天/.test(bar?.文案 ?? ''), true)
check('有「已完成跟进」按钮', bar?.有完成按钮, true)

console.log('\n【5】点「已完成跟进」→ 跟进日顺延一个周期，不再提醒，并留下跟进记录')
await evaluate(`document.querySelector('.followup-bar button').click(); true`)
await sleep(700)
const afterDone = await byId('t-a-overdue-applied')
check('A 跟进日 → 今天+7', afterDone.followUpAt, addDays(today, 7))
check('A 留下 1 条跟进记录', afterDone.followUpHistory.length, 1)
check('跟进记录阶段为已投递', afterDone.followUpHistory[0]?.status, '已投递')
check('跟进记录下次日期正确', afterDone.followUpHistory[0]?.nextAt, addDays(today, 7))
check('详情面板显示「跟进记录」', await evaluate(`document.querySelector('.detail').textContent.includes('跟进记录')`), true)
check('到期行数降到 1', await evaluate(`document.querySelectorAll('.list-row.due').length`), 1)
check('侧栏计数降到 1', await evaluate(`/该跟进了\\s*1/.test(document.querySelector('.filter-item.due').textContent.replace(/\\s+/g,' '))`), true)

console.log('\n【6】改状态 → 按新阶段间隔从今天重算')
await evaluate(`window.api.update('t-c-not-due', { status: '已查看' })`)
await sleep(300)
check('C 改为已查看 → 今天+7', (await byId('t-c-not-due')).followUpAt, addDays(today, 7))

console.log('\n【7】改为终态 → 清空跟进日期，不再提醒')
await evaluate(`window.api.update('t-c-not-due', { status: 'Offer' })`)
await sleep(300)
check('C 改为 Offer → 跟进日清空', (await byId('t-c-not-due')).followUpAt, '')

console.log('\n【8】改到长间隔阶段 → 用该阶段的间隔（笔试 14 天）')
await evaluate(`window.api.update('t-c-not-due', { status: '笔试' })`)
await sleep(300)
check('C 改为笔试 → 今天+14', (await byId('t-c-not-due')).followUpAt, addDays(today, 14))

console.log('\n【9】改回活动态：跟进日期重算，状态历史继续累加')
const hist = await evaluate(`window.api.get('t-c-not-due').then(a => a.statusHistory.map(h => h.status))`)
console.log('  C 的状态历史:', JSON.stringify(hist))
check('历史包含 已投递/已查看/Offer/笔试', hist.join('>'), '已投递>已查看>Offer>笔试')

console.log('\n【9b】手动清空跟进日期 → 关闭提醒；改状态后恢复自动计算')
await evaluate(`window.api.update('t-e-backfill', { followUpAt: '' })`)
await sleep(200)
const cleared = await byId('t-e-backfill')
check('清空后日期为空', cleared.followUpAt, '')
check('清空后 followUpDisabled = true', cleared.followUpDisabled, true)
await evaluate(`window.api.update('t-e-backfill', { status: '已查看' })`)
await sleep(200)
const reopened = await byId('t-e-backfill')
check('改状态后按已查看 7 天重算', reopened.followUpAt, addDays(today, 7))
check('改状态后重新启用提醒', reopened.followUpDisabled, false)

console.log('\n【10】新建表单：投递日期在顶部、有快捷按钮、有跟进预览')
const rowsBefore = await evaluate(`document.querySelectorAll('.list-row').length`)
await evaluate(`[...document.querySelectorAll('button')].find(b => b.textContent.includes('新建记录')).click(); true`)
await sleep(400)
await evaluate(`[...document.querySelectorAll('.date-chip')].find(c => c.textContent.trim() === '昨天').click(); true`)
await sleep(250)
const form = await evaluate(`(() => {
  const sections = [...document.querySelectorAll('.modal .form-section')]
  const first = sections[0]
  return {
    第一个分组类名: first.className,
    第一个分组标题: first.querySelector('.section-title').textContent.replace(/\\s+/g,' ').trim(),
    投递日期值: document.querySelector('.date-input').value,
    快捷按钮: [...document.querySelectorAll('.date-chip')].map(c => c.textContent.trim()),
    预览文案: document.querySelector('.followup-preview').textContent.replace(/\\s+/g,' ').trim(),
  }
})()`)
console.log(' ', JSON.stringify(form, null, 0))
check('第一个分组是投递日期', form.第一个分组类名.includes('date-first'), true)
check('快捷按钮', form.快捷按钮, ['今天', '昨天', '前天'])
check('点「昨天」后日期被改', form.投递日期值, addDays(today, -1))
check('预览按 已投递 7 天算（昨天+7 = 今天+6）', form.预览文案.includes(`将在 ${addDays(today, 6)} 提醒你跟进`), true)

// 手动填一个跟进日期 → 再清空：预览应显示「不提醒」
const setFollowUpDate = (v) =>
  evaluate(`(() => {
    const field = [...document.querySelectorAll('.field')].find(f => f.querySelector('span')?.textContent.trim() === '跟进日期')
    const input = field.querySelector('input')
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
    setter.call(input, ${JSON.stringify(v)})
    input.dispatchEvent(new Event('input', { bubbles: true }))
    input.dispatchEvent(new Event('change', { bubbles: true }))
    return true
  })()`)
await setFollowUpDate(addDays(today, 3))
await sleep(200)
check(
  '手动填跟进日期 → 预览显示手动指定',
  await evaluate(`document.querySelector('.followup-preview').textContent.includes('已手动指定跟进日期')`),
  true,
)
await setFollowUpDate('')
await sleep(200)
check(
  '手动清空跟进日期 → 预览提示不提醒',
  await evaluate(`document.querySelector('.followup-preview').textContent.includes('不提醒')`),
  true,
)

// 关闭弹窗，不保存，避免产生额外记录
await evaluate(`document.querySelector('.modal-foot .btn').click(); true`)
await sleep(300)
check('取消后记录数不变', await evaluate(`document.querySelectorAll('.list-row').length`), rowsBefore)

console.log('\n【11】设置里能改各阶段间隔')
await evaluate(`[...document.querySelectorAll('button')].find(b => b.textContent.trim() === '设置').click(); true`)
await sleep(400)
const s = await evaluate(`(() => {
  const items = [...document.querySelectorAll('.followup-item')]
  return {
    条数: items.length,
    已投递: items.find(i => i.textContent.includes('已投递'))?.querySelector('input').value,
    Offer: items.find(i => i.textContent.includes('Offer'))?.querySelector('input').value,
    笔试: items.find(i => i.textContent.includes('笔试'))?.querySelector('input').value,
  }
})()`)
console.log(' ', JSON.stringify(s))
check('11 个阶段都在', s.条数, 11)
check('已投递默认 7 天', s.已投递, '7')
check('笔试默认 14 天', s.笔试, '14')
check('Offer 默认 0（不提醒）', s.Offer, '0')
await evaluate(`document.querySelector('.modal-foot .btn').click(); true`)
await sleep(300)

console.log(`\n===== ${fail === 0 ? '全部通过' : fail + ' 项失败'} =====`)
ws.close()
process.exit(fail === 0 ? 0 : 1)
