import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'

const directory = new URL('../models/', import.meta.url)
const digest = bytes => createHash('sha256').update(bytes).digest('hex')
await mkdir(directory, { recursive: true })
for (const [kind, name, hash] of [
  ['hand', 'hand_landmarker', 'fbc2a30080c3c557093b5ddfc334698132eb341044ccee322ccf8bcf3607cde1'],
  ['pose', 'pose_landmarker_lite', '59929e1d1ee95287735ddd833b19cf4ac46d29bc7afddbbf6753c459690d574a'],
]) {
  const file = new URL(name + '.task', directory)
  const local = await readFile(file).catch(() => null)
  if (local && digest(local) === hash) {
    console.log('Verified', name)
    continue
  }
  const url = `https://storage.googleapis.com/mediapipe-models/${kind}_landmarker/${name}/float16/1/${name}.task`
  const response = await fetch(url)
  if (!response.ok) throw new Error(`${name}: HTTP ${response.status}`)
  const bytes = Buffer.from(await response.arrayBuffer())
  if (digest(bytes) !== hash) throw new Error(`Unexpected model contents: ${name}`)
  await writeFile(file, bytes)
  console.log('Installed', name)
}
