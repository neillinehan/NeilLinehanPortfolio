// The service worker keeps a copy of the app for use offline. If a file is missing
// from its list, the app works until the day there's no connection.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const read = (file) => readFileSync(new URL(file, root), 'utf8');
const list = (name) => read('sw.js').match(new RegExp(`${name} = \\[([\\s\\S]*?)\\]`))[1].match(/'[^']+'/g).map((s) => s.slice(1, -1));
const filesIn = (folder) => readdirSync(new URL(folder, root), { withFileTypes: true })
  .flatMap((f) => (f.isDirectory() ? filesIn(`${folder}/${f.name}`) : [`${folder}/${f.name}`]));

test('every file of the app is kept for use offline', () => {
  const files = ['js', 'vendor', 'fonts', 'icons'].flatMap(filesIn).filter((file) => !/\.(?:md|txt)$|\/LICENSE_/.test(file));
  assert.deepEqual([...list('FILES'), ...list('LATER')].sort(), ['./', 'manifest.webmanifest', 'style.css', ...files].sort());
});

test('everything the page and the manifest point to exists', () => {
  const manifest = JSON.parse(read('manifest.webmanifest'));
  const page = [...read('index.html').matchAll(/(?:src|href)="([^"#:]+)"/g)].map((m) => m[1]);
  const style = [...read('style.css').matchAll(/url\(([^)]+)\)/g)].map((m) => m[1]);
  for (const file of [...page, ...style, ...manifest.icons.map((icon) => icon.src)]) assert.ok(existsSync(new URL(file, root)), file);
});
