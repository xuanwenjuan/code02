const { initializeDatabase } = require('./db');

initializeDatabase().then(() => {
  console.log('DB init script completed');
  process.exit(0);
}).catch(err => {
  console.error('DB init failed:', err);
  process.exit(1);
});
