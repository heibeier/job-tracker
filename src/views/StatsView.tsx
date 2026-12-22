import type { Application } from '../types'
import { STATUS_ORDER, computeStats } from '../types'

interface Props {
  apps: Application[]
}

function pct(r: number): string {
  return `${Math.round(r * 100)}%`
}

/** 统计视图：基于当前筛选后的数据计算，纯展示 */
export default function StatsView({ apps }: Props) {
  if (apps.length === 0) {
    return <div className="empty">当前筛选下没有可统计的记录</div>
  }

  const s = computeStats(apps)
  const maxStatus = Math.max(1, ...Object.values(s.statusCounts))
  const maxMonth = Math.max(1, ...s.months.map((m) => m.count))
  const offerRate = s.total > 0 ? s.offers / s.total : 0

  return (
    <div className="stats">
      <div className="stats-head">
        <strong>投递统计</strong>
        <span>基于当前筛选的 {s.total} 条记录</span>
      </div>

      <div className="stat-cards">
        <div className="stat-card">
          <div className="stat-label">总投递</div>
          <div className="stat-value">{s.total}</div>
          <div className="stat-sub">全部记录</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">进行中</div>
          <div className="stat-value">{s.active}</div>
          <div className="stat-sub">未到 Offer / 已拒 / 已挂 / 已放弃</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">有进展</div>
          <div className="stat-value">{s.progressed}</div>
          <div className="stat-sub">回复率 {pct(s.replyRate)}</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">进入笔试/面试</div>
          <div className="stat-value">{s.interviewed}</div>
          <div className="stat-sub">面试率 {pct(s.interviewRate)}</div>
        </div>
        <div className="stat-card accent">
          <div className="stat-label">Offer</div>
          <div className="stat-value">{s.offers}</div>
          <div className="stat-sub">Offer 率 {pct(offerRate)}</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">平均首次进展</div>
          <div className="stat-value">
            {s.avgProgressDays === null ? '—' : `${s.avgProgressDays}`}
            {s.avgProgressDays !== null && <small> 天</small>}
          </div>
          <div className="stat-sub">投递 → 第一次状态变化</div>
        </div>
      </div>

      <div className="stats-grid">
        <section className="stat-panel">
          <div className="stat-panel-title">状态分布</div>
          <div className="status-bars">
            {STATUS_ORDER.map((st) => {
              const count = s.statusCounts[st] ?? 0
              return (
                <div className="stat-bar-row" key={st}>
                  <span className={`dot status-${st}`} />
                  <span className="stat-bar-label">{st}</span>
                  <div className="stat-bar-track">
                    <div
                      className={`stat-bar-fill status-${st}`}
                      style={{ width: count > 0 ? `${(count / maxStatus) * 100}%` : '0%' }}
                    />
                  </div>
                  <span className="stat-bar-count">{count}</span>
                </div>
              )
            })}
          </div>
        </section>

        <section className="stat-panel">
          <div className="stat-panel-title">近 6 个月投递趋势</div>
          <div className="trend-chart">
            {s.months.map((m) => (
              <div className="trend-col" key={m.month} title={`${m.month}：${m.count} 条`}>
                <div className="trend-count">{m.count}</div>
                <div className="trend-bar-wrap">
                  <div
                    className="trend-bar"
                    style={{
                      height: m.count === 0 ? '2px' : `${(m.count / maxMonth) * 100}%`,
                    }}
                  />
                </div>
                <div className="trend-label">{m.label}</div>
              </div>
            ))}
          </div>
          {s.months.every((m) => m.count === 0) && (
            <div className="stat-empty">最近 6 个月还没有投递记录</div>
          )}
        </section>
      </div>

      <section className="stat-panel">
        <div className="stat-panel-title">渠道效果</div>
        {s.channels.length === 0 ? (
          <div className="stat-empty">还没有记录渠道</div>
        ) : (
          <div className="table-scroll">
            <div className="channel-table">
              <div className="channel-row channel-head">
                <span>渠道</span>
                <span>投递</span>
                <span>有进展</span>
                <span>面试</span>
                <span>Offer</span>
                <span>回复率</span>
              </div>
              {s.channels.map((c) => (
                <div className="channel-row" key={c.source}>
                  <span className="channel-name">{c.source}</span>
                  <span>{c.total}</span>
                  <span>{c.progressed}</span>
                  <span>{c.interviewed}</span>
                  <span>{c.offered}</span>
                  <span className="channel-rate">
                    <span className="rate-bar">
                      <span className="rate-bar-fill" style={{ width: pct(c.replyRate) }} />
                    </span>
                    <span className="rate-num">{pct(c.replyRate)}</span>
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      <section className="stat-panel">
        <div className="stat-panel-title">高频技能关键词 Top {s.topSkills.length}</div>
        {s.topSkills.length === 0 ? (
          <div className="stat-empty">还没有结构化技能关键词（可用 AI 解析 JD 自动提取）</div>
        ) : (
          <div className="skill-cloud">
            {s.topSkills.map((k) => (
              <span className="skill-pill" key={k.skill}>
                {k.skill}
                <span className="skill-count">{k.count}</span>
              </span>
            ))}
          </div>
        )}
      </section>
    </div>
  )
}
