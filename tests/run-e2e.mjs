/**
 * 端到端测试入口：
 *   npm run test:e2e
 *
 * 每个套件都重新生成 fixture、在独立的临时数据目录 + 随机端口启动真实 Electron，
 * 通过 CDP 驱动应用完成断言，最后杀掉进程。绝不碰 %APPDATA% 下的真实数据。
 */
import { spawn, spawnSync, execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import fs from 'node:fs'

const require = createRequire(import.meta.url)
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const electronPath = require('electron')
const tmpDir = path.join(root, 'tests', '.tmp')
const dataDir = path.join(tmpDir, 'e2e-data')
const outDir = tmpDir

const allSuites = [
  { name: '跟进提醒', script: 'tests/e2e/followup.mjs' },
  { name: '三栏拖拽', script: 'tests/e2e/resize.mjs' },
  { name: '统计看板', script: 'tests/e2e/stats.mjs' },
  { name: '图片与交互修复', script: 'tests/e2e/features.mjs' },
  { name: '暗色模式', script: 'tests/e2e/theme.mjs' },
]
// 可选：node tests/run-e2e.mjs followup  只跑名字里包含关键字的套件
const filter = process.argv[2]
const suites = filter
  ? allSuites.filter((s) => s.script.includes(filter) || s.name.includes(filter))
  : allSuites

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function waitForCdp(port, timeoutMs = 30000) {
  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()
      if (list.some((t) => t.type === 'page' && t.webSocketDebuggerUrl)) return true
    } catch {}
    await sleep(400)
  }
  return false
}

function killElectron(child) {
  if (child.exitCode !== null) return
  try {
    if (process.platform === 'win32') {
      execFileSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' })
    } else {
      child.kill('SIGTERM')
    }
  } catch {
    /* 进程可能已退出 */
  }
}

function runNode(args, env) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, args, {
      cwd: root,
      env: { ...process.env, ...env },
      stdio: 'inherit',
    })
    child.on('exit', (code) => resolve(code ?? 1))
    child.on('error', () => resolve(1))
  })
}

fs.mkdirSync(tmpDir, { recursive: true })
let failed = 0

for (let i = 0; i < suites.length; i++) {
  const suite = suites[i]
  const port = 9311 + i
  console.log(`\n${'='.repeat(60)}\n▶ ${suite.name}（${suite.script}）\n${'='.repeat(60)}`)

  // 重建 fixture
  const fixtureCode = await runNode([path.join(root, 'tests/e2e/make-fixture.mjs')], {
    E2E_DATA_DIR: dataDir,
  })
  if (fixtureCode !== 0) {
    console.log(`✗ fixture 生成失败（退出码 ${fixtureCode}）`)
    failed++
    continue
  }

  const child = spawn(electronPath, ['.', `--remote-debugging-port=${port}`], {
    cwd: root,
    env: {
      ...process.env,
      JOB_TRACKER_DATA_DIR: dataDir,
      E2E_DATA_DIR: dataDir,
      E2E_OUT_DIR: outDir,
    },
    stdio: 'ignore',
  })

  let code = 1
  try {
    const ready = await waitForCdp(port)
    if (!ready) {
      console.log('✗ Electron 启动后 30 秒内没有出现 CDP 页面')
    } else {
      code = await runNode([path.join(root, suite.script), String(port)], {
        E2E_DATA_DIR: dataDir,
        E2E_OUT_DIR: outDir,
      })
    }
  } finally {
    killElectron(child)
    await sleep(500)
  }

  if (code === 0) {
    console.log(`✓ ${suite.name} 通过`)
  } else {
    console.log(`✗ ${suite.name} 失败（退出码 ${code}）`)
    failed++
  }
}

console.log(`\n${'='.repeat(60)}`)
console.log(failed === 0 ? '全部端到端套件通过 🎉' : `${failed} 个套件失败`)
process.exit(failed === 0 ? 0 : 1)
