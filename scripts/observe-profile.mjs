// This instrumentation is injected only into the local test worker.
export function observe() {
  let instance
  const collect = (i) => {
    if (i?.exports?.__wasmshake_num_funcs) instance = i
  }
  WebAssembly.Instance = new Proxy(WebAssembly.Instance, {
    construct(target, args) {
      const i = Reflect.construct(target, args)
      collect(i)
      return i
    },
  })
  for (const name of ['instantiate', 'instantiateStreaming']) {
    const original = WebAssembly[name]
    WebAssembly[name] = async (...args) => {
      const r = await original(...args)
      collect(r.instance ?? r)
      return r
    }
  }

  const send = self.postMessage.bind(self)
  self.postMessage = async (message) => {
    if (!(message.ok || message.data?.type === 'flush')) return send(message)
    // Include wasm-bindgen destructors scheduled just after PDF compilation.
    await new Promise((resolve) => setTimeout(resolve, 50))
    const e = instance?.exports
    if (!e) return send(message)
    const count = await e.__wasmshake_num_funcs(),
      hits = []
    for (let i = 0; i < Math.ceil(count / 64); i++) {
      const mask = await e.__wasmshake_get_mask(i)
      if (mask)
        for (let b = 0; b < 64; b++)
          if ((mask >> BigInt(b)) & 1n) hits.push(64 * i + b)
    }
    send({ ...message, trace: { count, hits } })
  }
}
