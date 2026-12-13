// Run from site/ (or repo root) with Chrome and Playwright. No network or microphone needed.
// Example:
//   PLAYWRIGHT_MODULE=/path/to/playwright node tests/vehicles.cjs --style ink --orient portrait --lang ko
//   PLAYWRIGHT_MODULE=/path/to/playwright node tests/vehicles.cjs --style both --orient both --lang both
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');

const ALL_VEHICLES = [
  { id: 'taxi', ko: '택시', en: 'Taxi' },
  { id: 'ambulance', ko: '구급차', en: 'Ambulance' },
  { id: 'police', ko: '경찰차', en: 'Police car' },
  { id: 'fire', ko: '소방차', en: 'Fire engine' },
  { id: 'bus', ko: '버스', en: 'Bus' },
  { id: 'car', ko: '자동차', en: 'Car' },
  { id: 'truck', ko: '트럭', en: 'Truck' },
  { id: 'train', ko: '기차', en: 'Train' },
  { id: 'airplane', ko: '비행기', en: 'Aeroplane' },
  { id: 'helicopter', ko: '헬리콥터', en: 'Helicopter' },
  { id: 'boat', ko: '배', en: 'Boat' },
  { id: 'bicycle', ko: '자전거', en: 'Bicycle' },
  { id: 'tractor', ko: '트랙터', en: 'Tractor' },
  { id: 'motorcycle', ko: '오토바이', en: 'Motorbike' },
  { id: 'rocket', ko: '로켓', en: 'Rocket' }
];
const ALL_IDS = ALL_VEHICLES.map(v => v.id);
const VP_SELECTORS = {
  car: '.vp-spot',
  taxi: '.vp-nav.on',
  police: '.vp-print',
  ambulance: '.vp-patient',
  fire: '.vp-bow',
  bicycle: '.vp-flower',
  tractor: '.vp-crop',
  motorcycle: '.vp-wind',
  train: '.vp-mouth',
  bus: '.vp-rider',
  truck: '.vp-box',
  rocket: '.vp-star'
};
const SITE_DIR = path.resolve(__dirname, '..');

function printHelp() {
  console.log([
    'Usage: node tests/vehicles.cjs [options]',
    '',
    'Options (or env vars):',
    '  --style <ink|water|both>         Art style (env: ART_STYLE or STYLE, default: ink)',
    '  --orient <portrait|landscape|both> Orientation (env: ORIENT, default: portrait)',
    '  --viewport <WxH>                 Custom viewport size, e.g. 768x1024 (env: VIEWPORT)',
    '  --lang <ko|en|both|all>          Language mode (env: LANG_MODE, default: ko)',
    '  --vehicles <id1,id2,...>         Subset of vehicle IDs (env: VEHICLES, default: all 15)',
    '  --out <dir>                      Screenshot output dir outside site/ (env: OUT_DIR)',
    '  --no-shots                       Skip saving PNG screenshots (env: NO_SHOTS=1)',
    '  --wait <ms>                      Settle time inside cockpit before shot (env: WAIT_MS, default: 550)',
    '  --help                           Show this help'
  ].join('\n'));
}

function parseArgs(argv) {
  const opts = {
    style: process.env.ART_STYLE || process.env.STYLE || 'ink',
    orient: process.env.ORIENT || 'portrait',
    viewport: process.env.VIEWPORT || '',
    lang: process.env.LANG_MODE || 'ko',
    vehicles: process.env.VEHICLES || '',
    out: process.env.OUT_DIR || '',
    noShots: process.env.NO_SHOTS === '1' || process.env.NO_SHOTS === 'true',
    waitMs: Number(process.env.WAIT_MS || 550)
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => {
      if (i + 1 >= argv.length) throw new Error('Missing value for ' + a);
      return argv[++i];
    };
    if (a === '--help' || a === '-h') { printHelp(); process.exit(0); }
    else if (a === '--style') opts.style = next();
    else if (a.startsWith('--style=')) opts.style = a.slice(8);
    else if (a === '--orient') opts.orient = next();
    else if (a.startsWith('--orient=')) opts.orient = a.slice(9);
    else if (a === '--viewport') opts.viewport = next();
    else if (a.startsWith('--viewport=')) opts.viewport = a.slice(11);
    else if (a === '--lang') opts.lang = next();
    else if (a.startsWith('--lang=')) opts.lang = a.slice(7);
    else if (a === '--vehicles') opts.vehicles = next();
    else if (a.startsWith('--vehicles=')) opts.vehicles = a.slice(11);
    else if (a === '--out') opts.out = next();
    else if (a.startsWith('--out=')) opts.out = a.slice(6);
    else if (a === '--no-shots') opts.noShots = true;
    else if (a === '--wait') opts.waitMs = Number(next());
    else if (a.startsWith('--wait=')) opts.waitMs = Number(a.slice(7));
    else throw new Error('Unknown argument: ' + a);
  }
  assert.ok(Number.isFinite(opts.waitMs) && opts.waitMs >= 0, 'Invalid --wait value');
  return opts;
}

