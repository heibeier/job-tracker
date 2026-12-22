import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const require = createRequire(import.meta.url)
const STORE_PATH = '../../dist-electron/electron/store.js'
const { addDays, todayStr } = require('../../dist-electron/shared/followup.js')

/** 每个测试用独立的临时数据目录 + 重新加载 store 模块（清掉内存缓存） */
function freshStore(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jt-store-'))
  process.env.JOB_TRACKER_DATA_DIR = dir
  const resolved = require.resolve(STORE_PATH)
  delete require.cache[resolved]
  const store = require(STORE_PATH)
  t.after(() => {
    try {
      fs.rmSync(dir, { recursive: true, force: true })
    } catch {}
  })
  return { dir, store }
}

test('normalize 把缺失/非法字段补齐为合法结构', (t) => {
  const { store } = freshStore(t)
  const a = store.normalize({ status: '不存在的状态', followUpHistory: [{ status: '一面', doneAt: 'x', nextAt: 'y' }, { status: 'bad' }] })
  assert.equal(a.status, '已投递')
  assert.equal(a.followUpDisabled, false)
  assert.equal(a.followUpHistory.length, 1)
  assert.deepEqual(a.followUpHistory[0], { doneAt: 'x', status: '一面', nextAt: 'y' })
  assert.deepEqual(a.jdImages, [])
  assert.equal(a.aiMatchScore, null)
  assert.ok(a.id && a.createdAt && a.updatedAt)
})

test('createApp 计算初始跟进日期，并尊重显式关闭', (t) => {
  const { store } = freshStore(t)
  const a = store.createApp({ company: 'A', position: 'P', appliedAt: '2026-01-01' })
  assert.equal(a.followUpAt, '2026-01-08')
  assert.equal(a.statusHistory.length, 1)
  assert.equal(a.followUpDisabled, false)

  const b = store.createApp({ company: 'B', position: 'P', appliedAt: '2026-01-01', followUpAt: '2026-02-01' })
  assert.equal(b.followUpAt, '2026-02-01')

  const c = store.createApp({ company: 'C', position: 'P', appliedAt: '2026-01-01', followUpAt: '', followUpDisabled: true })
  assert.equal(c.followUpAt, '')
  assert.equal(c.followUpDisabled, true)

  const d = store.createApp({ company: 'D', position: 'P', appliedAt: '2026-01-01', status: 'Offer' })
  assert.equal(d.followUpAt, '')
})

test('updateApp：改状态追加历史并从今天重算，显式清空则关闭提醒', (t) => {
  const { store } = freshStore(t)
  const today = todayStr()
  const a = store.createApp({ company: 'A', position: 'P', appliedAt: '2026-01-01' })
  const b = store.updateApp(a.id, { status: '笔试' })
  assert.equal(b.followUpAt, addDays(today, 14))
  assert.deepEqual(b.statusHistory.map((h) => h.status), ['已投递', '笔试'])

  const d = store.updateApp(a.id, { followUpAt: '' })
  assert.equal(d.followUpAt, '')
  assert.equal(d.followUpDisabled, true)

  // 用户清空后改状态 → 重新进入自动计算，关闭标记被解除
  const e = store.updateApp(a.id, { status: '一面' })
  assert.equal(e.followUpAt, addDays(today, 7))
  assert.equal(e.followUpDisabled, false)
})

test('updateApp：未改过状态时修正投递日期会重算跟进日；改过状态则保留', (t) => {
  const { store } = freshStore(t)
  const a = store.createApp({ company: 'A', position: 'P', appliedAt: '2026-01-01' })
  const b = store.updateApp(a.id, { appliedAt: '2026-01-10' })
  assert.equal(b.followUpAt, '2026-01-17')

  // 改过状态后（history 长度 > 1），再改投递日期不应把当前阶段的跟进日冲掉
  const c = store.updateApp(a.id, { status: '一面' })
  const d = store.updateApp(a.id, { appliedAt: '2026-01-20' })
  assert.equal(d.followUpAt, c.followUpAt)
})

