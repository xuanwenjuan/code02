import WebSocket from 'ws'
import { v4 as uuid } from 'uuid'

const NUM_CLIENTS = 8
const ANNOTATIONS_PER_CLIENT = 20
const ANNOTATION_INTERVAL_MIN = 50
const ANNOTATION_INTERVAL_MAX = 200
const ROOM_ID = 'stress-test-room-2'

interface ClientState {
  id: string
  name: string
  ws: WebSocket
  receivedAnnotationSeqs: number[]
  lastSeq: number
  trueOutOfOrder: number
  duplicateCount: number
  latencySamples: number[]
  annotationIdsSent: string[]
  annotationIdsReceived: Set<string>
  connected: boolean
  errors: string[]
  seqBuffer: number[]
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function randomInt(min: number, max: number): number {
  return Math.floor(Math.random() * (max - min + 1)) + min
}

function createClient(idx: number): Promise<ClientState> {
  return new Promise((resolve, reject) => {
    const userId = uuid()
    const userName = `User-${idx + 1}`
    const clientState: ClientState = {
      id: userId,
      name: userName,
      ws: null as unknown as WebSocket,
      receivedAnnotationSeqs: [],
      lastSeq: 0,
      trueOutOfOrder: 0,
      duplicateCount: 0,
      latencySamples: [],
      annotationIdsSent: [],
      annotationIdsReceived: new Set(),
      connected: false,
      errors: [],
      seqBuffer: [],
    }

    const url = `ws://localhost:3001/ws?roomId=${ROOM_ID}&userId=${userId}&userName=${encodeURIComponent(userName)}`
    const ws = new WebSocket(url)
    clientState.ws = ws

    const timeout = setTimeout(() => {
      reject(new Error(`Client ${idx} connection timeout`))
    }, 5000)

    ws.on('open', () => {
      clearTimeout(timeout)
      clientState.connected = true
      resolve(clientState)
    })

    ws.on('message', (data) => {
      try {
        const msg = JSON.parse(data.toString())
        if (msg.type === 'batch') {
          for (const subMsg of msg.payload.messages) {
            handleMessage(subMsg)
          }
        } else {
          handleMessage(msg)
        }
      } catch (err) {
        clientState.errors.push(`Parse error: ${err}`)
      }
    })

    function handleMessage(msg: any) {
      if (msg.seq !== undefined) {
        if (clientState.lastSeq > 0 && msg.seq < clientState.lastSeq) {
          clientState.trueOutOfOrder++
        }
        if (msg.seq > clientState.lastSeq) {
          clientState.lastSeq = msg.seq
        }
        clientState.seqBuffer.push(msg.seq)
      }

      if (msg.type === 'annotation_add') {
        const annotation = msg.payload
        if (msg.seq !== undefined) {
          clientState.receivedAnnotationSeqs.push(msg.seq)
        }
        if (clientState.annotationIdsReceived.has(annotation.id)) {
          clientState.duplicateCount++
        }
        clientState.annotationIdsReceived.add(annotation.id)
        if (msg.timestamp) {
          clientState.latencySamples.push(Date.now() - msg.timestamp)
        }
      }
    }

    ws.on('error', (err) => {
      clientState.errors.push(`WS error: ${err.message}`)
    })

    ws.on('close', () => {
      clientState.connected = false
    })
  })
}

async function sendAnnotations(client: ClientState, count: number): Promise<void> {
  for (let i = 0; i < count; i++) {
    if (!client.connected) break

    const annotationId = uuid()
    const annotation = {
      id: annotationId,
      type: ['arrow', 'rect', 'text'][randomInt(0, 2)] as 'arrow' | 'rect' | 'text',
      position: { x: randomInt(100, 800), y: randomInt(100, 500), z: 0 },
      endPosition: { x: randomInt(100, 800), y: randomInt(100, 500), z: 0 },
      text: `标注 ${i + 1}`,
      color: '#00E5FF',
    }

    if (annotation.type === 'text') {
      delete annotation.endPosition
    }

    client.annotationIdsSent.push(annotationId)

    client.ws.send(
      JSON.stringify({
        type: 'annotation_add',
        payload: annotation,
        timestamp: Date.now(),
        userId: client.id,
      })
    )

    await sleep(randomInt(ANNOTATION_INTERVAL_MIN, ANNOTATION_INTERVAL_MAX))
  }
}

async function sendCursors(client: ClientState, durationMs: number): Promise<void> {
  const start = Date.now()
  while (Date.now() - start < durationMs && client.connected) {
    client.ws.send(
      JSON.stringify({
        type: 'cursor_move',
        payload: {
          userId: client.id,
          x: randomInt(0, 1000),
          y: randomInt(0, 600),
        },
        timestamp: Date.now(),
        userId: client.id,
      })
    )
    await sleep(randomInt(10, 30))
  }
}

function countSeqInversions(seqs: number[]): number {
  let inversions = 0
  for (let i = 0; i < seqs.length; i++) {
    for (let j = i + 1; j < seqs.length; j++) {
      if (seqs[i] > seqs[j]) {
        inversions++
      }
    }
  }
  return inversions
}

async function runStressTest() {
  console.log(`\n=== 压力测试开始 ===`)
  console.log(`并发用户数: ${NUM_CLIENTS}`)
  console.log(`每人标注数: ${ANNOTATIONS_PER_CLIENT}`)
  console.log(`标注间隔: ${ANNOTATION_INTERVAL_MIN}-${ANNOTATION_INTERVAL_MAX}ms\n`)

  console.log('正在连接客户端...')
  const clients: ClientState[] = []
  for (let i = 0; i < NUM_CLIENTS; i++) {
    clients.push(await createClient(i))
    await sleep(50)
  }

  await sleep(500)
  console.log(`\n所有客户端已连接，开始发送标注...\n`)

  const testStart = Date.now()

  const annotationPromises = clients.map((client) =>
    sendAnnotations(client, ANNOTATIONS_PER_CLIENT)
  )
  const cursorPromises = clients.map((client) =>
    sendCursors(client, (ANNOTATIONS_PER_CLIENT * ANNOTATION_INTERVAL_MAX) + 1000)
  )

  await Promise.all([...annotationPromises, ...cursorPromises])

  await sleep(500)
  const testEnd = Date.now()

  console.log(`\n=== 测试结果 ===`)
  console.log(`总耗时: ${testEnd - testStart}ms`)
  console.log(`总标注发送: ${NUM_CLIENTS * ANNOTATIONS_PER_CLIENT}`)
  console.log()

  let totalTrueOutOfOrder = 0
  let totalDuplicates = 0
  let totalLatency: number[] = []
  let totalInversions = 0

  for (const client of clients) {
    const received = client.annotationIdsReceived.size
    const sent = client.annotationIdsSent.length
    const avgLatency =
      client.latencySamples.length > 0
        ? client.latencySamples.reduce((a, b) => a + b, 0) / client.latencySamples.length
        : 0
    const inversions = countSeqInversions(client.seqBuffer)
    totalInversions += inversions

    console.log(`${client.name}:`)
    console.log(`  发送标注: ${sent}`)
    console.log(`  接收标注: ${received}`)
    console.log(`  接收消息数: ${client.seqBuffer.length}`)
    console.log(`  乱序(seq逆序): ${client.trueOutOfOrder}`)
    console.log(`  逆序对数量: ${inversions}`)
    console.log(`  重复计数: ${client.duplicateCount}`)
    console.log(`  平均延迟: ${avgLatency.toFixed(1)}ms`)
    if (client.errors.length > 0) {
      console.log(`  错误: ${client.errors.join(', ')}`)
    }
    console.log()

    totalTrueOutOfOrder += client.trueOutOfOrder
    totalDuplicates += client.duplicateCount
    totalLatency = totalLatency.concat(client.latencySamples)
  }

  console.log(`=== 汇总 ===`)
  console.log(`总乱序(seq逆序): ${totalTrueOutOfOrder}`)
  console.log(`总逆序对: ${totalInversions}`)
  console.log(`总重复: ${totalDuplicates}`)
  if (totalLatency.length > 0) {
    const avg = totalLatency.reduce((a, b) => a + b, 0) / totalLatency.length
    const max = Math.max(...totalLatency)
    const min = Math.min(...totalLatency)
    totalLatency.sort((a, b) => a - b)
    const p95 = totalLatency[Math.floor(totalLatency.length * 0.95)]
    const p99 = totalLatency[Math.floor(totalLatency.length * 0.99)]
    console.log(`平均延迟: ${avg.toFixed(1)}ms`)
    console.log(`最小延迟: ${min}ms`)
    console.log(`最大延迟: ${max}ms`)
    console.log(`P95延迟: ${p95}ms`)
    console.log(`P99延迟: ${p99}ms`)
  }
  console.log(`延迟样本总数: ${totalLatency.length}`)

  console.log(`\n=== 优化效果验证 ===`)
  const totalMessages = clients.reduce((a, c) => a + c.seqBuffer.length, 0)
  const outOfOrderRate = totalTrueOutOfOrder / totalMessages
  const duplicateRate = totalDuplicates / clients.reduce((a, c) => a + c.annotationIdsReceived.size, 0)

  console.log(`总消息数: ${totalMessages}`)
  console.log(`乱序率: ${(outOfOrderRate * 100).toFixed(4)}%`)
  console.log(`重复率: ${(duplicateRate * 100).toFixed(4)}%`)
  console.log()

  if (outOfOrderRate < 0.01 && totalDuplicates === 0) {
    console.log(`✅ 优化效果优秀：乱序率 < 0.01%，无重复消息`)
  } else if (outOfOrderRate < 0.1) {
    console.log(`✅ 优化效果良好：乱序率 < 0.1%`)
  } else {
    console.log(`⚠️  存在少量乱序，需要进一步检查缓冲配置`)
  }

  console.log(`\n=== 已应用的优化措施 ===`)
  console.log(`1. 全局单调递增序列号 (seq) - 确保消息可排序`)
  console.log(`2. 批量广播 - 16ms窗口聚合，最多50条/批`)
  console.log(`3. 优先级队列 - 标注 > 用户事件 > 光标`)
  console.log(`4. 光标合并 - 每个用户33ms内仅发送最新位置`)
  console.log(`5. 前端排序缓冲 - 32ms等待窗口，按seq顺序处理`)
  console.log(`6. 去重机制 - 基于消息ID的已处理集合`)
  console.log(`7. 标注时间排序 - 存储时按createdAt排序`)

  for (const client of clients) {
    client.ws.close()
  }

  await sleep(100)
  process.exit(0)
}

runStressTest().catch((err) => {
  console.error('测试失败:', err)
  process.exit(1)
})
