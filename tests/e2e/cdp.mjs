/**
 * 极简 CDP 客户端 + 断言工具（零依赖，Node 24 自带 fetch / WebSocket）。
 */
export async function connectCdp(port) {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
  let page = null
  for (let i = 0; i < 80; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()
      page = list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl)
      if (page) break
    } catch {}
    await sleep(500)
  }
  if (!page) throw new Error(`端口 ${port} 上找不到 CDP 页面目标`)

  const ws = new WebSocket(page.webSocketDebuggerUrl)
  await new Promise((res, rej) => {
    ws.addEventListener('open', res, { once: true })
    ws.addEventListener('error', rej, { once: true })
  })

  let seq = 0
  const pending = new Map()
  ws.addEventListener('message', (ev) => {
    const m = JSON.parse(ev.data)
    const slot = pending.get(m.id)
    if (!slot) return
    pending.delete(m.id)
    m.error ? slot.reject(new Error(JSON.stringify(m.error))) : slot.resolve(m.result)
  })

  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = ++seq
      pending.set(id, { resolve, reject })
      ws.send(JSON.stringify({ id, method, params }))
    })

  const evaluate = async (expression) => {
    const r = await send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    })
    if (r.exceptionDetails) throw new Error('页面内报错: ' + JSON.stringify(r.exceptionDetails))
    return r.result.value
  }

  const waitFor = async (expression, timeoutMs = 15000) => {
    const start = Date.now()
    while (Date.now() - start < timeoutMs) {
      if (await evaluate(expression)) return true
      await sleep(200)
    }
    return false
  }

  return { send, evaluate, waitFor, sleep, close: () => ws.close() }
}

export function createChecker() {
  let failures = 0
  const check = (label, actual, expected) => {
    const ok = JSON.stringify(actual) === JSON.stringify(expected)
    if (!ok) failures++
    console.log(
      `  ${ok ? 'PASS' : 'FAIL'}  ${label}: ${JSON.stringify(actual)}${ok ? '' : ` / 期望 ${JSON.stringify(expected)}`}`,
    )
  }
  return {
    check,
    failures: () => failures,
    finish() {
      console.log(`\n===== ${failures === 0 ? '全部通过' : failures + ' 项失败'} =====`)
      return failures === 0 ? 0 : 1
    },
  }
}
