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
const policeClip = 'assets/v_police.mp3';
assert.equal(createHash('sha256').update(read(policeClip)).digest('hex'),
  '6743b05a1151cd5f89571eff17ef1827d26807630f782eb41a1cdaf2e69b8715');
const vaultSource = html.match(/const revisedAudio = [\s\S]*?const vaultKey = .*?;/)[0];
const { revisedAudio, vaultKey } = runInNewContext(vaultSource + '({ revisedAudio, vaultKey })');
assert.equal(vaultKey(policeClip), 'sound-v5/' + policeClip);
for (const key of revisedAudio) if (key !== policeClip) assert.equal(vaultKey(key), 'sound-v4/' + key);
assert.deepEqual(Object.keys(files).filter(k => vaultKey(k).startsWith('sound-v6/')).sort(),
  ['en','ko'].flatMap(l => ['g_peel','m_swim'].map(k => 'assets/tts/'+l+'/'+k+'.mp3')));
const keys = data('VOICE_KEYS');
assert.equal(new Set(keys).size, keys.length);
for (const k of ['g_peel','m_swim']) assert.ok(keys.includes(k),k);
assert.ok(html.includes("g.start(c); voice('g_' + g.id);"));
const translations = data('EN');
const hash = buf => createHash('sha256').update(buf).digest('hex').slice(0, 16);
assert.deepEqual(data('ASSETS').sort(), Object.keys(files).sort());
let assetBytes = 0;
for (const [path, digest] of Object.entries(files)) {
  const bytes = read(path);
  assert.equal(hash(bytes), digest, path);
  assetBytes += bytes.length;
}
assert.ok(html.includes('window.kkAskDownload(' + Object.keys(files).length + ', ' + Math.ceil(assetBytes / 1e6) + ','));
for (const key of keys) for (const lang of ['ko', 'en']) {
  const path = 'assets/tts/' + lang + '/' + key + '.mp3';
  assert.ok(files[path], path);
}
// Exercise the helicopter's real timers with controlled voice completions.
const laterSource = html.match(/const later = \(ms, fn\) => \{[\s\S]*?\n      \};/)[0];
const cueSource = html.slice(html.indexOf('let cue;'),html.indexOf('let phase, started, dragId'));
for (const event of ['early','complete','replace','timeout','exit','exitAfterFinish']) {
  const timers = [], ends = [];
  const ctx = {
    mt:[], me:1, ride:1, setTimeout(fn,ms) { timers.push({fn,ms}); return timers.length; },
    FLINES:{line:'key'}, voice:(_,end)=>ends.push(end), twice:()=>0, T:s=>s,
    caption:{style:{setProperty(){}},classList:{remove(){},add(){}}}
  };
  const {say,afterCue} = runInNewContext(laterSource + cueSource + '({say,afterCue})',ctx);
  let resumes = 0;
  say('line');
  afterCue(3200,()=>{ resumes++; say('line'); });
  if (event==='early') ends[0]();
  timers.shift().fn();
  if (event==='exit') ctx.ride = 2;
  if (event==='replace') {
    say('line');
    assert.deepEqual(timers.map(t=>t.ms),[4000,180],'replacement must release the waiter before the fallback');
  }
  if (event==='timeout') timers.shift().fn();
  ends[0]();
  if (event==='exitAfterFinish') ctx.ride = 2;
  timers.sort((a,b)=>a.ms-b.ms);
  while (timers.length) timers.shift().fn();
  ends[0]();
  assert.equal(resumes,event.startsWith('exit') ? 0 : 1,event);
  assert.equal(timers.length,0,event);
}
console.log('Helicopter cue replacement, completion, timeout, reentry and exit checks passed');
// Run the cockpit scheduler with a controlled clock and asynchronous decode.
const driveSource = html.slice(html.indexOf('const siren = {'), html.indexOf('let flightTap ='));
for (const [id, level, first, min, max] of [
  ['police', .41], ['fire', .52], ['ambulance', .60],
  ['car', .6, 1000, 4500, 7500], ['taxi', .6, 1000, 4500, 7500],
  ['bicycle', .6, 1000, 4000, 6500], ['boat', .6, 1800, 6000, 9500]
]) {
  for (const leaveEarly of [false, true]) {
    const timers = new Set(), active = new Set();
    let stopped = false, decode, change, visibility, starts = 0;
    const audio = {
      currentTime: 0,
      createGain: () => ({ context: audio, connect() {}, gain: {
        cancelScheduledValues() {}, setValueAtTime(v) { this.value = v; this.ramp = 0; },
        linearRampToValueAtTime(v, t) { this.value = v; this.ramp = t; }
      } }),
      createBufferSource: () => ({
        context: audio, connect(g) { this.g = g; },
        start() { starts++; active.add(this); },
        stop() { active.delete(this); this.onended?.(); }
      })
    };
    const doc = { hidden: false, addEventListener(_, fn) { visibility = fn; }, removeEventListener() {} };
    const ctx = {
      v:{id}, audio:()=>audio, document:doc, performance:{ now:()=>0 },
      MutationObserver: class { constructor(fn) { change = fn; } observe() {} disconnect() {} },
      D:{classList:{contains:()=>stopped}, remove() {}}, alive:true, ride:null, waitTap:null,
      speaking:null, onSpeechChange:null, ocean:null, sp:null, quietLong() {}, clearInterval() {},
      setTimeout(fn,ms) { const t = {fn,ms}; timers.add(t); return t; },
      clearTimeout:t=>timers.delete(t), loadClip:()=>new Promise(resolve=>{ decode = resolve; })
    };
    const controls = runInNewContext(driveSource + laterSource + '({me,horns})', ctx);
    if (leaveEarly) controls.me.stop();
    decode({ duration: 5 });
    await new Promise(resolve => setImmediate(resolve));
    if (leaveEarly) {
      assert.equal(starts + timers.size, 0, id + ' late decode');
      continue;
    }
    const gain = () => [...active][0].g.gain.value;
    const fireTimer = () => {
      const [t] = timers;
      timers.delete(t);
      t.fn();
      return t.ms;
    };
    if (first) {
      controls.horns.add({ stop() {} });
      assert.equal(fireTimer(), first);
      assert.equal(starts, 0);
    } else assert.equal(gain(), level);
    const rampTime = () => [...active][0].g.gain.ramp;
    if (!first) assert.equal(rampTime(), .18);
    stopped = true; change();
    if (!first) assert.equal(rampTime(), .10);
    ctx.speaking = {}; ctx.onSpeechChange();
    doc.hidden = true; visibility();
    if (!first) { assert.equal(gain(), 0); assert.equal(rampTime(), 0); }
    assert.equal(controls.horns.size, 0);
    doc.hidden = false; visibility();
    if (!first) assert.equal(gain(), .10);
    stopped = false; change();
    if (first) assert.equal(starts, 0);
    else assert.equal(gain(), .10);
    ctx.speaking = null; ctx.onSpeechChange();
    assert.equal(starts, 1, id);
    assert.equal(gain(), level);
    if (!first) assert.equal(rampTime(), .38);
    if (first) {
      stopped = true; change();
      assert.equal(active.size, 0);
      const period = fireTimer();
      assert.ok(period >= min && period <= max);
      assert.equal(starts, 1);
      stopped = false; change();
      assert.equal(starts, 2);
    }
    controls.me.stop();
    assert.equal(timers.size + active.size, 0, id + ' cleanup');
  }
}
console.log('Drive sound cadence, overlapping stops, visibility and late decode checks passed');
// A translated caption alone won't play a voice in the cockpit.
const flightLines = html.match(/const FLINES = (\{[\s\S]*?\});/)[1];
for (const [, text, key] of flightLines.matchAll(/'([^']+)'\s*:\s*'([^']+)'/g)) {
  assert.ok(translations[text], text);
  assert.ok(keys.includes(key), key);
}
for (const key of ['y_light', 'y_wildfire', 'y_rescue']) {
  assert.ok(flightLines.includes("'" + key + "'"), key);
  for (const lang of ['ko', 'en']) assert.ok(read('assets/tts/' + lang + '/' + key + '.mp3').length > 6000, key);
}
for (const [, , key] of html.matchAll(/data-t=(["'])(.*?)\1/g)) assert.ok(translations[key], key);
for (const [, id, name] of html.split('const GAMES = [')[1].split('];')[0].matchAll(/id: '(\w+)', n: '([^']+)'/g)) {
  assert.ok(translations[name], name);
  assert.ok(keys.includes('g_' + id), id);
}
const news = JSON.parse(read('whatsnew.json'));
assert.ok(sw.includes("const VERSION = '" + news.version + "'"));
assert.deepEqual(data('NEWS'), news);
for (const lang of ['ko','en']) {
  assert.equal(news[lang].length, 10);
  for (const line of news[lang]) assert.ok(typeof line === 'string' && line.length > 0 && line.length <= 80, line);
}
assert.equal(translations['콩콩 농장'], 'Kongkong Farm');
assert.ok(html.includes("id: 'peel', n: '콩콩 농장'"));
const swim = '물고기 가족이 헤엄쳐 가요. 기다려요!';
assert.equal(translations[swim], "A fish family is swimming by. Let's wait!");
const missionLines = runInNewContext(html.match(/const MLINES = .*?;/)[0] + 'MLINES');
assert.equal(missionLines[swim], 'm_swim');
assert.match(html,/\.dfamily\.walk:not\(\.dfish\) img \{ animation: dwaddle/);
assert.ok(!html.includes('.dchick'));
assert.ok(html.includes("swim: () => [{ pic: 'q_fish', line: '"+swim+"'"));
assert.ok(!html.includes('delete ERRANDS.swim'));
assert.ok(!html.includes('오리 가족이 헤엄쳐'));
assert.ok(html.includes("swim ? '🐟'"));
assert.match(html, /else if \(swim\) \{\s*hiss\([^{]*?glide\('sine'/);
const section = (from, to) => {
  const start = html.indexOf('  ' + from), end = html.indexOf('  ' + to, start);
  assert.ok(start !== -1 && end > start, from);
  return html.slice(start, end);
};
const art = runInNewContext([
  section('const star = (()', 'function shapes(ctx)'),
  section('const ANIMALS = [', 'const artOf ='),
  section('const VEHICLES = [', 'const MOVES ='),
  section('const storySheets =', 'let artStyle ='),
  section('const portraitOf =', 'function storyPic('),
  section('const inkMouths =', 'function bookCharacter('),
  section('const petPrints =', 'selectPictures(artStyle);'),
  "let artStyle = 'ink';",
  section('const artAliases =', 'function illustrate('),
  section('const songArt =', 'function songPic'),
  '({ prints, printFor, PICS, preloadVoice, PUZZLE_CLIPS, prizeFor, selectPictures, portraitOf, inkMouths, songArt, ANIMALS, VEHICLES, petPrints })'
].join('\n'), { prints: new Map(), document: { documentElement: { dataset: {} }, querySelectorAll: () => [] } });
const puzzles = art.PICS;
assert.equal(puzzles.length, 64);
const counts = [3,4,5].map(n => puzzles.filter(pic => pic.p.length === n).length);
assert.equal(counts.reduce((a,b) => a+b), puzzles.length);
assert.ok(counts.every(n => n >= 19 && n <= 23), counts.join('/'));
const rides = ['car','police','taxi','ambulance','fire','truck','bus','tractor','train'];
const transport = [...rides,'boat','balloon','rocket','helicopter','bicycle','airplane','motorcycle','sleigh'];
const inLevel = (keys,n) => puzzles.filter(pic => keys.includes(pic.k) && pic.p.length === n).length;
assert.equal(puzzles.filter(pic => transport.includes(pic.k)).length, transport.length);
assert.ok(inLevel(rides,5) <= 4);
assert.ok(inLevel(transport,5) / counts[2] <= .4);
console.log('Puzzle counts', counts, 'transport', [3,4,5].map(n => inLevel(transport,n)));
// Neither tray colours nor completion decorations distinguish empty slots.
const outline = p => JSON.stringify(p.p.map(([t,x,y,w,a,,h=w]) => [t,x,y,w,a,h]).sort());
for (const key of rides) {
  const pic = puzzles.find(p => p.k === key);
  if (key === 'bus') assert.equal(pic.p.length,3);
  assert.equal(puzzles.filter(p => outline(p) === outline(pic)).length,1,key);
}
assert.equal(art.prizeFor('balloon'), 'airballoon');
assert.equal(art.prizeFor('balloon'), 'airballoon');
assert.equal(art.prizeFor('reindeer'), 'x_reindeer');
assert.equal(keys.filter(k => k.startsWith('p_made_')).length, puzzles.length);
assert.deepEqual(Object.keys(art.preloadVoice.shapes).sort(), Array.from(puzzles, p=>p.k).sort());
assert.ok(html.includes('for (const l of voiceLangs()) loadClip(voiceUrl(preloadVoice.shapes[pic.k], l))'));
assert.ok(html.includes('voice(preloadVoice.shapes[pic.k], celebrate)'));
assert.equal((html.match(/removeItem\('kk-shapes'\)/g)||[]).length,1);
assert.ok(!html.includes("removeItem('kk-shapes-seen')"));
const [dolphin, shark] = ['dolphin','shark'].map(key => puzzles.find(p => p.k === key).p);
assert.equal(dolphin.length, 4);
assert.equal(shark.length, 4);
assert.notDeepEqual(dolphin.map(q => q.slice(0, 5)), shark.map(q => q.slice(0, 5)));
const sounds = section('function puzzleSound(k)', 'const prizeArt');
assert.ok(sounds.includes("k === 'bus' ? 1.45 : 2.55"));
for (const k of ['penguin','fox','monkey']) assert.equal(art.PUZZLE_CLIPS[k], 'puzzle_' + k);
const calls = new Set('panda rabbit pig frog dog sheep owl cat bear chick bird cow duck elephant lion whale dolphin horse donkey goat rooster hen crocodile polarbear wolf peacock goose pigeon crow'.split(' '));
for (const {id} of art.VEHICLES) assert.equal(art.PUZZLE_CLIPS[id], 'v_'+id);
for (const k of calls) assert.equal(art.PUZZLE_CLIPS[k], ({bird:'sparrow',cat:'cat_s1',dog:'dog_s1'})[k] || k);
for (const [key, clip] of Object.entries(art.PUZZLE_CLIPS)) {
  assert.ok(puzzles.some(p => p.k === key), key);
  assert.ok(files['assets/'+clip+'.mp3'], clip);
}
const historySource = section('const shapeHistoryKey', 'function shapes(ctx)');
for (const initial of ['bad','{}',' '.repeat(5000),JSON.stringify([null,'bad','dog','cat','dog']), 'blocked']) {
  let raw = initial;
  const storage = {
    getItem(k) { if (initial === 'blocked') throw Error('blocked'); return raw; },
    setItem(k,v) { if (initial === 'blocked') throw Error('blocked'); assert.equal(k,'kk-shapes-seen'); raw = v; }
  };
  let seed = 4321;
  const pick = a => a[(seed = seed * 16807 % 2147483647) % a.length];
  const reload = () => runInNewContext(historySource+'({nextShape,rememberShape,history:()=>shapeHistory})',
    {PICS:puzzles,localStorage:storage,pick});
  let game = reload();
  const prior = initial.startsWith('[') ? ['cat','dog'] : [];
  assert.deepEqual([...game.history()],prior);
  const bySize = [3,4,5].map(n => puzzles.filter(p => p.p.length === n));
  const past = bySize.map(level => prior.filter(k => level.some(p => p.k === k)));
  for (let i = 0; i < 750; i++) {
    const j = i % 3, n = 3 + j, size = bySize[j].length;
    if (i % 13 === 0 && initial !== 'blocked') game = reload();
    const before = raw;
    const pic = game.nextShape(n);
    assert.equal(raw,before);
    assert.equal(pic.p.length,n);
    const recent = past[j].length < size ? past[j] : past[j].slice(-Math.floor(size/2));
    assert.ok(!recent.includes(pic.k),pic.k);
    past[j].push(pic.k);
    game.rememberShape(pic);
    const saved = game.history();
    assert.ok(saved.length <= puzzles.length);
    assert.equal(saved.at(-1),pic.k);
    assert.equal(new Set(saved).size,saved.length);
    if (initial !== 'blocked') assert.deepEqual(JSON.parse(raw),[...saved]);
  }
  for (const [j,level] of bySize.entries()) {
    for (const p of level) assert.ok(past[j].filter(k => k === p.k).length >= 8,p.k);
  }
}
const session = runInNewContext(historySource+'({nextShape})', {PICS:puzzles,pick:a=>a[0]});
for (const n of [3,4,5]) {
  const count = puzzles.filter(p => p.p.length === n).length;
  assert.equal(new Set(Array.from({length:count},()=>session.nextShape(n).k)).size,count);
}
assert.equal(new Set(puzzles.map(pic => pic.k)).size, puzzles.length);
for (const pic of puzzles) {
  assert.ok(translations[pic.say], pic.say);
  assert.equal(art.preloadVoice.shapes[pic.k],'p_made_' + pic.k);
  assert.ok(!('voice' in pic) && keys.includes('p_made_' + pic.k), pic.k);
  if (!art.PUZZLE_CLIPS[pic.k]) assert.ok(sounds.includes("case '"+pic.k+"':"),pic.k);
  assert.ok([3, 4, 5].includes(pic.p.length));
  for (const [shape, x, y, width, angle, color, height = width] of pic.p) {
    assert.ok(['square', 'circle', 'tri', 'star', 'heart'].includes(shape), pic.k);
    assert.ok(x > 0 && x < 100 && y > 0 && y < 100 && width >= 11 && height >= 11 && Number.isFinite(angle), pic.k);
    assert.match(color, /^#[0-9a-f]{6}$/i);
  }
}
console.log(puzzles.length, 'puzzles with bilingual captions and voice keys');
const expectedArt = [
  'air_patient', 'air_well',
  ...art.ANIMALS.map(a => a.id), ...art.VEHICLES.map(v => v.id),
  ...Object.values(art.petPrints).flat(), ...puzzles.map(p => art.prizeFor(p.k)),
  ...data('SONG_DATA').map(([id]) => art.songArt[id])
];
for (const style of ['ink', 'water']) {
  art.selectPictures(style);
  const pictures = art.prints;
  assert.deepEqual([...pictures.get(art.prizeFor('balloon'))],
    [style === 'ink' ? 'assets/ink_wheels.webp' : 'assets/story_wheels.webp', 15, 4]);
  for (const name of expectedArt) assert.ok(pictures.has(name), style + ' missing picture ' + name);
  for (const [path, index, cols] of pictures.values()) {
    assert.ok(files[path], path);
    assert.ok(index >= 0 && index < cols * (path.endsWith('_habitats.webp') ? 3 : 4), path);
  }
  // Different animal ordering in the two sets of illustrations.
  const ink = style === 'ink';
  const animals = new Set([...art.ANIMALS.map(a => a.id), ...Object.values(art.petPrints).flat()]);
  for (const id of animals) {
    const portrait = art.portraitOf(id);
    if (!ink) { assert.equal(portrait, id); continue; }
    assert.ok(portrait.endsWith('_turn') && pictures.has(portrait), id);
    assert.ok(art.inkMouths[portrait]?.length === 2, 'mouth ' + portrait);
    assert.notDeepEqual(pictures.get(portrait), pictures.get(id), id);
  }
  assert.equal(pictures.get('rabbit')[1], ink ? 4 : 5);
  assert.equal(pictures.get('donkey')[1], ink ? 11 : 12);
  assert.equal(pictures.get('polarbear')[0], ink ? 'assets/ink_friends.webp' : 'assets/story_friends.webp');
  assert.equal(pictures.get('polarbear')[1], ink ? 15 : 4);
  if (ink) {
    assert.equal(pictures.get('horn')[1], 14);
    const resolve = key => art.printFor('assets/c_' + key + '.png');
    assert.equal(resolve('g_tile'), 'peel');
    const unique = names => {
      const cells = names.map(key => {
        assert.equal(resolve(key), key);
        assert.ok(pictures.has(key), key);
        return pictures.get(key).join('/');
      });
      assert.equal(new Set(cells).size, names.length, names.join(', '));
    };
    unique(['q_thief', 'q_thief_fox', 'q_thief_cat', 'q_thief_weasel', 'q_thief_wolf']);
    unique(['apple','blueberry','strawberry','sweetpotato','watermelon','tangerine']
      .flatMap(crop => ['seed','sprout','young','flower'].map(stage => 'g_' + crop + '_' + stage)));
    for (const id of ['owl','crow','pigeon','sparrow','whale','dolphin']) {
      const action = ['whale','dolphin'].includes(id) ? 'swim' : 'fly';
      unique([1,2].map(i => id + '_1_' + action + i));
    }
    unique(['d_tap','d_tower_launch','g_can','g_soil','n_base','n_arms','n_pat']);
    const habitats = read(pictures.get('h_pond')[0]);
    assert.equal(habitats.toString('ascii', 12, 16), 'VP8 ');
    assert.equal(habitats.readUInt16LE(26), 4 * 768);
    assert.equal(habitats.readUInt16LE(28), 3 * 1152);
    for (const name of ['q_rider','m_tree','g_sweetpotato_plant','d_tower','m_fruit','h_pond','g_tangerine_young']) {
      assert.ok(pictures.has(name), 'missing ink art for ' + name);
    }
  }
  console.log(style, pictures.size, 'illustrations');
}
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

// Run the page's real update listeners with a simulated service worker.
const updateCode = html.slice(html.indexOf('  // Offline state and updates.'), html.indexOf('  })();', html.indexOf('  // Offline state and updates.')) + 7);
function updatePage(controller) {
  const el = () => Object.assign(new EventTarget(), { hidden: true, dataset: {} });
  const elements = { '#update-banner': el(), '#sw-state': el(), '#update-news': el() };
  const sw = Object.assign(new EventTarget(), { controller, ready: new Promise(() => {}) });
  let reloads = 0;
  const window = new EventTarget();
  runInNewContext(updateCode, {
    window, Event, navigator: { serviceWorker: sw }, NEWS: news, $: key => elements[key],
    T: t => t, lang: 'ko', fetch: async () => ({ok: false}),
    sessionStorage: { getItem: () => '1', removeItem() {} },
    location: {reload() { reloads++; }}, toMenu: () => window.kkMenu()
  });
  return {
    change(version) {
      const worker = { postMessage({ type }) {
        assert.equal(type, 'kk-get-version');
        const reply = () => sw.dispatchEvent(Object.assign(new Event('message'), {
          source: worker, data: { type: 'kk-version', version }
        }));
        reply(); reply();
      }};
      sw.controller = worker;
      sw.dispatchEvent(new Event('controllerchange'));
    },
    check(hidden, count) {
      assert.equal(elements['#update-banner'].hidden, hidden);
      assert.equal(reloads, count);
    },
    tap(id) { elements[id].dispatchEvent(new Event('click')); }
  };
}
{
  const target = '#update-banner';
  const page = updatePage({});
  page.check(true, 0);
  page.change(news.version);
  page.check(true, 0);
  page.change('kongkong-next');
  page.check(false, 0);
  page.tap(target);
  page.tap(target);
  page.check(true, 1);
  updatePage({}).check(true, 0);
}
const firstInstall = updatePage(null);
firstInstall.change(news.version);
firstInstall.check(true, 0);
console.log('Single-tap update checks passed');

