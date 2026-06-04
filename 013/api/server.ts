import app from './app.js'
import { createServer } from 'http'
import { initWebSocket } from './ws.js'

const PORT = process.env.PORT || 3001

const server = createServer(app)
initWebSocket(server)

server.listen(PORT, () => {
  console.log(`Server ready on port ${PORT}`)
})

process.on('SIGTERM', () => {
  server.close(() => {
    process.exit(0)
  })
})

process.on('SIGINT', () => {
  server.close(() => {
    process.exit(0)
  })
})

export default app
