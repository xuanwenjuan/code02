/**
 * WebRTC P2P 测试资源文件 2
 * 用于测试P2P缓存共享的第二个示例JavaScript文件
 */

function fibonacci(n) {
  if (n <= 1) return n;
  return fibonacci(n - 1) + fibonacci(n - 2);
}

function quickSort(arr) {
  if (arr.length <= 1) return arr;
  
  const pivot = arr[Math.floor(arr.length / 2)];
  const left = arr.filter(x => x < pivot);
  const middle = arr.filter(x => x === pivot);
  const right = arr.filter(x => x > pivot);
  
  return [...quickSort(left), ...middle, ...quickSort(right)];
}

function debounce(func, wait) {
  let timeout;
  return function executedFunction(...args) {
    const later = () => {
      clearTimeout(timeout);
      func(...args);
    };
    clearTimeout(timeout);
    timeout = setTimeout(later, wait);
  };
}

const testResults = {
  fibonacci10: fibonacci(10),
  fibonacci20: fibonacci(20),
  sortedArray: quickSort([64, 34, 25, 12, 22, 11, 90, 1, 5, 78, 33, 19])
};

console.log('斐波那契测试结果:', testResults.fibonacci10, testResults.fibonacci20);
console.log('快速排序结果:', testResults.sortedArray);

const extraData = Array.from({ length: 500 }, (_, i) => ({
  index: i,
  fib: fibonacci(i % 20),
  sorted: quickSort(Array.from({ length: 10 }, () => Math.floor(Math.random() * 100)))
}));

console.log('额外数据量:', extraData.length, '条');

export { fibonacci, quickSort, debounce, testResults, extraData };
