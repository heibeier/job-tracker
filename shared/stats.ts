/**
 * 统计看板的数据计算（纯函数，主进程/渲染层/单元测试共用）。
 *
 * 所有原始数据都来自 Application：
 *  - 投递日期 appliedAt
 *  - 状态流转 statusHistory（每次改状态自动追加）
 *  - 渠道 source / 技能 skills
 */
import type { Application, AppStatus } from './types'
import { STATUS_ORDER, TERMINAL_STATUSES } from './types'
import { daysBetween, isoToLocalDate, todayStr } from './followup'

/** 被视为「已有进展 / 有回复」的状态（不再是刚投出去的已投递） */
const INTERVIEW_STATUSES: AppStatus[] = ['笔试', '一面', '二面', '三面', 'HR面', 'Offer']

const INTERVIEW_SET = new Set<string>(INTERVIEW_STATUSES)

export interface ChannelStat {
  source: string
  total: number
  /** 有进展（状态不再是已投递）的条数 */
  progressed: number
  /** 进入过笔试/面试/Offer 阶段的条数 */
  interviewed: number
  /** 拿到 Offer 的条数 */
  offered: number
  /** 0~1，已四舍五入到 3 位小数 */
  replyRate: number
  interviewRate: number
  offerRate: number
}

export interface MonthStat {
  /** YYYY-MM */
  month: string
  /** 显示用标签，如 7月 */
  label: string
  count: number
}

export interface StatsSummary {
  total: number
  active: number
  offers: number
  /** 有进展（不是仅停留在已投递）的条数 */
  progressed: number
  /** 有进展占比 0~1 */
  replyRate: number
  /** 进入过笔试/面试/Offer 的条数 */
  interviewed: number
  /** 面试率 0~1 */
  interviewRate: number
  /** 投递 → 第一次有进展平均天数（没有样本时为 null） */
  avgProgressDays: number | null
  statusCounts: Record<AppStatus, number>
  channels: ChannelStat[]
  months: MonthStat[]
  topSkills: { skill: string; count: number }[]
}

function ratio(n: number, d: number): number {
  if (d <= 0) return 0
  return Math.round((n / d) * 1000) / 1000
}

/** 是否已脱离「刚投递」阶段（看当前状态或历史里的任意状态） */
export function hasProgress(app: Pick<Application, 'status' | 'statusHistory'>): boolean {
  if (app.status !== '已投递') return true
  return app.statusHistory.some((h) => h.status !== '已投递')
}

/** 是否进入过笔试/面试/Offer 阶段 */
export function hasInterview(app: Pick<Application, 'status' | 'statusHistory'>): boolean {
  if (INTERVIEW_SET.has(app.status)) return true
  return app.statusHistory.some((h) => INTERVIEW_SET.has(h.status))
}

function monthKey(d: Date): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  return `${y}-${m}`
}

/** 最近 n 个月（含当月）的投递数，按时间从早到晚 */
export function monthlyTrend(apps: Application[], months = 6, today: string = todayStr()): MonthStat[] {
  const [y, m] = today.split('-').map(Number)
  if (!Number.isFinite(y) || !Number.isFinite(m)) return []

  const keys: string[] = []
  for (let i = months - 1; i >= 0; i--) {
    const d = new Date(y, m - 1 - i, 1)
    keys.push(monthKey(d))
  }
  const counts = new Map<string, number>(keys.map((k) => [k, 0]))
  for (const a of apps) {
    const key = (a.appliedAt || '').slice(0, 7)
    if (counts.has(key)) counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  return keys.map((k) => ({
    month: k,
    label: `${Number(k.slice(5, 7))}月`,
    count: counts.get(k) ?? 0,
  }))
}

/** 计算投递 → 第一次有进展的平均天数 */
function averageProgressDays(apps: Application[]): number | null {
  const samples: number[] = []
  for (const a of apps) {
    if (!hasProgress(a)) continue
    const first = a.statusHistory.find((h) => h.status !== '已投递')
    if (!first) continue
    const changed = isoToLocalDate(first.changedAt)
    const days = daysBetween(changed, a.appliedAt)
    if (Number.isFinite(days) && days >= 0) samples.push(days)
  }
  if (samples.length === 0) return null
  const avg = samples.reduce((s, n) => s + n, 0) / samples.length
  return Math.round(avg * 10) / 10
}

export function computeStats(apps: Application[], today: string = todayStr()): StatsSummary {
  const statusCounts = Object.fromEntries(STATUS_ORDER.map((s) => [s, 0])) as Record<
    AppStatus,
    number
  >
  for (const a of apps) {
    if (statusCounts[a.status] !== undefined) statusCounts[a.status]++
  }

  const total = apps.length
  const progressed = apps.filter((a) => hasProgress(a)).length
  const interviewed = apps.filter((a) => hasInterview(a)).length
  const offers = apps.filter((a) => a.status === 'Offer').length
  const active = apps.filter((a) => !TERMINAL_STATUSES.includes(a.status)).length

  // 渠道聚合
  const channelMap = new Map<
    string,
    { total: number; progressed: number; interviewed: number; offered: number }
  >()
  for (const a of apps) {
    const source = (a.source || '').trim() || '未填写'
    const cur = channelMap.get(source) ?? { total: 0, progressed: 0, interviewed: 0, offered: 0 }
    cur.total++
    if (hasProgress(a)) cur.progressed++
    if (hasInterview(a)) cur.interviewed++
    if (a.status === 'Offer') cur.offered++
    channelMap.set(source, cur)
  }
  const channels: ChannelStat[] = [...channelMap.entries()]
    .map(([source, v]) => ({
      source,
      total: v.total,
      progressed: v.progressed,
      interviewed: v.interviewed,
      offered: v.offered,
      replyRate: ratio(v.progressed, v.total),
      interviewRate: ratio(v.interviewed, v.total),
      offerRate: ratio(v.offered, v.total),
    }))
    .sort((a, b) => b.total - a.total || b.progressed - a.progressed || a.source.localeCompare(b.source))

  // 技能关键词频次
  const skillMap = new Map<string, { label: string; count: number }>()
  for (const a of apps) {
    const seen = new Set<string>()
    for (const raw of a.skills) {
      const label = raw.trim()
      if (!label) continue
      const key = label.toLowerCase()
      if (seen.has(key)) continue
      seen.add(key)
      const cur = skillMap.get(key)
      if (cur) cur.count++
      else skillMap.set(key, { label, count: 1 })
    }
  }
  const topSkills = [...skillMap.values()]
    .map((x) => ({ skill: x.label, count: x.count }))
    .sort((a, b) => b.count - a.count || a.skill.localeCompare(b.skill))
    .slice(0, 10)

  return {
    total,
    active,
    offers,
    progressed,
    replyRate: ratio(progressed, total),
    interviewed,
    interviewRate: ratio(interviewed, total),
    avgProgressDays: averageProgressDays(apps),
    statusCounts,
    channels,
    months: monthlyTrend(apps, 6, today),
    topSkills,
  }
}
