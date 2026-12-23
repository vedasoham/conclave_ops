// Local run: applies the database migrations to a local copy, rebuilds the screens on every change,
// and serves everything at http://localhost:8787 with a sample Google Form (BRIDGE_URL = mock).
import { spawn, execSync } from 'node:child_process';

const port = process.env.PORT || '8787';
execSync('npx wrangler d1 migrations apply conclave-ops --local', { stdio: 'inherit', env: { ...process.env, CI: '1' } });
execSync('npx vite build', { stdio: 'inherit' });
const run = (cmd) => spawn(cmd, { stdio: 'inherit', shell: true });
const procs = [
  run('npx vite build --watch --logLevel warn'),
  run(`npx wrangler dev --port ${port} --var BRIDGE_URL:mock --test-scheduled`),
];
const stop = () => procs.forEach((p) => p.kill());
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
