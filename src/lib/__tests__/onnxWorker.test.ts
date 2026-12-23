import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const report = vi.hoisted(() => vi.fn())
vi.mock('../errorReporting', () => ({ reportError: report }))

beforeEach(() => {
  vi.resetModules()
  vi.stubEnv('ONNX_PROFILE', 'assets/ort-profile-12345678.wasm')
})
afterEach(() => {
  vi.useRealTimers()
  vi.clearAllMocks()
  vi.unstubAllEnvs()
})

const pixels = new Float32Array([1, 2, 3])
function mockWorkers(...responses: unknown[]) {
  const startups: string[] = []
  const jobs: unknown[] = []
  const stopped = vi.fn()
  const create = vi.fn(() => {
    const worker = {
      onmessage: null as ((msg: { data: unknown }) => void) | null,
      postMessage(input: unknown) {
        if (typeof input === 'string') startups.push(input)
        else jobs.push(input)
        const data = responses.shift()
        if (data !== undefined)
          queueMicrotask(() => worker.onmessage?.({ data }))
      },
      terminate: stopped,
    }
    return worker as unknown as Worker
  })
  return { create, startups, jobs, stopped }
}

it('replays only the failed page, uses the new worker for subsequent pages and stops trying the profile', async () => {
  const { createOnnxWorker } = await import('../onnxWorker')
  const { create, startups, stopped, jobs } = mockWorkers(
    'ready',
    [1],
    'error',
    'ready',
    [2],
    [3],
    'ready',
  )
  const first = await createOnnxWorker(create)
  expect(await first.run(() => pixels)).toEqual([1])
  const input = vi.fn(() => pixels.slice())
  expect(await first.run(input)).toEqual([2])
  expect(input).toHaveBeenCalledTimes(2)
  expect(stopped).toHaveBeenCalledTimes(1)
  expect(await first.run(() => pixels)).toEqual([3])
  expect(jobs).toHaveLength(4)
  first.terminate()
  const next = await createOnnxWorker(create)
  next.terminate()
  expect(startups[0]).toContain('/ort-profile-')
  expect(startups[1]).toContain('ort-wasm-simd-threaded')
  expect(startups[2]).toBe(startups[1])
  expect(report).toHaveBeenCalledExactlyOnceWith(
    expect.any(Error),
    'onnx.profile.run',
  )
})

it('terminates a stalled candidate and retries initialization with the stock runtime', async () => {
  vi.useFakeTimers()
  const { createOnnxWorker } = await import('../onnxWorker')
  const { create, stopped } = mockWorkers(undefined, 'ready')
  const starting = createOnnxWorker(create)
  await vi.advanceTimersByTimeAsync(30000)
  const worker = await starting
  expect(report).toHaveBeenCalledExactlyOnceWith(
    expect.any(Error),
    'onnx.profile.load',
  )
  expect(create).toHaveBeenCalledTimes(2)
  expect(stopped).toHaveBeenCalledOnce()
  worker.terminate()
  expect(vi.getTimerCount()).toBe(0)
})

it('limits retries when both runtimes fail', async () => {
  const { createOnnxWorker } = await import('../onnxWorker')
  const { create, stopped } = mockWorkers('error', 'error')
  await expect(createOnnxWorker(create)).rejects.toMatchObject({
    starting: true,
  })
  expect(create).toHaveBeenCalledTimes(2)
  expect(stopped).toHaveBeenCalledTimes(2)
  expect(report).toHaveBeenLastCalledWith(expect.any(Error), 'onnx.full')
})

it('does not replay or report a cancelled job', async () => {
  const { createOnnxWorker } = await import('../onnxWorker')
  const controller = new AbortController()
  const { create, stopped } = mockWorkers('ready')
  const worker = await createOnnxWorker(create, controller.signal)
  const result = worker.run(() => pixels)
  controller.abort()
  await expect(result).rejects.toMatchObject({ name: 'AbortError' })
  expect(stopped).toHaveBeenCalledOnce()
  expect(create).toHaveBeenCalledOnce()
  expect(report).not.toHaveBeenCalled()
})

it('uses stock directly when the profile is disabled', async () => {
  vi.stubEnv('ONNX_PROFILE', undefined)
  const { createOnnxWorker } = await import('../onnxWorker')
  const { create, startups } = mockWorkers('ready', 'error')
  const worker = await createOnnxWorker(create)
  await expect(worker.run(() => pixels)).rejects.toMatchObject({
    starting: false,
  })
  expect(startups).toHaveLength(1)
  expect(startups[0]).toContain('ort-wasm-simd-threaded')
})
