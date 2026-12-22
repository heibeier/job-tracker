/**
 * 生成端到端测试数据（只写进隔离目录，绝不碰真实用户数据）。
 * 由 tests/run-e2e.mjs 通过 E2E_DATA_DIR 指定输出目录。
 */
import fs from 'node:fs'
import path from 'node:path'

const DIR = process.env.E2E_DATA_DIR
  ? path.resolve(process.env.E2E_DATA_DIR)
  : path.resolve('tests/.tmp/e2e-data')
fs.rmSync(DIR, { recursive: true, force: true })
fs.mkdirSync(DIR, { recursive: true })

const pad = (n) => String(n).padStart(2, '0')
export const day = (offset) => {
  const d = new Date()
  d.setDate(d.getDate() + offset)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}
/** 当天 10:00Z（= 本地 18:00，保证 isoToLocalDate 落在同一天） */
const ts = (offset) => `${day(offset)}T10:00:00.000Z`
const now = new Date().toISOString()

const rec = (o) => ({
  statusHistory: [],
  source: '',
  jobUrl: '',
  jdText: '',
  jdImages: [],
  location: '',
  salary: '',
  employmentType: '',
  experienceRequired: '',
  educationRequired: '',
  responsibilities: [],
  requirements: [],
  skills: [],
  highlights: [],
  companyIntro: '',
  contact: '',
  contactInfo: '',
  resumeVersion: '',
  coverLetter: '',
  followUpAt: '',
  followUpDisabled: false,
  followUpHistory: [],
  notes: '',
  tags: [],
  aiMatchScore: null,
  aiSummary: '',
  createdAt: now,
  updatedAt: now,
  ...o,
})

const list = [
  // A：已投递 20 天，间隔 7 → 跟进日 = 今天-13，逾期 13 天
  rec({
    id: 't-a-overdue-applied',
    company: '逾期科技A',
    position: '已投递满20天',
    status: '已投递',
    appliedAt: day(-20),
    source: 'BOSS直聘',
    skills: ['Python', 'SQL'],
    statusHistory: [{ status: '已投递', changedAt: ts(-20) }],
  }),
  // B：一面，最后一次状态变更在 10 天前，间隔 7 → 逾期 3 天
  rec({
    id: 't-b-overdue-interview',
    company: '逾期科技B',
    position: '一面后10天',
    status: '一面',
    appliedAt: day(-25),
    source: '内推',
    skills: ['Python', 'React'],
    statusHistory: [
      { status: '已投递', changedAt: ts(-25) },
      { status: '一面', changedAt: ts(-10) },
    ],
  }),
  // C：今天刚投，间隔 7 → 今天+7，不该提醒
  rec({
    id: 't-c-not-due',
    company: '正常公司C',
    position: '今天刚投',
    status: '已投递',
    appliedAt: day(0),
    source: 'BOSS直聘',
    skills: ['SQL'],
    statusHistory: [{ status: '已投递', changedAt: ts(0) }],
  }),
  // D：终态，且残留了一个早就过期的跟进日期 → 不该提醒
  rec({
    id: 't-d-terminated',
    company: '已挂公司D',
    position: '终态但有残留日期',
    status: '已挂',
    appliedAt: day(-30),
    source: 'BOSS直聘',
    followUpAt: day(-20),
    statusHistory: [
      { status: '已投递', changedAt: ts(-30) },
      { status: '已挂', changedAt: ts(-20) },
    ],
  }),
  // E：跟进日期为空 → 启动时应被补算成 (今天-3)+7 = 今天+4
  rec({
    id: 't-e-backfill',
    company: '补算公司E',
    position: '跟进日期为空',
    status: '已投递',
    appliedAt: day(-3),
    source: '官网',
    followUpAt: '',
    statusHistory: [{ status: '已投递', changedAt: ts(-3) }],
  }),
  // F：手动指定过跟进日期的记录，应原样保留
  rec({
    id: 't-f-manual',
    company: '手动公司F',
    position: '手动指定跟进日',
    status: '已投递',
    appliedAt: day(-2),
    source: '内推',
    followUpAt: day(5),
    statusHistory: [{ status: '已投递', changedAt: ts(-2) }],
  }),
  // G：用户主动清空了跟进日期（关闭提醒）→ 启动补算也不能给它填回去
  rec({
    id: 't-g-disabled',
    company: '关闭提醒公司G',
    position: '手动关闭跟进提醒',
    status: '已投递',
    appliedAt: day(-10),
    source: '其他',
    followUpAt: '',
    followUpDisabled: true,
    statusHistory: [{ status: '已投递', changedAt: ts(-10) }],
  }),
]

fs.writeFileSync(path.join(DIR, 'applications.json'), JSON.stringify(list, null, 2), 'utf8')

console.log('测试数据目录:', DIR)
console.log('今天:', day(0))
console.log('预期：')
console.log(`  A 逾期科技A  → 跟进日 ${day(-13)}，逾期 13 天  【该提醒】`)
console.log(`  B 逾期科技B  → 跟进日 ${day(-3)}，逾期 3 天    【该提醒】`)
console.log(`  C 正常公司C  → 跟进日 ${day(7)}，未到期        【不提醒】`)
console.log(`  D 已挂公司D  → 残留 ${day(-20)}，终态           【不提醒】`)
console.log(`  E 补算公司E  → 空，应被补算为 ${day(4)}          【不提醒】`)
console.log(`  F 手动公司F  → ${day(5)}，应原样保留            【不提醒】`)
console.log(`  G 关闭公司G  → 手动关闭提醒，保持空             【不提醒】`)
console.log('\n预期到期条数: 2')
