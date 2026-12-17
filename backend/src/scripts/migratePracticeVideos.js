// Default is read-only. Run once at a time with --apply during deployment maintenance.
require('dotenv').config();
const db=require('../db');
const apply=process.argv.includes('--apply');
Promise.resolve().then(async () => {
  if (apply) await require('../utils/minio').initMinio();
  return require('../features/teaching-management/services/practiceMigration.service').migrate({apply});
})
  .then(result => { console.log(JSON.stringify(result)); if (result.blocked || result.cleanupPending) process.exitCode=1; })
  .catch(() => { console.error('Practice video migration failed; check database/storage connectivity.'); process.exitCode=1; })
  .finally(() => db.end());
