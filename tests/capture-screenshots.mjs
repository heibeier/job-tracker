/**
 * 用隔离的演示数据启动真实 Electron，截取 README 用的界面截图到 docs/screenshots/。
 * 用法：npm run screenshots
 */
import { spawn, execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import fs from 'node:fs'
import { connectCdp } from './e2e/cdp.mjs'

const require = createRequire(import.meta.url)
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const electronPath = require('electron')
const tmpDir = path.join(root, 'tests', '.tmp')
const dataDir = path.join(tmpDir, 'docs-data')
const outDir = path.join(root, 'docs', 'screenshots')
fs.mkdirSync(outDir, { recursive: true })

// 生成 fixture
execFileSync(process.execPath, [path.join(root, 'tests/e2e/make-fixture.mjs')], {
  cwd: root,
  env: { ...process.env, E2E_DATA_DIR: dataDir },
  stdio: 'ignore',
})

const port = 9340
const child = spawn(electronPath, ['.', `--remote-debugging-port=${port}`], {
  cwd: root,
  env: { ...process.env, JOB_TRACKER_DATA_DIR: dataDir },
  stdio: 'ignore',
})

const { send, evaluate, waitFor, sleep, close } = await connectCdp(port)

async function shot(name) {
  await sleep(350)
  const r = await send('Page.captureScreenshot', { format: 'png' })
  const file = path.join(outDir, name)
  fs.writeFileSync(file, Buffer.from(r.data, 'base64'))
  console.log('已保存', path.relative(root, file))
}

try {
  await waitFor(`!!document.querySelector('.list-row')`)
  // 固定用亮色截主图（不跟随当前机器的系统主题）
  await send('Emulation.setEmulatedMedia', {
    media: '',
    features: [{ name: 'prefers-color-scheme', value: 'light' }],
  })
  await sleep(500)

  // 1) 列表 + 详情（到期记录）
  await evaluate(
    `[...document.querySelectorAll('.list-row')].find(r => r.textContent.includes('逾期科技A')).click(); true`,
  )
  await waitFor(`!!document.querySelector('.detail')`)
  await shot('list.png')

  // 关闭详情栏，后面的视图用完整宽度
  await evaluate(`document.querySelector('.d-head .icon-btn').click(); true`)
  await waitFor(`!document.querySelector('.detail')`)

  // 2) 看板
  await evaluate(`[...document.querySelectorAll('.seg button')].find(b => b.textContent.trim() === '看板').click(); true`)
  await waitFor(`!!document.querySelector('.kanban')`)
  await shot('kanban.png')

  // 3) 统计
  await evaluate(`[...document.querySelectorAll('.seg button')].find(b => b.textContent.trim() === '统计').click(); true`)
  await waitFor(`!!document.querySelector('.stats')`)
  await shot('stats.png')

  // 4) 暗色模式（统计页）
  await send('Emulation.setEmulatedMedia', {
    media: '',
    features: [{ name: 'prefers-color-scheme', value: 'dark' }],
  })
  await shot('dark.png')
  await send('Emulation.setEmulatedMedia', {
    media: '',
    features: [{ name: 'prefers-color-scheme', value: 'light' }],
  })

  // 5) 新建表单
  await evaluate(`[...document.querySelectorAll('.seg button')].find(b => b.textContent.trim() === '列表').click(); true`)
  await sleep(200)
  await evaluate(`[...document.querySelectorAll('button')].find(b => b.textContent.includes('新建记录')).click(); true`)
  await waitFor(`!!document.querySelector('.modal')`)
  await shot('form.png')
  await evaluate(`document.querySelector('.modal-foot .btn').click(); true`)
  await sleep(300)

  // 6) 设置
  await evaluate(`[...document.querySelectorAll('button')].find(b => b.textContent.trim() === '设置').click(); true`)
  await waitFor(`!!document.querySelector('.modal')`)
  await shot('settings.png')
} finally {
  close()
  try {
    if (process.platform === 'win32') {
      execFileSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' })
    } else {
      child.kill('SIGTERM')
    }
  } catch {}
}
