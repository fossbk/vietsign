import { defineConfig } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const fixturePath = process.env.E2E_WEB_FIXTURE;
if (!fixturePath) throw new Error('Run via node scripts/e2e/run.cjs; no fallback to the application database.');
const fixture = JSON.parse(fs.readFileSync(fixturePath, 'utf8'));
if (fixture.owner !== 'vietsign-web-e2e' || fixture.ports.web !== 33263 || fixture.ports.api !== 33262) {
  throw new Error('Unexpected E2E target');
}
const reportDir = process.env.E2E_REPORT_DIR!;
export default defineConfig({
  testDir: './e2e/web', fullyParallel: false, workers: 1, retries: 0,
  timeout: 60000, expect: { timeout: 12000 },
  outputDir: path.join(reportDir, 'artifacts'),
  reporter: [['list'], ['json', { outputFile: path.join(reportDir, 'results.json') }],
    ['html', { outputFolder: path.join(reportDir, 'html'), open: 'never' }]],
  use: {
    baseURL: fixture.baseURL, browserName: 'chromium', viewport: { width: 1280, height: 900 },
    trace: 'retain-on-failure', screenshot: 'only-on-failure',
  },
});
