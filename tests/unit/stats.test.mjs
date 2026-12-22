import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const s = require('../../dist-electron/shared/stats.js')
const types = require('../../dist-electron/shared/types.js')

const localIso = (date) => new Date(`${date}T12:00:00`).toISOString()

function app(overrides = {}) {
  return {
    id: Math.random().toString(36).slice(2),
    company: '公司',
    position: '岗位',
    status: '已投递',
    statusHistory: [{ status: '已投递', changedAt: localIso('2026-01-01') }],
    appliedAt: '2026-01-01',
    source: '',
    skills: [],
    ...overrides,
  }
}

test('computeStats 统计总数 / 进行中 / 进展 / 面试 / Offer', () => {
  const apps = [
    app({
      status: 'Offer',
      statusHistory: [
        { status: '已投递', changedAt: localIso('2026-01-01') },
        { status: '一面', changedAt: localIso('2026-01-05') },
        { status: 'Offer', changedAt: localIso('2026-01-10') },
      ],
    }),
    app({
      status: '已挂',
      statusHistory: [
        { status: '已投递', changedAt: localIso('2026-01-01') },
        { status: '已挂', changedAt: localIso('2026-01-03') },
      ],
    }),
    app({ status: '已投递' }),
    app({
      status: '一面',
      statusHistory: [
        { status: '已投递', changedAt: localIso('2026-01-01') },
        { status: '一面', changedAt: localIso('2026-01-11') },
      ],
    }),
  ]
  const r = s.computeStats(apps, '2026-02-01')
  assert.equal(r.total, 4)
  assert.equal(r.active, 2) // 已投递 + 一面
  assert.equal(r.offers, 1)
  assert.equal(r.progressed, 3) // 除纯已投递外全部
  assert.equal(r.interviewed, 2) // Offer + 一面
  assert.equal(r.replyRate, 0.75)
  assert.equal(r.interviewRate, 0.5)
  // 有进展的样本：已挂 2 天、Offer 4 天、一面 10 天 → 平均 5.3 天
  assert.equal(r.avgProgressDays, 5.3)
  assert.equal(r.statusCounts['Offer'], 1)
  assert.equal(r.statusCounts['已投递'], 1)
  assert.equal(r.statusCounts['一面'], 1)
  assert.equal(r.statusCounts['已挂'], 1)
})

test('渠道效果聚合 + 空渠道归入未填写', () => {
  const apps = [
    app({ source: 'BOSS直聘', status: '一面', statusHistory: [{ status: '已投递', changedAt: localIso('2026-01-01') }, { status: '一面', changedAt: localIso('2026-01-03') }] }),
    app({ source: 'BOSS直聘', status: '已投递' }),
    app({ source: '内推', status: 'Offer' }),
    app({ source: '' }),
  ]
  const r = s.computeStats(apps, '2026-02-01')
  assert.equal(r.channels.length, 3)
  const boss = r.channels.find((c) => c.source === 'BOSS直聘')
  assert.equal(boss.total, 2)
  assert.equal(boss.progressed, 1)
  assert.equal(boss.interviewed, 1)
  assert.equal(boss.replyRate, 0.5)
  assert.equal(boss.interviewRate, 0.5)
  const nei = r.channels.find((c) => c.source === '内推')
  assert.equal(nei.offered, 1)
  assert.equal(nei.offerRate, 1)
  assert.equal(r.channels.find((c) => c.source === '未填写').total, 1)
})

test('近 6 个月趋势按本地月份聚合', () => {
  const apps = [
    app({ appliedAt: '2026-02-10' }),
    app({ appliedAt: '2026-02-20' }),
    app({ appliedAt: '2025-12-01' }),
    app({ appliedAt: '2025-10-01' }),
    app({ appliedAt: '2025-08-01' }), // 超出 6 个月窗口（窗口从 2025-09 开始）
    app({ appliedAt: '' }),
  ]
  const months = s.monthlyTrend(apps, 6, '2026-02-15')
  assert.deepEqual(
    months.map((m) => m.month),
    ['2025-09', '2025-10', '2025-11', '2025-12', '2026-01', '2026-02'],
  )
  const map = Object.fromEntries(months.map((m) => [m.month, m.count]))
  assert.equal(map['2026-02'], 2)
  assert.equal(map['2025-12'], 1)
  assert.equal(map['2025-10'], 1)
})

test('技能关键词去重计数并取前 10', () => {
  const apps = [
    app({ skills: ['Python', 'SQL', 'python'] }),
    app({ skills: ['SQL', 'React', 'Python'] }),
    app({ skills: ['  ', 'SQL'] }),
  ]
  const r = s.computeStats(apps, '2026-02-01')
  const map = Object.fromEntries(r.topSkills.map((k) => [k.skill.toLowerCase(), k.count]))
  assert.equal(map['python'], 2)
  assert.equal(map['sql'], 3)
  assert.equal(map['react'], 1)
  assert.ok(r.topSkills.length <= 10)
})

test('没有任何记录时不出现 NaN / 除零', () => {
  const r = s.computeStats([], '2026-02-01')
  assert.equal(r.total, 0)
  assert.equal(r.replyRate, 0)
  assert.equal(r.interviewRate, 0)
  assert.equal(r.avgProgressDays, null)
  assert.equal(r.channels.length, 0)
  assert.equal(r.months.length, 6)
  assert.ok(types.STATUS_ORDER.every((st) => r.statusCounts[st] === 0))
})
