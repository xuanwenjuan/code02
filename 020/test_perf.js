const http = require('http');
let maxQueue = 0;
let maxPending = 0;

async function poll() {
  for (let i = 0; i < 10; i++) {
    const res = await new Promise(resolve => {
      http.get('http://localhost:3001/api/stats/performance', (res) => {
        let data = '';
        res.on('data', c => data += c);
        res.on('end', () => resolve(JSON.parse(data)));
      });
    });
    maxQueue = Math.max(maxQueue, res.requestQueue.size);
    maxPending = Math.max(maxPending, res.workerPool.pendingTasks);
    console.log(
      '[' + new Date().toLocaleTimeString() + '] ' +
      '队列: ' + res.requestQueue.size +
      ' | 处理中: ' + res.workerPool.pendingTasks +
      ' | 空闲Worker: ' + res.workerPool.availableWorkers + '/' + res.workerPool.totalWorkers +
      ' | 缓存: ' + res.database.cacheSize +
      ' | 待写入: ' + res.database.pendingWrites
    );
    await new Promise(r => setTimeout(r, 300));
  }
  console.log('\n=== 峰值统计 ===');
  console.log('最大队列深度:', maxQueue);
  console.log('最大并发任务:', maxPending);
}
poll();