function expandStyles(val) {
  const v = val.toLowerCase();
  if (v === 'both' || v === 'all') return ['ink', 'water'];
  if (v === 'ink' || v === 'water') return [v];
  throw new Error('Invalid --style (expected ink, water, or both): ' + val);
}

function expandViewports(orient, custom) {
  if (custom) {
    const m = /^(\d+)x(\d+)$/i.exec(custom.trim());
    if (!m) throw new Error('Invalid --viewport (expected WxH): ' + custom);
    const width = Number(m[1]), height = Number(m[2]);
    return [{ name: width >= height ? `landscape-${width}x${height}` : `portrait-${width}x${height}`, width, height }];
  }
  const v = orient.toLowerCase();
  if (v === 'both' || v === 'all') {
    return [
      { name: 'portrait', width: 390, height: 844 },
      { name: 'landscape', width: 844, height: 390 }
    ];
  }
  if (v === 'portrait') return [{ name: 'portrait', width: 390, height: 844 }];
  if (v === 'landscape') return [{ name: 'landscape', width: 844, height: 390 }];
  throw new Error('Invalid --orient (expected portrait, landscape, or both): ' + orient);
}

function expandLangs(val) {
  const v = val.toLowerCase();
  if (v === 'all') return ['ko', 'en', 'both'];
  if (v === 'ko' || v === 'en' || v === 'both') return [v];
  throw new Error('Invalid --lang (expected ko, en, both, or all): ' + val);
}

function expandVehicles(val) {
  if (!val) return [...ALL_IDS];
  const list = val.split(',').map(s => s.trim()).filter(Boolean);
  for (const id of list) {
    if (!ALL_IDS.includes(id)) throw new Error('Unknown vehicle id: ' + id);
  }
  return [...new Set(list)];
}

function resolveOutDir(rawOut) {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const dir = rawOut ? path.resolve(rawOut) : path.join(os.tmpdir(), 'kongkong-vehicles-' + stamp);
  const rel = path.relative(SITE_DIR, dir);
  if (!rel.startsWith('..') && !path.isAbsolute(rel)) {
    throw new Error('Output directory must be outside site/: ' + dir);
  }
  return dir;
}

