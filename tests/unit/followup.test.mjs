import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const f = require('../../dist-electron/shared/followup.js')

test('todayStr 使用本地日期而不是 UTC 切片', () => {
  // 本地 00:30 用 toISOString 在 +08:00 会变成前一天；todayStr 必须仍是本地当天
  const localEarly = new Date(2026, 0, 2, 0, 30, 0)
  assert.equal(f.todayStr(localEarly), '2026-01-02')
})

test('isoToLocalDate / addDays / daysBetween 基本运算', () => {
  const iso = new Date(2026, 5, 15, 12, 0, 0).toISOString()
  assert.equal(f.isoToLocalDate(iso), '2026-06-15')
  assert.equal(f.isoToLocalDate('not-a-date'), '')

  assert.equal(f.addDays('2026-01-31', 1), '2026-02-01')
  assert.equal(f.addDays('2024-02-28', 1), '2024-02-29')
  assert.equal(f.addDays('2026-01-01', -10), '2025-12-22')
  assert.equal(f.addDays('bad', 1), '')

  assert.equal(f.daysBetween('2026-01-10', '2026-01-01'), 9)
  assert.equal(f.daysBetween('2026-01-01', '2026-01-10'), -9)
  assert.ok(Number.isNaN(f.daysBetween('', '2026-01-01')))
})

test('followUpDaysMap 合并默认表并忽略非法值', () => {
  const defaults = f.followUpDaysMap()
  assert.equal(defaults['已投递'], 7)
  assert.equal(defaults['笔试'], 14)
  assert.equal(defaults['Offer'], 0)

  const custom = f.followUpDaysMap({ 已投递: 15, 二面: 3.9, 一面: -2, Offer: 5 })
  assert.equal(custom['已投递'], 15)
  assert.equal(custom['二面'], 3)
  assert.equal(custom['一面'], 7, '负数应回退默认')
  assert.equal(custom['Offer'], 5)
  assert.equal(custom['三面'], 7)
})

test('computeFollowUpAt 按阶段间隔计算，0 天返回空串', () => {
  assert.equal(f.computeFollowUpAt('2026-01-01', '已投递'), '2026-01-08')
  assert.equal(f.computeFollowUpAt('2026-01-01', '笔试'), '2026-01-15')
  assert.equal(f.computeFollowUpAt('2026-01-01', 'Offer'), '')
  assert.equal(f.computeFollowUpAt('2026-01-01', '已投递', { 已投递: 0 }), '')
  assert.equal(f.computeFollowUpAt('bad', '已投递'), '')
})

test('stageStartDate：未改过状态用投递日期，改过用最后一次状态变更日期', () => {
  const one = { appliedAt: '2026-01-01', statusHistory: [{ status: '已投递', changedAt: '2026-01-05T10:00:00Z' }] }
  assert.equal(f.stageStartDate(one), '2026-01-01')

  const changed = new Date(2026, 1, 10, 12, 0, 0).toISOString()
  const two = {
    appliedAt: '2026-01-01',
    statusHistory: [
      { status: '已投递', changedAt: '2026-01-05T10:00:00Z' },
      { status: '一面', changedAt: changed },
    ],
  }
  assert.equal(f.stageStartDate(two), '2026-02-10')

  assert.equal(f.stageStartDate({ appliedAt: '2026-01-01', statusHistory: [] }), '2026-01-01')
})

test('isFollowUpDue / overdueDays 方向正确', () => {
  assert.equal(f.isFollowUpDue('2026-01-01', '2026-01-02'), true, '已逾期')
  assert.equal(f.isFollowUpDue('2026-01-02', '2026-01-02'), true, '就是今天')
  assert.equal(f.isFollowUpDue('2026-01-03', '2026-01-02'), false, '还没到')
  assert.equal(f.isFollowUpDue('', '2026-01-02'), false)

  assert.equal(f.overdueDays('2026-01-01', '2026-01-04'), 3)
  assert.equal(f.overdueDays('2026-01-04', '2026-01-04'), 0)
  assert.equal(f.overdueDays('2026-01-06', '2026-01-04'), -2)
})

test('isDue 排除终态、关闭提醒和 0 天阶段', () => {
  const base = { status: '已投递', followUpAt: '2026-01-01', followUpDisabled: false }
  assert.equal(f.isDue(base, null, '2026-01-10'), true)
  assert.equal(f.isDue({ ...base, followUpDisabled: true }, null, '2026-01-10'), false)
  assert.equal(f.isDue({ ...base, status: '已挂' }, null, '2026-01-10'), false)
  assert.equal(f.isDue({ ...base, followUpAt: '' }, null, '2026-01-10'), false)
  assert.equal(f.isDue(base, { 已投递: 0 }, '2026-01-10'), false)
  assert.equal(f.isDue(base, null, '2025-12-31'), false)
})
