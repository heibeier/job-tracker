/**
 * 统计看板端到端验证：数据来自 make-fixture.mjs 的 7 条固定记录。
 */
import { connectCdp, createChecker } from './cdp.mjs'

const PORT = Number(process.argv[2] || 9224)
const { evaluate, waitFor, sleep, close } = await connectCdp(PORT)
const { check, failures, finish } = createChecker()

await waitFor(`!!document.querySelector('.list-row')`)
await evaluate(`[...document.querySelectorAll('.seg button')].find(b => b.textContent.trim() === '统计').click(); true`)
await waitFor(`!!document.querySelector('.stats')`)
await sleep(200)

console.log('【1】统计卡片：总投递 / 进行中 / 有进展 / 面试 / Offer / 平均首次进展')
const cards = await evaluate(`(() => {
  const out = {}
  for (const card of document.querySelectorAll('.stat-card')) {
    const label = card.querySelector('.stat-label').textContent.trim()
    out[label] = {
      value: card.querySelector('.stat-value').textContent.replace(/\\s+/g,' ').trim(),
      sub: card.querySelector('.stat-sub').textContent.trim(),
    }
  }
  return out
})()`)
console.log(' ', JSON.stringify(cards, null, 0))
check('总投递', cards['总投递']?.value, '7')
check('进行中', cards['进行中']?.value, '6')
check('有进展 2 条（B 一面 + D 已挂）', cards['有进展']?.value, '2')
check('回复率 29%', cards['有进展']?.sub, '回复率 29%')
check('进入笔试/面试 1 条', cards['进入笔试/面试']?.value, '1')
check('面试率 14%', cards['进入笔试/面试']?.sub, '面试率 14%')
check('Offer 0', cards['Offer']?.value, '0')
check('平均首次进展 12.5 天', cards['平均首次进展']?.value, '12.5 天')

console.log('\n【2】状态分布 11 个阶段 + 正确计数')
const statusBars = await evaluate(`(() => {
  const rows = [...document.querySelectorAll('.stat-bar-row')]
  const out = {}
  for (const r of rows) out[r.querySelector('.stat-bar-label').textContent.trim()] = r.querySelector('.stat-bar-count').textContent.trim()
  return { count: rows.length, out }
})()`)
check('状态行数', statusBars.count, 11)
check('已投递 5', statusBars.out['已投递'], '5')
check('一面 1', statusBars.out['一面'], '1')
check('已挂 1', statusBars.out['已挂'], '1')
check('Offer 0', statusBars.out['Offer'], '0')

console.log('\n【3】近 6 个月趋势：6 根柱子，数量合计等于总投递')
const trend = await evaluate(`(() => {
  const cols = [...document.querySelectorAll('.trend-col')]
  return { count: cols.length, nums: cols.map(c => Number(c.querySelector('.trend-count').textContent.trim())) }
})()`)
console.log(' ', JSON.stringify(trend))
check('趋势柱数', trend.count, 6)
check('近 6 个月合计 7 条', trend.nums.reduce((s, n) => s + n, 0), 7)

console.log('\n【4】渠道效果表')
const channels = await evaluate(`(() => {
  const rows = [...document.querySelectorAll('.channel-row')].filter(r => !r.classList.contains('channel-head'))
  return rows.map(r => [...r.children].map(c => c.textContent.replace(/\\s+/g,' ').trim()))
})()`)
console.log(' ', JSON.stringify(channels))
const boss = channels.find((r) => r[0] === 'BOSS直聘')
const nei = channels.find((r) => r[0] === '内推')
check('BOSS直聘 投递/进展/面试/Offer/回复率', boss, ['BOSS直聘', '3', '1', '0', '0', '33%'])
check('内推 投递/进展/面试/Offer/回复率', nei, ['内推', '2', '1', '1', '0', '50%'])

console.log('\n【5】高频技能云')
const skills = await evaluate(`(() => {
  const out = {}
  for (const p of document.querySelectorAll('.skill-pill')) {
    out[p.childNodes[0].textContent.trim()] = p.querySelector('.skill-count').textContent.trim()
  }
  return out
})()`)
console.log(' ', JSON.stringify(skills))
check('Python 2', skills['Python'], '2')
check('SQL 2', skills['SQL'], '2')
check('React 1', skills['React'], '1')

console.log('\n【6】统计跟随左侧筛选')
await evaluate(`[...document.querySelectorAll('.filter-item')].find(b => b.textContent.includes('一面')).click(); true`)
await sleep(300)
const filtered = await evaluate(`(() => ({
  head: document.querySelector('.stats-head')?.textContent.replace(/\\s+/g,' ').trim(),
  total: [...document.querySelectorAll('.stat-card')].find(c => c.querySelector('.stat-label').textContent.trim() === '总投递')?.querySelector('.stat-value').textContent.trim(),
}))()`)
console.log(' ', JSON.stringify(filtered))
check('标题显示筛选后 1 条', filtered.head, '投递统计基于当前筛选的 1 条记录')
check('总投递变为 1', filtered.total, '1')

await evaluate(`[...document.querySelectorAll('.filter-item')].find(b => b.textContent.trim().startsWith('全部状态')).click(); true`)
await sleep(200)

console.log('\n【7】切回列表视图正常')
await evaluate(`[...document.querySelectorAll('.seg button')].find(b => b.textContent.trim() === '列表').click(); true`)
await waitFor(`!!document.querySelector('.list-row')`)
check('列表视图恢复', await evaluate(`document.querySelectorAll('.list-row').length`), 7)

close()
process.exit(finish())
