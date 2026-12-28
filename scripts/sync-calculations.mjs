#!/usr/bin/env node
// Copies src/lib/calculations/core into apps that are built from their own folder
// (the backend Docker build only sees backend/). Run after editing the calculation engine:
//   node scripts/sync-calculations.mjs          write the copies
//   node scripts/sync-calculations.mjs --check  fail if a copy is out of date (CI)
import { mkdirSync, readFileSync, readdirSync, writeFileSync, existsSync, rmSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const source = join(root, 'src/lib/calculations/core');
const targets = [join(root, 'backend/src/calculations/core')];
const header = '// Generated from src/lib/calculations/core by scripts/sync-calculations.mjs. Do not edit.\n';
const check = process.argv.includes('--check');

const files = readdirSync(source).filter((file) => file.endsWith('.ts'));
let stale = [];

for (const target of targets) {
  if (!check) {
    if (existsSync(target)) rmSync(target, { recursive: true });
    mkdirSync(target, { recursive: true });
  }
  for (const file of files) {
    const expected = header + readFileSync(join(source, file), 'utf8');
    const path = join(target, file);
    if (check) {
      if (!existsSync(path) || readFileSync(path, 'utf8') !== expected) stale.push(path);
    } else {
      writeFileSync(path, expected);
    }
  }
  if (check && existsSync(target)) {
    for (const file of readdirSync(target)) if (!files.includes(file)) stale.push(join(target, file));
  }
}

if (check && stale.length) {
  console.error(`the calculation engine copies are out of date:\n  ${stale.join('\n  ')}\nRun: node scripts/sync-calculations.mjs`);
  process.exit(1);
}
console.log(check ? 'the calculation engine copies are up to date' : `the calculation engine synced to ${targets.length} target(s)`);
