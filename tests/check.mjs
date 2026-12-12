// Run with Node 20+ from anywhere. No network or third-party modules required.
import { readFileSync } from 'node:fs';
import { createHash, webcrypto } from 'node:crypto';
import { Script, runInNewContext } from 'node:vm';
import assert from 'node:assert/strict';

const read = path => readFileSync(new URL('../' + path, import.meta.url));
const html = read('index.html').toString();
const sw = read('sw.js').toString();
const data = (name, source = html) => JSON.parse(source.match(new RegExp('const ' + name + ' = (.*);'))[1]);
for (const [, source] of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) new Script(source);
const files = data('FILES', sw);
const keys = data('VOICE_KEYS');
const translations = data('EN');
const hash = buf => createHash('sha256').update(buf).digest('hex').slice(0, 16);
assert.deepEqual(data('ASSETS').sort(), Object.keys(files).sort());
for (const [path, digest] of Object.entries(files)) assert.equal(hash(read(path)), digest, path);
for (const key of keys) for (const lang of ['ko', 'en']) {
  const path = 'assets/tts/' + lang + '/' + key + '.mp3';
  assert.ok(files[path], path);
}
for (const [, , key] of html.matchAll(/data-t=(["'])(.*?)\1/g)) assert.ok(translations[key], key);
for (const [, id, name] of html.split('const GAMES = [')[1].split('];')[0].matchAll(/id: '(\w+)', n: '([^']+)'/g)) {
  assert.ok(translations[name], name);
  assert.ok(keys.includes('g_' + id), id);
}
const news = JSON.parse(read('whatsnew.json'));
assert.ok(sw.includes("const VERSION = '" + news.version + "'"));
assert.deepEqual(data('NEWS'), { ko: news.ko, en: news.en });
let recorded = 0, slots = 0;
for (const [key, , ko, en] of data('SONG_DATA')) {
  for (const [lang, title] of Object.entries({ko, en})) {
    if (!title) continue;
    slots++;
    if (read('assets/songs/' + lang + '/' + key + '.mp3').length > 6000) recorded++;
  }
}
console.log(Object.keys(files).length, 'assets,', keys.length, 'voice pairs,', recorded, 'recordings in', slots, 'active song slots');

// Exercise the actual service worker with a one-file cache and a simulated host.
const path = 'assets/voice.mp3';
const fixture = { [path]: hash('ok') };
const source = sw.replace(/const FILES = .*;/, 'const FILES = ' + JSON.stringify(fixture) + ';');
for (const mode of ['ok', 'corrupt', 'offline']) {
  let install, activate, task, activated = false, stored = false;
  const deleted = [];
  const cache = {
    match: async () => undefined,
    put: async () => { stored = true; },
    addAll: async () => {},
    keys: async () => []
  };
  const self = {
    registration: {scope: 'https://example.org/kongkong/'},
    addEventListener(type, fn) {
      if (type === 'install') install = fn;
      if (type === 'activate') activate = fn;
    },
    clients: {matchAll: async () => [], claim: async () => {}},
    skipWaiting: async () => { activated = true; }
  };
  runInNewContext(source, {
    self, caches: {
      open: async () => cache,
      keys: async () => ['other-app', 'kongkong-songs', 'kongkong-files', news.version, 'kongkong-0123456789'],
      delete: async name => deleted.push(name)
    },
    URL, crypto: webcrypto, AbortController, setTimeout, clearTimeout,
    fetch: async () => { if (mode === 'offline') throw Error(mode); return new Response(mode); }
  });
  install({waitUntil(promise) { task = promise; }});
  if (mode === 'ok') {
    await task;
    activate({waitUntil(promise) { task = promise; }});
    await task;
    assert.deepEqual(deleted, ['kongkong-0123456789']);
  } else await assert.rejects(task, /Incomplete offline download/);
  assert.equal(activated, mode === 'ok');
  assert.equal(stored, mode === 'ok');
}
console.log('Offline installation checks passed');

