// Can run separately with PRACTICE_AI_WORKER_ENABLED=false on the web server.
require('dotenv').config();
const worker=require('../features/teaching-management/services/practiceAi.service');
if (process.argv.includes('--once')) {
  worker.runOnce().catch(() => { console.error('Practice AI worker failed'); process.exitCode=1; }).finally(() => require('../db').end());
} else {
  worker.start();
  // Keep this standalone process alive while the worker's idle timer is unref'ed.
  setInterval(() => {},60000);
}
