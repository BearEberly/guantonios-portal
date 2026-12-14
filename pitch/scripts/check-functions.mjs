import { readdir } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { spawn } from 'node:child_process';

const roots = [join(process.cwd(), 'functions'), join(process.cwd(), 'scripts')];

async function collect(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) files.push(...await collect(path));
    else if (entry.isFile() && path.endsWith('.js')) files.push(path);
  }
  return files.sort();
}

function check(path) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['--check', path], { stdio: 'pipe' });
    let stderr = '';
    child.stderr.on('data', chunk => { stderr += chunk; });
    child.on('error', reject);
    child.on('close', code => {
      if (code === 0) resolve();
      else reject(new Error(`${relative(process.cwd(), path)}\n${stderr.trim()}`));
    });
  });
}

const files = (await Promise.all(roots.map(collect))).flat().sort();
if (!files.length) throw new Error('No Cloudflare Pages Functions found');
for (const file of files) await check(file);
console.log(`Checked ${files.length} Cloudflare edge Functions and supporting scripts for syntax.`);