(async () => {
  const opts = parseArgs(process.argv.slice(2));
  const styles = expandStyles(opts.style);
  const viewports = expandViewports(opts.orient, opts.viewport);
  const langs = expandLangs(opts.lang);
  const targets = expandVehicles(opts.vehicles);
  const outDir = opts.noShots ? null : resolveOutDir(opts.out);
  if (outDir) fs.mkdirSync(outDir, { recursive: true });

  const browser = await chromium.launch({
    channel: 'chrome',
    args: ['--mute-audio', '--autoplay-policy=no-user-gesture-required']
  });

  const allErrors = [];
  const report = {
    siteDir: SITE_DIR,
    outDir,
    styles,
    viewports,
    langs,
    targets,
    runs: []
  };

  try {
    const page = await browser.newPage({
      viewport: { width: viewports[0].width, height: viewports[0].height },
      hasTouch: true,
      serviceWorkers: 'block'
    });
    page.setDefaultTimeout(10000);
    const cdp = await page.context().newCDPSession(page);

    let activeContext = 'boot';
    const blockedExternal = new Set();
    page.on('pageerror', err => {
      const entry = `[pageerror:${activeContext}] ${err.message}`;
      allErrors.push(entry);
      console.error(entry, err.stack);
    });
    page.on('console', msg => {
      if (msg.type() === 'error') {
        const locUrl = msg.location() ? msg.location().url : '';
        if (msg.text() === 'Failed to load resource: net::ERR_FAILED' && locUrl && blockedExternal.has(locUrl)) {
          return;
        }
        const entry = `[console.error:${activeContext}] ${msg.text()}${locUrl ? ' (' + locUrl + ')' : ''}`;
        allErrors.push(entry);
        console.error(entry);
      }
    });

    await page.route('**/*', route => {
      const reqUrl = route.request().url();
      const u = new URL(reqUrl);
      if (u.hostname !== 'test.local') {
        blockedExternal.add(reqUrl);
        return route.abort();
      }
      const relPath = u.pathname === '/' ? 'index.html' : decodeURIComponent(u.pathname).replace(/^\/+/, '');
      const fullPath = path.resolve(SITE_DIR, relPath);
      const checkRel = path.relative(SITE_DIR, fullPath);
      if (checkRel.startsWith('..') || path.isAbsolute(checkRel) || !fs.existsSync(fullPath)) {
        const entry = `[missing:${activeContext}] ${relPath}`;
        allErrors.push(entry);
        return route.abort();
      }
      if (route.request().method() === 'HEAD') {
        return route.fulfill({ headers: { 'content-length': String(fs.statSync(fullPath).size) } });
      }
      return route.fulfill({ path: fullPath });
    });

    await page.goto('https://test.local/', { waitUntil: 'domcontentloaded' });
    await page.locator('#menu').waitFor();

    const unlockParent = async () => {
      const lock = page.locator('#parent-lock');
      if (await lock.isVisible()) await lock.click({ delay: 950 });
    };

    const setUnlimitedTimer = async () => {
      await unlockParent();
      const btn = page.locator('#timer-0');
      if (await btn.count()) await btn.click();
    };

    const chooseStyle = async style => {
      await unlockParent();
      const btn = page.locator('#art-seg button[data-art="' + style + '"]');
      await btn.click();
      assert.equal(await page.locator('html').getAttribute('data-art'), style);
      assert.equal(await btn.getAttribute('aria-pressed'), 'true');
    };

    const chooseLang = async lang => {
      await unlockParent();
      await page.evaluate(l => document.querySelector('[data-lang="' + l + '"]').click(), lang);
    };

    const pressHome = async ms => {
      const r = await page.locator('#home').boundingBox();
      assert.ok(r && r.width > 0 && r.height > 0, 'Home button missing boundingBox');
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: [{ x: r.x + r.width / 2, y: r.y + r.height / 2 }]
      });
      await page.waitForTimeout(ms);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    };

    const exitToMenuViaHome = async () => {
      await pressHome(940);
      await page.locator('#menu').waitFor();
      assert.equal(await page.locator('#game').isVisible(), false, 'Game screen stayed visible after home hold');
      assert.equal(await page.locator('#stage > *').count(), 0, 'Stage not cleared after returning home');
      assert.equal(await page.locator('.drive').count(), 0, 'Cockpit remained after returning home');
    };

    const quickReturnMenuForRedraw = async () => {
      await page.locator('#home').press('Enter');
      await page.locator('#menu').waitFor();
      assert.equal(await page.locator('#stage > *').count(), 0, 'Stage not cleared on menu redraw');
    };

    const readVisibleCards = async () => {
      return page.locator('#stage .card').evaluateAll((nodes, catalog) => {
        return nodes.map((n, index) => {
          let id = n._v && n._v.id ? n._v.id : null;
          const label = (n.getAttribute('aria-label') || '').trim();
          const nm = (n.querySelector('.nm')?.textContent || '').trim();
          if (!id) {
            const found = catalog.find(v =>
              label === v.ko || label === v.en || nm === v.ko || nm === v.en ||
              label.includes(v.ko) || nm.includes(v.ko)
            );
            if (found) id = found.id;
          }
          return { index, id, label, nm };
        });
      }, ALL_VEHICLES);
    };

    const verifyCockpitLayout = async (vid, vp) => {
      // Allow async blob image slicing (illustrate) to finish decoding.
      await page.waitForFunction(() => {
        const imgs = [...document.querySelectorAll('#stage .drive img')];
        return imgs.every(im => {
          const r = im.getBoundingClientRect();
          if (r.width === 0 && r.height === 0) return true;
          return im.complete && im.naturalWidth > 0;
        });
      }, null, { timeout: 5000 });

      const metrics = await page.evaluate(expectedId => {
        const drive = document.querySelector('#stage .drive');
        const title = document.querySelector('#game-title');
        const wheel = drive ? drive.querySelector('.dwheel') : null;
        const dash = drive ? drive.querySelector('.ddash') : null;
        const horn = drive ? drive.querySelector('.dhorn') : null;
        const rect = el => {
          if (!el) return null;
          const r = el.getBoundingClientRect();
          return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) };
        };
        const visibleImgs = drive ? [...drive.querySelectorAll('img')].filter(im => {
          const r = im.getBoundingClientRect();
          return (r.width > 0 || r.height > 0) && getComputedStyle(im).visibility !== 'hidden';
        }) : [];
        const brokenImgs = visibleImgs
          .filter(im => !im.complete || im.naturalWidth === 0)
          .map(im => im.className || im.getAttribute('src') || 'img');

        return {
          hasDrive: !!drive,
          matchesVehicleClass: !!drive && drive.classList.contains('v-' + expectedId),
          driveClasses: drive ? drive.className : '',
          shoutCount: document.querySelectorAll('#stage .shout').length,
          forbiddenCount: document.querySelectorAll('#exit-lock,#exit-dialog,.shoutback,.dback,#update-bar').length,
          docScrollW: document.documentElement.scrollWidth,
          innerW: window.innerWidth,
          titleFits: title ? title.scrollWidth <= title.clientWidth + 1 : false,
          driveRect: rect(drive),
          wheelRect: rect(wheel),
          dashRect: dash && !dash.hidden ? rect(dash) : null,
          dashHidden: dash ? dash.hidden : true,
          hornRect: rect(horn),
          visibleImgCount: visibleImgs.length,
          brokenImgs
        };
      }, vid);

      assert.equal(metrics.hasDrive, true, `${vid}: .drive missing`);
      assert.equal(metrics.matchesVehicleClass, true, `${vid}: missing .v-${vid} (${metrics.driveClasses})`);
      assert.equal(metrics.shoutCount, 0, `${vid}: .shout still attached`);
      assert.equal(metrics.forbiddenCount, 0, `${vid}: unexpected overlay/back element present`);
      assert.ok(metrics.docScrollW <= vp.width + 1, `${vid}: horizontal overflow ${metrics.docScrollW} > ${vp.width}`);
      assert.ok(metrics.titleFits, `${vid}: #game-title clipped`);
      assert.ok(metrics.driveRect && metrics.driveRect.w >= 200 && metrics.driveRect.h >= 200, `${vid}: bad .drive rect ${JSON.stringify(metrics.driveRect)}`);
      assert.ok(metrics.wheelRect && metrics.wheelRect.w >= 20 && metrics.wheelRect.h >= 20, `${vid}: bad .dwheel rect ${JSON.stringify(metrics.wheelRect)}`);
      if (!metrics.dashHidden) {
        assert.ok(metrics.dashRect && metrics.dashRect.w >= 100 && metrics.dashRect.h >= 40, `${vid}: bad .ddash rect ${JSON.stringify(metrics.dashRect)}`);
      }
      assert.deepEqual(metrics.brokenImgs, [], `${vid}: broken visible images`);
      return metrics;
    };

    const exerciseBoatInput = async (box, runDir) => {
      // A dolphin must never be a permanent piece of passing scenery.
      const fixed = page.locator('.drive [data-sea="d_dolphin"]');
      assert.equal(await fixed.count(), 0, 'boat: dolphin is fixed above the waves');
      const wheelBox = await page.locator('#stage .drive .dwheel').boundingBox();
      const waterY = Math.max(
        box.y + box.height * 0.38,
        Math.min(box.y + box.height * 0.56, wheelBox ? wheelBox.y - 16 : box.y + box.height * 0.52)
      );
      const waterX = await page.evaluate(({ box, waterY }) => {
        const objects = [...document.querySelectorAll('.drive [data-sea]')].map(el => el.getBoundingClientRect());
        return [.34, .44, .24, .54, .66, .76].map(f => box.x + box.width * f).find(x =>
          objects.every(b => waterY < b.top - 20 || waterY > b.bottom + 20 || x < b.left - 20 || x > b.right + 20));
      }, { box, waterY });
      assert.ok(Number.isFinite(waterX), 'boat: no open water to tap');

      // Tap water surface -> expect .sea-ring
      await page.mouse.move(waterX, waterY);
      await page.mouse.down();
      await page.waitForTimeout(80);
      const afterLeft = await page.evaluate(() => {
        const d = document.querySelector('#stage .drive');
        return {
          steer: parseFloat(d.style.getPropertyValue('--steer')) || 0,
          rings: d.querySelectorAll('.sea-ring').length
        };
      });
      await page.locator('#stage .drive .sea-ring').first().waitFor({ timeout: 2500 });
      const ringCount = await page.locator('#stage .drive .sea-ring').count();
      assert.ok(ringCount >= 1, 'boat: expected .sea-ring on water tap');

      // Sample real playback on either side of the apex. A still or fading
      // dolphin must not count as a jump, even if the touch made a ripple.
      const dive = page.locator('.drive .sea-dive');
      await dive.waitFor({state: 'attached', timeout: 1800});
      const sampleJump = dive.evaluate(async mask => {
        const fish = mask.querySelector('img');
        await fish.decode();
        const end = performance.now() + 2200;
        let highest = Infinity, rising = false, falling = false, prev;
        while (mask.isConnected) {
          // The mask tilts with the boat. Measure the centre in its local
          // coordinates, where the waterline is the bottom of the mask.
          const motion = new DOMMatrixReadOnly(getComputedStyle(fish).transform);
          const y = fish.offsetTop + fish.offsetHeight / 2 + motion.m42 - mask.clientHeight;
          if (y < prev - .2) rising = true;
          if (y > prev + .2 && y >= 0) falling = true;
          prev = y;
          highest = Math.min(highest, y);
          if (performance.now() > end) break;
          await new Promise(requestAnimationFrame);
        }
        return {rising, falling, highest, gone: !mask.isConnected};
      }, null);
      if (runDir) {
        await page.waitForTimeout(350);
        await page.screenshot({ path: path.join(runDir, 'boat-splash.png') });
      }
      const jump = await sampleJump;
      assert.ok(jump.rising && jump.highest < -5 && jump.falling && jump.gone,
        'boat: expected a leap followed by submersion ' + JSON.stringify(jump));
      assert.equal(await fixed.count(), 0);
      if (runDir) {
        await page.screenshot({ path: path.join(runDir, 'boat-landing.png') });
      }

      // Drag right across water -> verify steer response too
      await page.mouse.move(box.x + box.width * 0.76, waterY, { steps: 4 });
      await page.waitForTimeout(80);
      const afterRight = await page.evaluate(() => {
        const d = document.querySelector('#stage .drive');
        return { steer: parseFloat(d.style.getPropertyValue('--steer')) || 0 };
      });
      await page.mouse.up();

      const horn = page.locator('#stage .drive .dhorn');
      if (await horn.isVisible()) {
        const hr = await horn.boundingBox();
        if (hr && hr.width > 0 && hr.height > 0) {
          await page.touchscreen.tap(hr.x + hr.width / 2, hr.y + hr.height / 2);
        }
      }

      return { mode: 'boat', seaRings: ringCount, jump, afterLeft, afterRight };
    };

    const exerciseAirplaneInput = async (box, runDir) => {
      const readState = () => page.evaluate(() => {
        const d = document.querySelector('#stage .drive.v-airplane');
        return d ? {
          aground: d.classList.contains('aground'),
          passing: d.classList.contains('passing'),
          above: d.classList.contains('above'),
          steerRaw: d.style.getPropertyValue('--steer').trim(),
          puffs: d.querySelectorAll('.air-puff').length
        } : null;
      });

      const beforeTap = await readState();
      assert.ok(beforeTap, 'airplane: missing .drive.v-airplane');

      // First tap on runway triggers takeoff (.passing) without setting --steer
      await page.touchscreen.tap(box.x + box.width * 0.28, box.y + box.height * 0.45);
      await page.waitForTimeout(120);
      const afterTakeoffTap = await readState();
      assert.equal(afterTakeoffTap.passing, true, `airplane: first tap should start takeoff (.passing), got ${JSON.stringify(afterTakeoffTap)}`);
      if (beforeTap.aground && !beforeTap.passing) {
        assert.ok(!afterTakeoffTap.steerRaw || parseFloat(afterTakeoffTap.steerRaw) === 0,
          `airplane: first takeoff tap should not set --steer, got ${afterTakeoffTap.steerRaw}`);
      }

      // Wait until .aground clears (lift happens ~5.4s after go())
      await page.waitForFunction(() => {
        const d = document.querySelector('#stage .drive.v-airplane');
        return !!d && !d.classList.contains('aground');
      }, null, { timeout: 9000 });

      // Tap in the air -> expect .air-puff clouds & bank steer
      await page.touchscreen.tap(box.x + box.width * 0.68, box.y + box.height * 0.40);
      await page.locator('#stage .drive .air-puff').first().waitFor({ timeout: 2500 });
      await page.waitForTimeout(150);
      const airborne = await readState();
      assert.ok(airborne.puffs >= 1, `airplane: expected .air-puff after airborne tap, got ${airborne.puffs}`);
      if (runDir) {
        await page.screenshot({ path: path.join(runDir, 'airplane-air.png') });
      }

      return { mode: 'airplane', afterTakeoffTap, airborne };
    };

    const exerciseHelicopterInput = async (box, runDir) => {
      const readHeli = () => page.evaluate(() => {
        const d = document.querySelector('#stage .drive.v-helicopter');
        const friend = d ? d.querySelector('.h-friend') : null;
        const basket = d ? d.querySelector('.h-basket') : null;
        return d ? {
          phase: d.dataset.heli || '',
          alt: parseFloat(d.style.getPropertyValue('--alt')) || 0,
          tilt: d.style.getPropertyValue('--h-tilt').trim(),
          friendVisible: !!friend && getComputedStyle(friend).visibility === 'visible',
          basketRect: basket ? basket.getBoundingClientRect().toJSON() : null
        } : null;
      });

      const initial = await readHeli();
      assert.ok(initial, 'helicopter: missing .drive.v-helicopter');
      assert.equal(initial.phase, 'pad', `helicopter: expected initial data-heli=pad, got ${initial.phase}`);

      // First tap -> data-heli="lift"
      await page.touchscreen.tap(box.x + box.width * 0.50, box.y + box.height * 0.45);
      await page.waitForFunction(() => {
        const d = document.querySelector('#stage .drive.v-helicopter');
        return d && d.dataset.heli === 'lift';
      }, null, { timeout: 2500 });
      const lifted = await readHeli();
      assert.equal(lifted.phase, 'lift', `helicopter: expected data-heli=lift after first tap, got ${lifted.phase}`);

      // Wait for village phase (~2.3s) and test vertical drag altitude control
      await page.waitForFunction(() => {
        const d = document.querySelector('#stage .drive.v-helicopter');
        return d && d.dataset.heli === 'village';
      }, null, { timeout: 5500 });
      await page.waitForTimeout(200);

      const dragX = box.x + box.width * 0.50;
      const highY = box.y + box.height * 0.22;
      const lowY = box.y + box.height * 0.78;
      await page.mouse.move(dragX, highY);
      await page.mouse.down();
      await page.waitForTimeout(100);
      const atHigh = await readHeli();
      await page.mouse.move(dragX, lowY, { steps: 6 });
      await page.waitForTimeout(100);
      const atLow = await readHeli();
      await page.mouse.up();

      assert.ok(atHigh.alt > atLow.alt + 1.5,
        `helicopter: vertical drag in village should change --alt (high=${atHigh.alt}, low=${atLow.alt})`);
      if (runDir) {
        await page.screenshot({ path: path.join(runDir, 'helicopter-village.png') });
      }

      // Wait for hover phase (~5.1s from village start), then wait for friend visibility, opacity>=0.95 and img decode
      await page.waitForFunction(() => {
        const d = document.querySelector('#stage .drive.v-helicopter');
        if (!d || d.dataset.heli !== 'hover') return false;
        const friend = d.querySelector('.h-friend');
        if (!friend) return false;
        const st = getComputedStyle(friend);
        if (st.visibility !== 'visible' || parseFloat(st.opacity) < 0.95) return false;
        const im = friend.querySelector('img');
        return !!im && im.complete && im.naturalWidth > 0;
      }, null, { timeout: 8000 });
      await page.evaluate(async () => {
        const im = document.querySelector('#stage .drive.v-helicopter .h-friend img');
        if (im && typeof im.decode === 'function') await im.decode();
      });
      const hovering = await readHeli();
      assert.equal(hovering.friendVisible, true, 'helicopter: friend should be visible in hover phase');
      if (runDir) {
        await page.screenshot({ path: path.join(runDir, 'helicopter-hover.png') });
      }

      await page.touchscreen.tap(box.x + box.width * 0.50, box.y + box.height * 0.48);
      await page.waitForFunction(() => {
        const d = document.querySelector('#stage .drive.v-helicopter');
        return d && ['lower', 'board', 'raise'].includes(d.dataset.heli);
      }, null, { timeout: 2500 });
      await page.waitForTimeout(600);
      const rescuing = await readHeli();
      assert.ok(['lower', 'board', 'raise'].includes(rescuing.phase),
        `helicopter: expected lower/board/raise after hover tap, got ${rescuing.phase}`);
      if (runDir) {
        await page.screenshot({ path: path.join(runDir, 'helicopter-rescue.png') });
      }

      return { mode: 'helicopter', lifted, atHigh, atLow, hovering, rescuing };
    };

    const exerciseCockpitInput = async (vid, runDir) => {
      const box = await page.locator('#stage .drive').boundingBox();
      assert.ok(box && box.width > 0 && box.height > 0, `${vid}: .drive has no boundingBox`);

      if (vid === 'boat') return exerciseBoatInput(box, runDir);
      if (vid === 'airplane') return exerciseAirplaneInput(box, runDir);
      if (vid === 'helicopter') return exerciseHelicopterInput(box, runDir);

      // Default vehicles (remaining 12): unconditional left/right steering check + vehicle-specific .vp element check
      const vpSel = VP_SELECTORS[vid] || null;
      const leftX = box.x + box.width * 0.22;
      const midY = box.y + box.height * 0.48;
      await page.mouse.move(leftX, midY);
      await page.mouse.down();
      await page.waitForTimeout(80);
      let vpCount = 0;
      if (vpSel) {
        await page.locator('#stage .drive ' + vpSel).first().waitFor({ state: 'attached', timeout: 2500 });
        vpCount = await page.locator('#stage .drive ' + vpSel).count();
        assert.ok(vpCount >= 1, `${vid}: expected ${vpSel} after first interaction`);
      }
      const afterLeft = await page.evaluate(() => {
        const d = document.querySelector('#stage .drive');
        return {
          steer: parseFloat(d.style.getPropertyValue('--steer')) || 0,
          lane: parseFloat(d.style.getPropertyValue('--lane')) || 0
        };
      });

      await page.mouse.move(box.x + box.width * 0.78, box.y + box.height * 0.30, { steps: 4 });
      await page.waitForTimeout(80);
      const afterRight = await page.evaluate(() => {
        const d = document.querySelector('#stage .drive');
        return {
          steer: parseFloat(d.style.getPropertyValue('--steer')) || 0,
          lane: parseFloat(d.style.getPropertyValue('--lane')) || 0,
          alt: d.style.getPropertyValue('--alt') || ''
        };
      });
      await page.mouse.move(box.x + box.width * 0.65, box.y + box.height * 0.62, { steps: 3 });
      await page.mouse.up();

      assert.ok(afterLeft.steer < 0, `${vid}: expected negative --steer on left press, got ${afterLeft.steer}`);
      assert.ok(afterRight.steer > 0, `${vid}: expected positive --steer on right drag, got ${afterRight.steer}`);

      // Single-touch tap on horn / wheel center (no-fail single-tap principle)
      const horn = page.locator('#stage .drive .dhorn');
      if (await horn.isVisible()) {
        const hr = await horn.boundingBox();
        if (hr && hr.width > 0 && hr.height > 0) {
          await page.touchscreen.tap(hr.x + hr.width / 2, hr.y + hr.height / 2);
        }
      }

      // If a mission waitTap hint appears, tap once to confirm it responds without error
      if (await page.locator('#stage .drive .dtap').isVisible()) {
        await page.touchscreen.tap(box.x + box.width * 0.5, box.y + box.height * 0.5);
      }

      return { mode: 'steer', vpSelector: vpSel, vpCount, afterLeft, afterRight };
    };

    await setUnlimitedTimer();

    for (const style of styles) {
      for (const vp of viewports) {
        for (const lang of langs) {
          const runKey = `${style}-${vp.name}-${lang}`;
          activeContext = runKey;
          const runDir = outDir ? path.join(outDir, runKey) : null;
          if (runDir) fs.mkdirSync(runDir, { recursive: true });

          await page.setViewportSize({ width: vp.width, height: vp.height });
          await chooseStyle(style);
          await chooseLang(lang);

          const remaining = new Set(targets);
          const visited = [];
          let homeGuardChecked = false;
          let redraws = 0;
          const maxRedraws = 80;

          while (remaining.size > 0) {
            await page.locator('#tile-vehicles').click();
            await page.locator('#game').waitFor();
            await page.locator('#stage .card').first().waitFor();
            assert.equal(await page.locator('#stage .card').count(), 6, `${runKey}: expected 6 vehicle cards`);

            const visibleCards = await readVisibleCards();
            const pickCard = visibleCards.find(c => c.id && remaining.has(c.id));

            if (!pickCard) {
              redraws++;
              assert.ok(redraws <= maxRedraws, `${runKey}: exceeded ${maxRedraws} redraws; remaining: ${[...remaining].join(',')}`);
              await quickReturnMenuForRedraw();
              continue;
            }

            const vid = pickCard.id;
            activeContext = `${runKey}:${vid}`;
            remaining.delete(vid);

            // Enter vehicle shout card -> cockpit via real pointer events
            const cardEl = page.locator('#stage .card').nth(pickCard.index);
            const cr = await cardEl.boundingBox();
            assert.ok(cr && cr.width > 0 && cr.height > 0, `${activeContext}: card missing box`);
            await page.touchscreen.tap(cr.x + cr.width / 2, cr.y + cr.height / 2);
            await page.locator('#stage .shout').waitFor();
            await page.locator('#stage .shout').dispatchEvent('pointerdown');
            await page.locator('#stage .drive').waitFor();

            if (opts.waitMs > 0) await page.waitForTimeout(opts.waitMs);

            const layout = await verifyCockpitLayout(vid, vp);

            let shotPath = null;
            if (runDir) {
              shotPath = path.join(runDir, `${vid}.png`);
              await page.screenshot({ path: shotPath });
            }

            const inputResult = await exerciseCockpitInput(vid, runDir);

            // Verify child-safe home hold once per matrix config: short tap & 420ms hold must NOT leave cockpit
            if (!homeGuardChecked) {
              await page.locator('#home').tap();
              await page.waitForTimeout(300);
              assert.equal(await page.locator('#stage .drive').isVisible(), true, `${activeContext}: short tap exited cockpit`);
              await pressHome(420);
              await page.waitForTimeout(300);
              assert.equal(await page.locator('#stage .drive').isVisible(), true, `${activeContext}: 420ms hold exited cockpit`);
              homeGuardChecked = true;
            }

            // Long-press home -> return to menu & verify clean teardown
            await exitToMenuViaHome();

            visited.push({
              id: vid,
              shot: shotPath,
              driveClasses: layout.driveClasses,
              visibleImgCount: layout.visibleImgCount,
              input: inputResult
            });
          }

          assert.equal(visited.length, targets.length, `${runKey}: visited count mismatch`);
          report.runs.push({ key: runKey, style, viewport: vp, lang, count: visited.length, redraws, visited });
          console.log(`OK ${runKey} (${visited.length}/${targets.length} vehicles, redraws=${redraws}, errors=${allErrors.length})`);
        }
      }
    }

    if (outDir) {
      fs.writeFileSync(path.join(outDir, 'summary.json'), JSON.stringify({ ...report, errors: allErrors }, null, 2));
    }

    assert.deepEqual(allErrors, [], 'Console/page/asset errors detected:\n' + allErrors.join('\n'));
    console.log(`PASS vehicles=${targets.length} runs=${report.runs.length}${outDir ? ' out=' + outDir : ''}`);
  } finally {
    await browser.close();
  }
})();
