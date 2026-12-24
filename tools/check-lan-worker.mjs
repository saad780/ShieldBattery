// Load the actual production bundle. A broken CommonJS import can prevent the map reader
// from even starting, while the same worker passes all checks in development.
import assert from 'node:assert/strict'
import { Worker } from 'node:worker_threads'

const worker = new Worker(new URL('../app/dist/lan-map.js', import.meta.url), {
  workerData: Buffer.alloc(512),
})
try {
  const result = await new Promise((resolve, reject) => {
    worker.once('message', resolve)
    worker.once('error', reject)
    worker.once('exit', code =>
      reject(new Error('Map reader exited before replying (' + code + ')')),
    )
    AbortSignal.timeout(10000).addEventListener('abort', () =>
      reject(new Error('Map reader timed out')),
    )
  })
  assert.equal(result, null, 'Expected the map reader to reject an invalid archive')
} finally {
  await worker.terminate()
}
