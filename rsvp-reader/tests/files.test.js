// The service worker keeps a copy of the app for use offline. If a file is missing
// from its list, the app works until the day there's no connection.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const read = (file) => readFileSync(new URL(file, root), 'utf8');
const kept = read('sw.js').match(/FILES = \[([\s\S]*?)\]/)[1].match(/'[^']+'/g).map((s) => s.slice(1, -1));

test('every file of the app is kept for use offline', () => {
  const files = ['js', 'vendor', 'fonts', 'icons'].flatMap((folder) => readdirSync(new URL(folder, root)).map((name) => `${folder}/${name}`))
    .filter((file) => !/\.(?:md|txt)$/.test(file));
  assert.deepEqual([...kept].sort(), ['./', 'manifest.webmanifest', 'style.css', ...files].sort());
});

test('everything the page and the manifest point to exists', () => {
  const manifest = JSON.parse(read('manifest.webmanifest'));
  const page = [...read('index.html').matchAll(/(?:src|href)="([^"#:]+)"/g)].map((m) => m[1]);
  const style = [...read('style.css').matchAll(/url\(([^)]+)\)/g)].map((m) => m[1]);
  for (const file of [...page, ...style, ...manifest.icons.map((icon) => icon.src)]) assert.ok(existsSync(new URL(file, root)), file);
});
