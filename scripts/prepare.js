#!/usr/bin/env node
// Prepare www/ menm jan ak workflow APK a: li rele tools.py web,
// ki kreye www/index.html apati index.html + pon Android la (bridge).
// Itilizasyon: npm run prepare-web
const { spawnSync } = require('child_process');
const path = require('path');

const root = path.join(__dirname, '..');
const tools = path.join(root, 'tools.py');

// python3 sou Linux/macOS; sou Windows se souvan "python" (oswa py launcher la).
const candidates = process.platform === 'win32'
  ? ['python', 'py', 'python3']
  : ['python3', 'python'];

for (const cmd of candidates) {
  const res = spawnSync(cmd, [tools, 'web'], { cwd: root, stdio: 'inherit' });
  if (res.error && res.error.code === 'ENOENT') continue; // eseye pwochen an
  if (res.error) {
    console.error('Erè pandan ' + cmd + ' tools.py web:', res.error.message);
    process.exit(1);
  }
  process.exit(res.status === null ? 1 : res.status);
}

console.error('Python pa jwenn sou machin sa a. Enstale Python 3 epi reeseye.');
process.exit(1);