test('backfillFollowUp 只补空值，跳过关闭提醒和终态，不覆盖已有日期', (t) => {
  const { dir, store } = freshStore(t)
  const raw = [
    {
      id: 'empty',
      company: '空白',
      position: 'P',
      status: '已投递',
      appliedAt: '2026-01-01',
      statusHistory: [{ status: '已投递', changedAt: '2026-01-01T02:00:00.000Z' }],
    },
    {
      id: 'disabled',
      company: '关闭',
      position: 'P',
      status: '已投递',
      appliedAt: '2026-01-01',
      followUpAt: '',
      followUpDisabled: true,
      statusHistory: [{ status: '已投递', changedAt: '2026-01-01T02:00:00.000Z' }],
    },
    {
      id: 'manual',
      company: '手动',
      position: 'P',
      status: '已投递',
      appliedAt: '2026-01-01',
      followUpAt: '2026-03-01',
      statusHistory: [{ status: '已投递', changedAt: '2026-01-01T02:00:00.000Z' }],
    },
    {
      id: 'terminal',
      company: '终态',
      position: 'P',
      status: '已挂',
      appliedAt: '2026-01-01',
      statusHistory: [
        { status: '已投递', changedAt: '2026-01-01T02:00:00.000Z' },
        { status: '已挂', changedAt: '2026-01-10T02:00:00.000Z' },
      ],
    },
  ]
  fs.writeFileSync(path.join(dir, 'applications.json'), JSON.stringify(raw), 'utf8')
  // 重新加载，让 store 读到刚写入的文件
  const count = store.backfillFollowUp()
  assert.equal(count, 1)
  assert.equal(store.getApp('empty').followUpAt, '2026-01-08')
  assert.equal(store.getApp('disabled').followUpAt, '')
  assert.equal(store.getApp('disabled').followUpDisabled, true)
  assert.equal(store.getApp('manual').followUpAt, '2026-03-01')
  assert.equal(store.getApp('terminal').followUpAt, '')
})

test('completeFollowUp 顺延一个周期并留下跟进记录', (t) => {
  const { store } = freshStore(t)
  const today = todayStr()
  const a = store.createApp({ company: 'A', position: 'P', appliedAt: '2026-01-01', status: '一面' })
  const b = store.completeFollowUp(a.id)
  const expected = addDays(today, 7)
  assert.equal(b.followUpAt, expected)
  assert.equal(b.followUpHistory.length, 1)
  assert.equal(b.followUpHistory[0].status, '一面')
  assert.equal(b.followUpHistory[0].nextAt, expected)
  assert.ok(b.followUpHistory[0].doneAt)
})

test('图片归档：save/delete 只允许操作数据目录 images/ 下的文件', (t) => {
  const { store, dir } = freshStore(t)
  const saved = store.savePastedImage(Buffer.from('hello-image').toString('base64'), 'PNG')
  assert.ok(saved.startsWith(path.join(dir, 'images')))
  assert.equal(fs.readFileSync(saved, 'utf8'), 'hello-image')

  const outside = path.join(dir, 'outside.png')
  fs.writeFileSync(outside, 'x')
  assert.equal(store.deleteImage(outside), false)
  assert.ok(fs.existsSync(outside), '不允许删除 images/ 之外的文件')

  assert.equal(store.deleteImage(saved), true)
  assert.equal(store.deleteImage(saved), false)
})

test('导出 JSON 内嵌截图，换目录导入后恢复图片并重映射路径', (t) => {
  const first = freshStore(t)
  const bytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4])
  const saved = first.store.savePastedImage(bytes.toString('base64'), 'png')
  const created = first.store.createApp({
    company: '带图公司',
    position: '岗位',
    appliedAt: '2026-01-01',
    jdImages: [saved],
  })
  const json = first.store.exportJson()
  const parsed = JSON.parse(json)
  assert.equal(parsed.version, 2)
  const key = path.basename(saved)
  assert.ok(parsed.images[key].startsWith('data:image/png;base64,'))

  // 模拟换机：全新数据目录导入
  const second = freshStore(t)
  const n = second.store.importJson(json, 'replace')
  assert.equal(n, 1)
  const imported = second.store.getApp(created.id)
  assert.equal(imported.jdImages.length, 1)
  assert.ok(imported.jdImages[0].startsWith(path.join(second.dir, 'images')))
  assert.notEqual(imported.jdImages[0], saved)
  assert.deepEqual(fs.readFileSync(imported.jdImages[0]), bytes)
})

test('导入兼容旧版顶层数组 / 无 images 字段', (t) => {
  const { store } = freshStore(t)
  const legacy = JSON.stringify([
    { id: 'old-1', company: '旧公司', position: '岗位', jdImages: ['C:/old/path/a.png'] },
  ])
  assert.equal(store.importJson(legacy, 'replace'), 1)
  const a = store.getApp('old-1')
  assert.equal(a.company, '旧公司')
  assert.deepEqual(a.jdImages, ['C:/old/path/a.png'])
})

test('删除图片有引用计数保护：共用图保留，独占图删除', (t) => {
  const { store } = freshStore(t)
  const bytes = Buffer.from('img').toString('base64')
  const p1 = store.savePastedImage(bytes, 'png')
  const p2 = store.savePastedImage(bytes, 'png')

  const a = store.createApp({ company: 'A', position: 'P', jdImages: [p1, p2] })
  const b = store.createApp({ company: 'B', position: 'P', jdImages: [p1] })

  // 编辑 A 移除 p2（独占）→ p2 应被删，p1 仍在
  store.updateApp(a.id, { jdImages: [p1] })
  assert.equal(fs.existsSync(p2), false)
  assert.equal(fs.existsSync(p1), true)

  // 删除 B 后 p1 仍被 A 引用 → 保留；再删 A → 删除
  store.removeApp(b.id)
  assert.equal(fs.existsSync(p1), true)
  store.removeApp(a.id)
  assert.equal(fs.existsSync(p1), false)
})
