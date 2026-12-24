// Keep archive decompression and CHK parsing off the launcher event loop.
import Chk from 'bw-chk'
import { parentPort, workerData } from 'node:worker_threads'
import createScmExtractor from 'scm-extractor'

async function inspect(bytes: Uint8Array) {
  const stream = createScmExtractor()
  stream.end(Buffer.from(bytes))
  const chunks: Buffer[] = []
  let size = 0
  for await (const part of stream) {
    size += part.length
    if (size > 16 * 1024 * 1024) throw new Error('Scenario too large')
    chunks.push(part)
  }
  const map = new Chk(Buffer.concat(chunks))
  const [width, height] = map.size
  const slots = map.maxPlayers(false)
  if (
    map.isEudMap() ||
    !Number.isInteger(slots) ||
    slots < 2 ||
    slots > 8 ||
    ![width, height].every(n => Number.isInteger(n) && n >= 32 && n <= 256) ||
    !Number.isInteger(map.tileset) ||
    map.tileset < 0 ||
    map.tileset > 7
  ) {
    throw new Error('Invalid melee map')
  }
  const title = map.title
    .replace(/[\p{Cc}\p{Cf}]/gu, '')
    .trim()
    .slice(0, 60)
  return { width, height, slots, tileset: map.tileset, name: title || 'Melee' }
}
inspect(workerData).then(
  result => parentPort!.postMessage(result),
  () => parentPort!.postMessage(null),
)
