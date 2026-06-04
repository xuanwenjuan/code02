/**
 * WebRTC P2P 测试资源文件
 * 这是一个用于测试P2P缓存共享的示例JavaScript文件
 */

function greet(name) {
  return `Hello, ${name}! 欢迎使用WebRTC P2P分布式缓存共享平台。`;
}

function calculateStats(numbers) {
  if (!numbers || numbers.length === 0) {
    return { sum: 0, avg: 0, max: 0, min: 0 };
  }
  
  const sum = numbers.reduce((a, b) => a + b, 0);
  const avg = sum / numbers.length;
  const max = Math.max(...numbers);
  const min = Math.min(...numbers);
  
  return { sum, avg, max, min };
}

const systemInfo = {
  name: 'WebRTC P2P Cache System',
  version: '1.0.0',
  features: [
    'P2P资源共享',
    '分布式缓存',
    'IndexedDB持久化',
    '块级数据传输'
  ]
};

console.log(greet('World'));
console.log('系统信息:', systemInfo);
console.log('统计测试:', calculateStats([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]));

// 添加一些额外的数据使文件更大
const largeData = Array.from({ length: 1000 }, (_, i) => ({
  id: i,
  name: `Item ${i}`,
  value: Math.random() * 1000,
  timestamp: Date.now() + i
}));

console.log('生成的测试数据量:', largeData.length, '条');

export { greet, calculateStats, systemInfo, largeData };
