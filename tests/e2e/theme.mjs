/**
 * 暗色模式验证：用 CDP 模拟 prefers-color-scheme，检查主题变量与关键面板背景跟随切换。
 */
import fs from 'node:fs'
import path from 'node:path'
import { connectCdp, createChecker } from './cdp.mjs'

const PORT = Number(process.argv[2] || 9224)
const { send, evaluate, waitFor, sleep, close } = await connectCdp(PORT)
const { check, failures, finish } = createChecker()

await waitFor(`!!document.querySelector('.list-row')`)

// 点开一条记录，让详情栏、列表、看板元素都存在
await evaluate(`document.querySelector('.list-row').click(); true`)
await sleep(300)

async function emulated(value) {
  await send('Emulation.setEmulatedMedia', {
    media: '',
    features: [{ name: 'prefers-color-scheme', value }],
  })
  await sleep(200)
  return evaluate(`(() => {
    const root = getComputedStyle(document.documentElement)
    const bg = document.body
    const css = (el) => getComputedStyle(el).backgroundColor
    return {
      bgVar: root.getPropertyValue('--bg').trim(),
      panelVar: root.getPropertyValue('--panel').trim(),
      bodyBg: css(bg),
      toolbarBg: css(document.querySelector('.toolbar')),
      panelBg: css(document.querySelector('.list-row').closest('.list')),
      detailBg: css(document.querySelector('.detail')),
      inputBg: css(document.querySelector('.search')),
    }
  })()`)
}

console.log('【1】模拟系统暗色')
const dark = await emulated('dark')
console.log(' ', JSON.stringify(dark))
check('--bg 变为 #0f1115', dark.bgVar, '#0f1115')
check('--panel 变为 #161a21', dark.panelVar, '#161a21')
check('body 背景跟随暗色', dark.bodyBg, 'rgb(15, 17, 21)')
check('工具栏背景跟随暗色', dark.toolbarBg, 'rgb(22, 26, 33)')
check('列表容器背景跟随暗色', dark.panelBg, 'rgb(22, 26, 33)')
check('详情栏背景跟随暗色', dark.detailBg, 'rgb(22, 26, 33)')
check('输入框背景跟随暗色', dark.inputBg, 'rgb(27, 32, 41)')

// 暗色截图（可用作文档素材）
const shot = await send('Page.captureScreenshot', { format: 'png' })
const outDir = path.resolve(process.env.E2E_OUT_DIR || 'tests/.tmp')
fs.mkdirSync(outDir, { recursive: true })
fs.writeFileSync(path.join(outDir, 'theme-dark.png'), Buffer.from(shot.data, 'base64'))

console.log('\n【2】模拟系统亮色')
const light = await emulated('light')
console.log(' ', JSON.stringify(light))
check('--bg 恢复 #f5f6f8', light.bgVar, '#f5f6f8')
check('--panel 恢复 #ffffff', light.panelVar, '#ffffff')
check('body 背景恢复亮色', light.bodyBg, 'rgb(245, 246, 248)')
check('工具栏背景恢复亮色', light.toolbarBg, 'rgb(255, 255, 255)')

close()
process.exit(finish())
