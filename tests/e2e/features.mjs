/**
 * 新修复/新增的交互与 IPC 端到端验证：
 *  - 打开空链接返回可读错误
 *  - 粘贴图片落盘/删除（且只能删 images/ 下的文件）
 *  - 缺图时删除缩略图不会删错（按路径而不是 thumbs 下标）
 *  - 编辑移除截图后清理独占文件
 *  - 手动关闭跟进提醒的详情提示
 */
import { connectCdp, createChecker } from './cdp.mjs'

const PORT = Number(process.argv[2] || 9224)
const { send, evaluate, waitFor, sleep, close } = await connectCdp(PORT)
const { check, failures, finish } = createChecker()

await waitFor(`!!document.querySelector('.list-row')`)

console.log('【1】openPath 空链接返回错误信息')
check('空链接提示', await evaluate(`window.api.openPath('')`), '链接为空')

console.log('\n【2】savePastedImage / readImageDataUrl / deleteImage')
const imgInfo = await evaluate(`(async () => {
  const p = await window.api.savePastedImage(btoa('hello-image'), 'png')
  const readable = !!(await window.api.readImageDataUrl(p))
  const d1 = await window.api.deleteImage(p)
  const d2 = await window.api.deleteImage(p)
  const gone = (await window.api.readImageDataUrl(p)) === null
  const outside = await window.api.deleteImage('C:/definitely-not-managed/none.png')
  return { readable, d1, d2, gone, outside }
})()`)
console.log(' ', JSON.stringify(imgInfo))
check('落盘后可读取', imgInfo.readable, true)
check('第一次删除成功', imgInfo.d1, true)
check('第二次删除返回 false', imgInfo.d2, false)
check('删除后读不到', imgInfo.gone, true)
check('拒绝删除 images/ 之外的文件', imgInfo.outside, false)

console.log('\n【3】缩略图缺图时按路径删除（不再按下标删错）')
const setup = await evaluate(`(async () => {
  const img = await window.api.savePastedImage(btoa('hello-image'), 'png')
  const missing = 'C:/definitely-missing/nope.png'
  const app = await window.api.create({
    company: '错位测试公司', position: '删图测试', status: '已投递', appliedAt: '2026-12-01',
    jdImages: [missing, img],
  })
  return { id: app.id, img, missing }
})()`)
console.log(' ', JSON.stringify(setup))

await send('Page.reload')
await waitFor(`!!document.querySelector('.list-row')`)
await sleep(400)
await evaluate(
  `[...document.querySelectorAll('.list-row')].find(r => r.textContent.includes('错位测试公司')).click(); true`,
)
await waitFor(`!!document.querySelector('.detail')`)
await evaluate(
  `[...document.querySelectorAll('.d-actions button')].find(b => b.textContent.trim() === '编辑').click(); true`,
)
await waitFor(`!!document.querySelector('.modal')`)
await waitFor(`document.querySelectorAll('.img-thumb').length === 1`)
check('只显示能读到的 1 张缩略图', await evaluate(`document.querySelectorAll('.img-thumb').length`), 1)
await evaluate(`document.querySelector('.img-thumb button').click(); true`)
await sleep(200)
check('点击 ✕ 后缩略图清空', await evaluate(`document.querySelectorAll('.img-thumb').length`), 0)
await evaluate(`document.querySelector('.modal-foot .btn.primary').click(); true`)
await waitFor(`!document.querySelector('.modal')`, 5000)
await sleep(400)
const afterSave = await evaluate(`window.api.get(${JSON.stringify(setup.id)})`)
check('保存后 jdImages 只留下缺图路径', afterSave.jdImages, [setup.missing])
check('被移除的图片文件已被清理', await evaluate(`window.api.readImageDataUrl(${JSON.stringify(setup.img)})`), null)

console.log('\n【4】关闭跟进提醒的记录详情显示提示条')
await evaluate(
  `[...document.querySelectorAll('.list-row')].find(r => r.textContent.includes('关闭提醒公司G')).click(); true`,
)
await sleep(400)
const muted = await evaluate(`(() => {
  const b = document.querySelector('.followup-bar.muted')
  return b ? b.textContent.replace(/\\s+/g,' ').trim() : null
})()`)
console.log(' ', muted)
check('详情显示已关闭跟进提醒', (muted ?? '').includes('已关闭跟进提醒'), true)

close()
process.exit(finish())
