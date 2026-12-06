#!/usr/bin/env node
// dev 启动器：从 3210 开始探测空闲端口，端口占用时自动顺延，再交给 next dev。
// Next 自带的重试仅在未显式指定 --port 时生效，因此这里先探测再传 -p。
import net from 'node:net'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const START_PORT = 3210
const MAX_ATTEMPTS = 10

function isPortAvailable(port) {
  return new Promise((resolve) => {
    const server = net.createServer()
    server.unref()
    server.once('error', () => resolve(false))
    server.listen(port, '0.0.0.0', () => {
      server.close(() => resolve(true))
    })
  })
}

let port = START_PORT
while (port < START_PORT + MAX_ATTEMPTS && !(await isPortAvailable(port))) {
  port += 1
}

if (port >= START_PORT + MAX_ATTEMPTS) {
  console.error(
    `端口 ${START_PORT}~${START_PORT + MAX_ATTEMPTS - 1} 均被占用，请先释放端口后重试。`,
  )
  process.exit(1)
}

if (port !== START_PORT) {
  console.log(`端口 ${START_PORT} 被占用，自动改用端口 ${port}。`)
}

const nextBin = fileURLToPath(
  new URL('../node_modules/next/dist/bin/next', import.meta.url),
)
const child = spawn(
  process.execPath,
  [nextBin, 'dev', '-H', '0.0.0.0', '-p', String(port)],
  { stdio: 'inherit' },
)

child.on('exit', (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal)
  } else {
    process.exit(code ?? 0)
  }
})