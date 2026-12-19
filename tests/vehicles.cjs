// Run from site/ (or repo root) with Chrome and Playwright. No network or microphone needed.
// Example:
//   PLAYWRIGHT_MODULE=/path/to/playwright node tests/vehicles.cjs --style ink --orient portrait --lang ko
//   PLAYWRIGHT_MODULE=/path/to/playwright node tests/vehicles.cjs --style both --orient both --lang both
//   FLIGHT_REVIEW=1 node tests/vehicles.cjs --vehicles airplane --style both --orient both
//   STATION_REVIEW=1 node tests/vehicles.cjs --vehicles police --viewport 412x930 --lang both
//   STATION_REVIEW=1 node tests/vehicles.cjs --vehicles ambulance --style both --orient both
//   HELI_REVIEW=1 node tests/vehicles.cjs --vehicles helicopter --style both --lang both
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
      if (process.env.CROSS_REVIEW && relPath === 'index.html') {
        // Force only the choice of errand. Approach, stop, crossing and score run as shipped.
        const body = fs.readFileSync(fullPath, 'utf8')
          .replace('src.connect(meterIn());', "src.connect(meterIn()); window.spoken.push('start '+url);")
          .replace('if (!stopped && onEnd) onEnd();', "if (!stopped && onEnd) { window.spoken.push('end '+url); onEnd(); }")
          .replace('const cheer = chars => { const [x, y] = mid();', 'const cheer = chars => { window.cheers = chars; const [x, y] = mid();')
          .replace('hiss(.49, .12, 0, 1250, 570);', 'window.waves++; hiss(.49, .12, 0, 1250, 570);')
          .replace('const st = nextStep();',
          "const forced = ({tractor:'cows',train:'cows',boat:'swim',car:'ducks'})[v.id]; const st = pool.includes(forced) ? ERRANDS[forced]()[0] : nextStep();");
        return route.fulfill({ contentType: 'text/html', body });
      }
      return route.fulfill({ path: fullPath });
    });

    // Observe actual Web Audio sources after skipping the vehicle introduction.
    await page.addInitScript(() => {
      const proto = AudioBufferSourceNode.prototype;
      const { connect, start } = proto;
      const gains = new WeakMap();
      window.rideSounds = new Set();
      window.spoken = []; window.waves = 0;
      proto.connect = function(node, ...rest) {
        if (node instanceof GainNode) gains.set(this, node.gain);
        return connect.call(this, node, ...rest);
      };
      proto.start = function(...args) {
        if (document.querySelector('.drive') && this.buffer?.duration > 1.4 && gains.has(this)) {
          const entry = { source: this, gain: gains.get(this), time: performance.now() };
          window.rideSounds.add(entry);
          this.addEventListener('ended', () => window.rideSounds.delete(entry));
        }
        return start.apply(this, args);
      };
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
        const dash = drive?.querySelector(drive.classList.contains('v-helicopter') ? '.hc-panel' : '.ddash');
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
      // The sprite sheet is sliced asynchronously. decode() rejects before src is set.
      await dive.locator('img[src]').waitFor({state:'attached',timeout:1800});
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

      // Follow the pier through the approach and braking, not just the final still.
      const pier = page.locator('.drive.v-boat .boarding-pier');
      await pier.waitFor({state:'visible', timeout:9000});
      const berth = await pier.evaluate(async dest => {
        const drive = dest.closest('.drive'), dock = dest.querySelector('.dwith');
        const friend = dest.querySelector('.danimal img.f0');
        const ink = document.documentElement.dataset.art === 'ink';
        const limit = performance.now()+6000;
        let stopped = 0, overlap = 0, frames = 0;
        while (performance.now() < limit && dest.isConnected) {
          const d = dock.getBoundingClientRect();
          for (const b of drive.querySelectorAll('[data-sea=d_buoy]')) {
            const r = b.getBoundingClientRect();
            if (getComputedStyle(b).opacity > .05 && r.width > 1 &&
                Math.min(d.right,r.right) > Math.max(d.left,r.left)+1 &&
                Math.min(d.bottom,r.bottom) > Math.max(d.top,r.top)+1) overlap++;
          }
          frames++;
          if (drive.classList.contains('stopped') && ++stopped >= 12) break;
          await new Promise(requestAnimationFrame);
        }
        await friend.decode();
        const rect = dock.getBoundingClientRect(), animal = dest.querySelector('.danimal').getBoundingClientRect();
        const x = (animal.left+animal.width/2-rect.left)/rect.width;
        const y = (animal.bottom-rect.top)/rect.height;
        const facing = getComputedStyle(friend.closest('.pic')).scale;
        const keep = ink ? ['goat','duck'] : ['sheep','horse','duck','bear','frog'];
        return {frames, stopped, overlap, x, y, ink, sprite:friend._picture,
          facingOK: (parseFloat(facing)<0) === !keep.includes(friend._picture)};
      });
      assert.ok(berth.stopped && berth.frames > 1 && !berth.overlap && berth.facingOK &&
        Math.abs(berth.x-.44)<.025 && Math.abs(berth.y-(berth.ink ? .527 : .729))<.025,
        'boat: expected passenger facing boat on clear planks '+JSON.stringify(berth));
      if (runDir) await page.screenshot({path:path.join(runDir,'boat-pier.png')});
      await page.touchscreen.tap(box.x+box.width*.5, box.y+box.height*.47);
      await page.locator('.drive.v-boat .dpass .pic img.f0').waitFor({state:'visible',timeout:3000});
      await page.waitForTimeout(1000);
      assert.equal(await page.locator('.drive.v-boat .dpass img.f0').evaluate(im=>im._picture),
        berth.sprite, 'boat: expected the same passenger in the seat');
      if (runDir) await page.screenshot({path:path.join(runDir,'boat-aboard.png')});
      return { mode: 'boat', seaRings: ringCount, jump, afterLeft, afterRight, berth };
    };

    // Sample the rendered tarmac at a fixed screen height. Tracking --alt alone
    // would miss a runway that fades out, reverses or disappears under the dash.
    const sampleRunway = () => page.locator('.drive.v-airplane .air-view').evaluate(canvas => {
      const w = canvas.width, y = Math.round(canvas.height * .59);
      const pixels = canvas.getContext('2d').getImageData(0, y, w, 1).data;
      const color = document.documentElement.dataset.art === 'ink' ? [133,143,165] : [119,125,137];
      let count = 0;
      for (let i=0; i<pixels.length; i+=4) {
        if (color.every((c,k) => Math.abs(pixels[i+k]-c) < 3) && pixels[i+3] === 255) count++;
      }
      return count / w;
    });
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
      const full = process.env.FLIGHT_REVIEW === '1';
      const widths = full ? { parked: await sampleRunway() } : {};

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

      // Low banks must not cover the airport with clouds.
      await page.touchscreen.tap(box.x + box.width * 0.68, box.y + box.height * 0.40);
      await page.waitForTimeout(150);
      const airborne = await readState();
      assert.equal(airborne.puffs, 0, 'airplane: cloud over the runway at liftoff');
      assert.ok(parseFloat(airborne.steerRaw)>0, 'airplane: no bank on tap');
      if (runDir) {
        await page.screenshot({ path: path.join(runDir, 'airplane-air.png') });
      }

      if (full) {
        const phase = async (name, delay = 0) => {
          await page.locator('.drive[data-flight="' + name + '"]').waitFor({timeout: 20000});
          if (delay) await page.waitForTimeout(delay);
          if (runDir) await page.screenshot({path: path.join(runDir, 'flight-' + name + '.png')});
        };
        await phase('lift', 1450);
        widths.lift = await sampleRunway();
        await phase('climb', 1150);
        widths.climb = await sampleRunway();
        assert.ok(widths.parked > .45 && widths.lift > .03 && widths.lift < widths.parked &&
          widths.climb < widths.lift, 'runway not receding during lift ' + JSON.stringify(widths));
        const covered = async above => {
          await page.waitForFunction(want => {
            const d = document.querySelector('.v-airplane.infog');
            return d && d.classList.contains('above') === want &&
              +getComputedStyle(d.querySelector('.dfog')).opacity >= .999;
          }, above, {timeout: 9000});
        };
        await covered(true);
        await phase('cruise', 3000);
        await page.touchscreen.tap(box.x + box.width*.21, box.y + box.height*.43);
        assert.ok((await readState()).puffs >= 1, 'no cloud response during cruise');
        assert.equal(await page.locator('.drive .air-find').count(), 0, 'duplicate visitor during flock');
        await page.waitForTimeout(11500);
        await page.touchscreen.tap(box.x + box.width*.75, box.y + box.height*.43);
        await phase('descending');
        const visitors = page.locator('.drive :is(.dfloat,.dflock,.air-find)');
        assert.equal(await visitors.count(), 0, 'late visitor over landing clouds');
        await covered(false);
        await phase('approach', 2100);
        assert.equal(await visitors.count(), 0);
        widths.approach = await sampleRunway();
        await phase('final', 2750);
        widths.final = await sampleRunway();
        await page.touchscreen.tap(box.x + box.width*.39, box.y + box.height*.46);
        assert.equal((await readState()).puffs, 0, 'cloud across runway during final approach');
        await phase('rollout', 600);
        widths.rollout = await sampleRunway();
        assert.ok(widths.approach > .01 && widths.final > widths.approach &&
          widths.rollout > widths.final, 'runway not approaching ' + JSON.stringify(widths));
        await phase('arrived');
        assert.ok(Math.abs(await sampleRunway() - widths.parked) < .01, 'landing position changed');
      }
      return { mode: 'airplane', afterTakeoffTap, airborne, widths };
    };

    const exerciseHelicopterInput = async (box, runDir, lang) => {
      const readHeli = () => page.evaluate(() => {
        const d = document.querySelector('#stage .drive.v-helicopter');
        if (!d) return null;
        const friend = d.querySelector('.h-friend');
        const home = d.querySelector('.h-home');
        const altRaw = d.style.getPropertyValue('--alt').trim();
        const fRect = friend ? friend.getBoundingClientRect().toJSON() : null;
        const hRect = home ? home.getBoundingClientRect().toJSON() : null;
        return {
          phase: d.dataset.heli || '',
          altRaw,
          alt: parseFloat(altRaw) || 0,
          tilt: d.style.getPropertyValue('--h-tilt').trim(),
          basketCount: d.querySelectorAll('.h-basket').length,
          friendVisible: !!friend && !friend.hidden && getComputedStyle(friend).visibility === 'visible',
          friendRect: fRect,
          friendCenterX: fRect ? +(fRect.left + fRect.width / 2).toFixed(2) : null,
          homeVisible: !!home && getComputedStyle(home).visibility === 'visible' && getComputedStyle(home).display !== 'none',
          homeRect: hRect,
          homeCenterX: hRect ? +(hRect.left + hRect.width / 2).toFixed(2) : null
        };
      });

      const initial = await readHeli();
      assert.ok(initial, 'helicopter: missing .drive.v-helicopter');
      assert.equal(initial.phase, 'pad', `helicopter: expected initial data-heli=pad, got ${initial.phase}`);
      assert.equal(initial.basketCount, 0, 'helicopter: .h-basket should not exist');
      assert.ok(initial.altRaw !== '', 'helicopter: --alt should be set on pad');

      const heli = page.locator('.drive.v-helicopter');
      assert.equal(await heli.locator('.h-jobs,[data-job]').count(), 0);
      const review = process.env.HELI_REVIEW === '1';
      const missions = ['fire','light','rescue'];
      const flown = [];
      if (review) {
        // Observe Web Audio playback without modifying the served game.
        await heli.evaluate(d => {
          const proto = AudioBufferSourceNode.prototype;
          const { start, stop } = proto;
          const sources = new WeakMap();
          const runs = [];
          let run;
          proto.start = function(...args) {
            if (run && this.onended) {
              const clip = { ms:performance.now()-run.time, duration:this.buffer.duration, ended:false, stopped:false };
              run.clips.push(clip);
              sources.set(this,clip);
              this.addEventListener('ended',()=>{ clip.ended=true; });
            }
            return start.apply(this,args);
          };
          proto.stop = function(...args) {
            const clip = sources.get(this);
            if (clip) clip.stopped=true;
            return stop.apply(this,args);
          };
          const observer = new MutationObserver(()=>{
            const phase = d.dataset.heli;
            if (phase === 'hover') {
              run = {time:performance.now(), clips:[]};
              runs.push(run);
              if (runs.length === 4) {
                d.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true}));
                run.action = d.dataset.heli;
                run.tapMs = performance.now()-run.time;
              }
            } else if (!['guide','water','board'].includes(phase)) run = null;
          });
          observer.observe(d,{attributes:true,attributeFilter:['data-heli']});
          d.finishReview = () => {
            observer.disconnect();
            Object.assign(proto,{start,stop});
            return runs;
          };
        });
        // Exercise every first choice and deliberately force a repeat at the bag boundary.
        const html = fs.readFileSync(path.join(SITE_DIR,'index.html'),'utf8');
        const shuffle = html.match(/const shuffle = .*;/)[0];
        const draw = html.slice(html.indexOf('let route, bag'),html.indexOf('const stage = name',html.indexOf('let route, bag')));
        const first = new Set();
        for (const n of [0,.5,.99]) {
          const values = [n,n===.5 ? 0 : n,.99,.99,0];
          const next = require('node:vm').runInNewContext(shuffle + draw + '() => route = drawRoute()', {
            routes:missions, Math:{floor:Math.floor,random:()=>values.shift() ?? 0}
          });
          const jobs = Array.from({length:6},next);
          first.add(jobs[0]);
          assert.deepEqual(jobs.slice(0,3).sort(),missions);
          assert.deepEqual(jobs.slice(3).sort(),missions);
          assert.notEqual(jobs[2],jobs[3]);
        }
        assert.deepEqual([...first].sort(),missions);
      }
      const stage = (job, phase, timeout = 7500) =>
        page.locator(`.v-helicopter[data-mission="${job}"][data-heli="${phase}"]`).waitFor({timeout});
      const shot = async name => {
        if (runDir) await page.screenshot({path:path.join(runDir, 'helicopter-' + name + '.png')});
      };
      const launch = async (automatic=false) => {
        const job = await heli.getAttribute('data-mission');
        assert.ok(missions.includes(job));
        assert.equal(await heli.locator('.h-patient:visible').count(),0);
        if (automatic) {
          const start = Date.now();
          await page.waitForFunction(() => document.querySelector('.v-helicopter[data-heli=lift]'),null,{timeout:4100});
          assert.ok(Date.now()-start >= 3200,'automatic launch too early');
        } else {
          await page.touchscreen.tap(box.x + box.width * (flown.length ? .21 : .50), box.y + box.height * .59);
          assert.equal(await heli.getAttribute('data-heli'),'lift');
        }
        assert.equal(await heli.getAttribute('data-mission'),job);
        flown.push(job);
        return job;
      };
      const captionStyle = () => heli.locator('.dsay').evaluate(n=>{
        const s = getComputedStyle(n);
        const top = parseFloat(s.top)/(s.top.endsWith('%') ? 100 : n.offsetParent.clientHeight);
        if (!(Math.abs(top-.06)<.001)) throw Error('Unexpected helicopter caption top '+s.top);
        return {font:s.fontSize, padding:s.padding};
      });
      const padStyle = await captionStyle();
      await launch();
      assert.deepEqual(await captionStyle(),padStyle);
      const lifted = await readHeli();
      assert.equal(lifted.phase, 'lift', `helicopter: expected data-heli=lift after first tap, got ${lifted.phase}`);
      assert.equal(lifted.basketCount, 0, 'helicopter: .h-basket should not exist in lift');
      assert.ok(lifted.altRaw !== '', 'helicopter: --alt should be maintained in lift');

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
      assert.equal(atLow.basketCount, 0, 'helicopter: .h-basket should not exist in village');
      if (runDir) {
        await page.screenshot({ path: path.join(runDir, 'helicopter-village.png') });
      }

      const checkLight = async () => {
        // Wait for hover after the flight, then for the friend's image to decode.
        await page.waitForFunction(() => {
          const d = document.querySelector('#stage .drive.v-helicopter');
          if (!d || d.dataset.heli !== 'hover') return false;
          const friend = d.querySelector('.h-friend');
          if (!friend) return false;
          const st = getComputedStyle(friend);
          if (st.visibility !== 'visible' || parseFloat(st.opacity) < 0.95) return false;
          const im = friend.querySelector('img');
          return !!im && im.complete && im.naturalWidth > 0;
        }, null, { timeout: 12500 });
        await page.evaluate(async () => {
          const im = document.querySelector('#stage .drive.v-helicopter .h-friend img');
          if (im && typeof im.decode === 'function') await im.decode();
        });
        const hovering = await readHeli();
        assert.equal(hovering.friendVisible, true, 'helicopter: friend should be visible in hover phase');
        assert.equal(hovering.basketCount, 0, 'helicopter: .h-basket should not exist in hover');
        assert.ok(hovering.altRaw !== '', 'helicopter: --alt should be maintained in hover');
        assert.ok(hovering.friendRect && hovering.friendRect.width > 0, 'helicopter: friend rect missing in hover');
        if (runDir) {
          await page.screenshot({ path: path.join(runDir, 'helicopter-hover.png') });
        }

        // Tap during hover -> guide (~3s): friend walks from left to .h-home on the right
        await page.waitForTimeout(250);
        await page.touchscreen.tap(box.x + box.width * 0.50, box.y + box.height * 0.48);
        await page.waitForFunction(() => {
          const d = document.querySelector('#stage .drive.v-helicopter');
          return d && d.dataset.heli === 'guide';
        }, null, { timeout: 2500 });
        await page.waitForTimeout(900);
        const guiding = await readHeli();
        assert.ok(['guide', 'home'].includes(guiding.phase),
          `helicopter: expected guide (or home) after hover tap, got ${guiding.phase}`);
        assert.equal(guiding.basketCount, 0, 'helicopter: .h-basket should not exist in guide');
        assert.ok(guiding.altRaw !== '', 'helicopter: --alt should be maintained in guide');
        assert.ok(guiding.homeRect && guiding.homeRect.width > 0 && guiding.homeRect.height > 0,
          'helicopter: .h-home should be visible with non-zero size in guide');
        assert.ok(guiding.friendCenterX > hovering.friendCenterX + 5,
          `helicopter: .h-friend should move rightward during guide (hover=${hovering.friendCenterX}, guide=${guiding.friendCenterX})`);
        if (runDir) {
          await page.screenshot({ path: path.join(runDir, 'helicopter-guide.png') });
        }

        // Wait for home phase (~3s from guide start) and verify friend arrived near .h-home
        await page.waitForFunction(() => {
          const d = document.querySelector('#stage .drive.v-helicopter');
          return d && d.dataset.heli === 'home';
        }, null, { timeout: 5500 });
        await page.waitForTimeout(150);
        const atHome = await readHeli();
        assert.equal(atHome.phase, 'home', `helicopter: expected data-heli=home after guide, got ${atHome.phase}`);
        assert.equal(atHome.basketCount, 0, 'helicopter: .h-basket should not exist in home');
        assert.ok(atHome.altRaw !== '', 'helicopter: --alt should be maintained in home');
        assert.ok(atHome.homeRect && atHome.homeRect.width > 0 && atHome.homeRect.height > 0,
          'helicopter: .h-home rect missing in home phase');
        const movedDx = atHome.friendCenterX - hovering.friendCenterX;
        assert.ok(movedDx > Math.max(30, box.width * 0.12),
          `helicopter: .h-friend did not travel rightward enough (hover=${hovering.friendCenterX}, home=${atHome.friendCenterX}, dx=${movedDx.toFixed(1)})`);
        assert.ok(atHome.homeCenterX > hovering.friendCenterX,
          `helicopter: .h-home should be to the right of starting .h-friend (friend=${hovering.friendCenterX}, home=${atHome.homeCenterX})`);
        const distToHome = Math.abs(atHome.friendCenterX - atHome.homeCenterX);
        const maxNearDist = Math.max(atHome.homeRect.width * 1.15, atHome.friendRect.width * 1.25, box.width * 0.18);
        assert.ok(distToHome <= maxNearDist,
          `helicopter: .h-friend did not arrive near .h-home (friendX=${atHome.friendCenterX}, homeX=${atHome.homeCenterX}, dist=${distToHome.toFixed(1)}, max=${maxNearDist.toFixed(1)})`);
        if (runDir) {
          await page.screenshot({ path: path.join(runDir, 'helicopter-home.png') });
        }

        // ~1.6s after home -> return, then -> land
        await page.waitForFunction(() => {
          const d = document.querySelector('#stage .drive.v-helicopter');
          return d && d.dataset.heli === 'return';
        }, null, { timeout: 4000 });
        const returning = await readHeli();
        assert.equal(returning.phase, 'return', `helicopter: expected data-heli=return after home, got ${returning.phase}`);
        assert.equal(returning.basketCount, 0, 'helicopter: .h-basket should not exist in return');
        assert.ok(returning.altRaw !== '', 'helicopter: --alt should be maintained in return');

        await page.waitForFunction(() => {
          const d = document.querySelector('#stage .drive.v-helicopter');
          return d && d.dataset.heli === 'land';
        }, null, { timeout: 6000 });
        const landing = await readHeli();
        assert.equal(landing.phase, 'land', `helicopter: expected data-heli=land after return, got ${landing.phase}`);
        assert.equal(landing.basketCount, 0, 'helicopter: .h-basket should not exist in land');
        assert.ok(landing.altRaw !== '', 'helicopter: --alt should be maintained in land');
        return {hovering,guiding,atHome,returning,landing};
      };
      const checkFire = async () => {
        await stage('fire','hover',12000);
        assert.equal(await heli.locator('.h-friend:visible,.h-patient:visible,.h-home:visible').count(),0);
        await stage('fire','water',8500);
        await page.waitForTimeout(1300);
        await shot('water');
        await stage('fire','clear');
        await shot('clear');
      };
      const checkRescue = async () => {
        await stage('rescue','hover',12000);
        const bed = heli.locator('.h-patient .h-bed');
        assert.ok(await bed.evaluate(im => im.complete && im.naturalWidth && im._picture === 'air_patient'));
        // Let the camera settle and wait past the time the stretcher would take to board.
        await page.waitForTimeout(800);
        const initial = await bed.boundingBox();
        await page.waitForTimeout(2550);
        await shot('patient');
        const waiting = await bed.boundingBox();
        // Hover bobs the entire landscape by ±0.006 * 0.48 * window height.
        assert.ok(initial && waiting && Math.abs(initial.x-waiting.x) < 2 &&
          Math.abs(initial.width-waiting.width) < 2 && Math.abs(initial.y-waiting.y) < box.height*.006+1,
          `helicopter: the stretcher moved before boarding ${JSON.stringify({initial,waiting})}`);
        assert.equal(await heli.locator('.h-patient').evaluate(n=>getComputedStyle(n).opacity),'1');
        await page.touchscreen.tap(waiting.x + waiting.width/2, waiting.y + waiting.height/2);
        await stage('rescue','board');
        await page.waitForTimeout(2240);
        const stretcher = await bed.boundingBox();
        assert.ok(stretcher && stretcher.x >= box.x && stretcher.x + stretcher.width <= box.x + box.width);
        await stage('rescue','return');
        const passenger = heli.locator('.h-seat.aboard img');
        assert.equal(await passenger.getAttribute('src'),await bed.getAttribute('src'));
        await shot('aboard');
        await stage('rescue','land');
        await stage('rescue','unload');
        await heli.locator('.h-patient.well').waitFor();
        await page.waitForTimeout(400);
        await shot('recovered');
        assert.ok(await heli.locator('.h-wave').evaluate(im=>im.naturalWidth && getComputedStyle(im).opacity==='1'));
        assert.equal(await heli.locator('.h-seat.aboard').count(),0);
      };
      const checks = { light:checkLight, fire:checkFire, rescue:checkRescue };
      const result = {mode:'helicopter',lifted,atHigh,atLow,flown};
      for (let i=0; i<(review ? 3 : 1); i++) {
        Object.assign(result,await checks[flown[i]]());
        if (!review) break;
        await page.waitForFunction(() => document.querySelector('.v-helicopter[data-heli=pad]'),null,{timeout:19000});
        await launch(i===0);
      }
      if (review) {
        assert.deepEqual(flown.slice(0,3).sort(),missions);
        assert.notEqual(flown[2],flown[3]);
        await page.waitForFunction(()=>document.querySelector('.v-helicopter:is([data-heli=water],[data-heli=guide],[data-heli=board])'),null,{timeout:12500});
        await page.waitForTimeout(500);
        const runs = await heli.evaluate(d=>d.finishReview());
        assert.equal(runs.length,4);
        for (const {clips} of runs.slice(0,3)) {
          assert.equal(clips.length,lang==='both' ? 2 : 1,JSON.stringify(clips));
          assert.ok(clips[0].ms>=170 && clips.every(c=>c.ended && !c.stopped),JSON.stringify(clips));
        }
        assert.ok(runs[3].tapMs<180 && ['water','guide','board'].includes(runs[3].action));
        assert.deepEqual(runs[3].clips,[]);
        console.log('Helicopter playback',JSON.stringify(runs));
        console.log('Helicopter flights',flown.join(' -> '));
      }
      return result;
    };

    // A label and a transparent gutter both extend below the painted building.
    // Test the artwork during the whole approach, including its first visible frame.
    // A passenger and their kit share one square, from the kerb to the small mirror.
    const checkPatient = async (where, state, count, expected) => {
      const patient = page.locator(where + ' .patient.dressed');
      await patient.waitFor({ timeout: 3000 });
      if (count) await patient.locator('.dsickmark').nth(count - 1).waitFor({ timeout: 2000 });
      const data = await patient.evaluate(node => {
        const face = node.querySelector('.patient-pose');
        const rect = face.getBoundingClientRect();
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 100;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(face,0,0,100,100);
        const kit = [...node.querySelectorAll('.dsickmark')].map(im => {
          const x = parseFloat(im.style.left), y = parseFloat(im.style.top);
          const contact = ctx.getImageData(Math.round(x)-2,Math.round(y)-2,5,5).data;
          return { key:im._picture, x, y, w:parseFloat(im.style.width),
            attached:contact.some((a,i) => i%4 === 3 && a >= 128) };
        }).sort((a,b) => a.key.localeCompare(b.key));
        return { id:node.dataset.patient, pose:face._picture, width:rect.width, kit };
      });
      assert.ok(data.width > 0 && data.id, where + ' has no passenger');
      assert.equal(data.pose, state + '_' + data.id);
      assert.equal(data.kit.length, count);
      for (const part of data.kit) {
        assert.ok(part.attached && part.w > 12 && part.w < 38, where + ' detached ' + JSON.stringify(data));
      }
      if (expected) {
        assert.equal(data.id, expected.id, 'passenger changed at ' + where);
        if (count === 2) assert.deepEqual(data.kit, expected.kit, 'accessories shifted at ' + where);
      }
      return data;
    };

    const checkStation = async (vid, box, runDir) => {
      const hint = page.locator('.drive > .dtap');
      await hint.waitFor({ timeout: 15000 });
      const ambulance = vid === 'ambulance';
      const shot = async name => {
        if (runDir) await page.screenshot({path:path.join(runDir, vid + '-' + name + '.png')});
      };
      const passenger = ambulance && await checkPatient('.at-q_sick', 'ill', 2);
      if (ambulance) await shot('waiting');
      await page.touchscreen.tap(box.x + box.width * .45, box.y + box.height * .42);
      if (ambulance) {
        await checkPatient('.dpass.mirror', 'ill', 2, passenger);
        await shot('aboard');
        // Landscape exercises the four taps. Portrait waits for care at the hospital.
        if (box.width > box.height) {
          await page.locator('.v-ambulance:not(.stopped)').waitFor({timeout:6000});
          for (let step = 0; step < 4; ++step) {
            await page.touchscreen.tap(box.x + box.width * .37, box.y + box.height * .45);
            // Slow enough for the hospital to appear while the cot is still open.
            await page.waitForTimeout(step === 3 ? 280 : 1450);
            const state = step === 3 ? 'well' : 'ill';
            const view = await checkPatient('.vp-cot', state, step % 3, passenger);
            const mirror = await checkPatient('.dpass.mirror', state, step % 3, passenger);
            assert.deepEqual(view.kit, mirror.kit, 'mirror disagrees with treatment view');
            if (step >= 2) await shot('care-' + (step+1));
          }
        }
      }
      const station = page.locator('.drive .ddest.terminus > img.dpic');
      await station.waitFor({ state: 'attached', timeout: 25000 });
      const measured = station.evaluate(img => {
        const d = img.closest('.drive'), dest = img.parentElement;
        const ground = d.querySelector('.dground');
        const start = performance.now();
        let bottom, wall, minTire = Infinity, minWall = Infinity, frames = 0;
        return new Promise((resolve, reject) => {
          function track(now) {
            if (!img.isConnected || now - start > 8500) return reject(Error('station approach timed out'));
            if (img.naturalWidth && !bottom) {
              const canvas = document.createElement('canvas');
              const w = canvas.width = img.naturalWidth, h = canvas.height = img.naturalHeight;
              const ctx = canvas.getContext('2d');
              ctx.drawImage(img,0,0);
              const rgba = ctx.getImageData(0,0,w,h).data;
              for (let y = h - 1; y >= 0; --y) {
                let n = 0, sides = 0;
                for (let x = 0; x < w; x++) {
                  if (rgba[(w*y+x)*4+3] < 126) continue;
                  n++;
                  if (x < w*.26 || x > w*.74) sides++;
                }
                if (n >= 3 && !bottom) bottom = (y+1)/h;
                if (sides >= 3) { wall = (y+1)/h; break; }
              }
            }
            if (bottom && +getComputedStyle(dest).opacity > .025) {
              const b = img.getBoundingClientRect(), y = b.top - ground.getBoundingClientRect().top;
              minTire = Math.min(minTire, y + b.height*bottom);
              minWall = Math.min(minWall, y + b.height*wall);
              frames++;
              if (d.classList.contains('stopped')) return resolve({ frames, minTire, minWall });
            }
            requestAnimationFrame(track);
          }
          requestAnimationFrame(track);
        });
      });
      await page.waitForTimeout(670);
      if (runDir) await page.screenshot({path:path.join(runDir, vid + '-approach.png')});
      const result = await measured;
      assert.ok(result.frames >= 3 && result.minTire >= -1 && result.minWall >= -1,
        vid + ' is above the horizon ' + JSON.stringify(result));
      await page.waitForTimeout(380);
      if (runDir) await page.screenshot({path:path.join(runDir, vid + '-station.png')});
      if (ambulance) {
        if (box.width <= box.height) await checkPatient('.dpass.mirror', 'ill', 2, passenger);
        await page.touchscreen.tap(box.x + box.width * .45, box.y + box.height * .42);
        await page.locator('.at-q_hospital [data-care=well]').waitFor({timeout:3500});
        await checkPatient('.at-q_hospital', 'well', 0, passenger);
        await checkPatient('.dtally', 'well', 0, passenger);
        assert.equal(await page.locator('.dpass .patient, .vp-cot').count(), 0);
        await shot('recovered');
      }
      return { mode:'station', ...result };
    };

    const exerciseCockpitInput = async (vid, runDir, lang) => {
      const box = await page.locator('#stage .drive').boundingBox();
      assert.ok(box && box.width > 0 && box.height > 0, `${vid}: .drive has no boundingBox`);

      if (vid === 'boat') return exerciseBoatInput(box, runDir);
      if (process.env.STATION_REVIEW === '1' && ['police','fire','ambulance'].includes(vid)) {
        return checkStation(vid, box, runDir);
      }
      if (vid === 'airplane') return exerciseAirplaneInput(box, runDir);
      if (vid === 'helicopter') return exerciseHelicopterInput(box, runDir, lang);

      // Default vehicles (remaining 12): unconditional left/right steering check + vehicle-specific .vp element check
      const vpSel = VP_SELECTORS[vid] || null;
      const leftX = box.x + box.width * 0.22;
      const midY = box.y + box.height * 0.48;
      await page.mouse.move(leftX, midY);
      await page.mouse.down();
      await page.waitForTimeout(80);
      let vpCount = 0;
      if (vid === 'rocket') {
        assert.equal(await page.locator('.drive .vp-star').count(), 0, 'star on the launch pad');
      } else if (vpSel) {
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
      if (vid === 'rocket') {
        await page.locator('.drive.v-rocket:not(.aground)').waitFor({ timeout: 16000 });
        await page.touchscreen.tap(leftX, midY);
        vpCount = await page.locator('.drive .vp-star').count();
        assert.ok(vpCount > 0, 'rocket: no star after launch');
      }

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

    async function reviewCrossing(vid, animal, style, lang, runDir) {
      await page.evaluate(() => { window.spoken = []; window.waves = 0; window.cheers = []; });
      await page.locator('.drive.stopped .dfamily').waitFor({timeout:25000});
      const shot = async phase => {
        if (runDir) await page.screenshot({path:path.join(runDir, vid + '-' + phase + '.png')});
      };
      await shot('stop');
      await page.locator('.drive').dispatchEvent('pointerdown');
      const group = page.locator('.drive .dfamily.walk');
      await group.waitFor({timeout: 25000});
      const start = await group.boundingBox();
      const visuals = await group.locator('img').evaluateAll(async imgs => Promise.all(imgs.map(async im => {
        await im.decode();
        const css = getComputedStyle(im);
        return [im._picture, im.src.startsWith('data:image/svg+xml,') ? 'svg' : im.src.startsWith('blob:'), new DOMMatrix(css.transform === 'none' ? undefined : css.transform).a,
          css.scale, im.getBoundingClientRect().width, css.animationName];
      })));
      const names = animal === 'cow' ? Array(3).fill('cow') : animal === 'fish' ? Array(4).fill('fish') : ['duck','chick','chick','chick'];
      assert.deepEqual(visuals.map(row => row[0]), names);
      for (const [name, blob, sx, scale, width, animation] of visuals) {
        assert.equal(animation,animal === 'fish' ? 'dswim' : 'dwaddle');
        assert.equal(blob, animal === 'fish' && style === 'ink' ? 'svg' : true);
        assert.ok(width > 0 && scale === 'none', JSON.stringify(visuals));
        assert.equal(sx, name === 'duck' || name === 'fish' ? 1 : -1, name);
      }
      if (animal !== 'cow') assert.ok(visuals[0][4] > visuals[1][4] * 1.4);
      if (animal === 'fish') {
        const ko = '물고기 가족이 헤엄쳐 가요. 기다려요!', en = "A fish family is swimming by. Let's wait!";
        assert.equal(await page.locator('.drive .dsay').textContent(), lang === 'both' ? ko+'\n'+en : lang === 'en' ? en : ko);
      }
      const checkTrees = async () => {
        if (animal !== 'cow') return;
        const overlaps = await group.evaluate(el => {
          const r = el.getBoundingClientRect();
          return [...document.querySelectorAll('.drive img.dthing')].filter(im => {
            if (!['d_tree','d_pine'].includes(im._picture) || +getComputedStyle(im).opacity < .05) return false;
            const b = im.getBoundingClientRect();
            return Math.max(0,b.left,r.left) < Math.min(innerWidth,b.right,r.right) &&
              Math.max(b.top,r.top) < Math.min(b.bottom,r.bottom);
          }).map(im => im._picture);
        });
        assert.deepEqual(overlaps, []);
      };
      await page.waitForTimeout(480);
      await checkTrees();
      await shot('enter');
      await page.waitForTimeout(570);
      await checkTrees();
      const mid = await group.boundingBox();
      assert.ok(mid.x < start.x - 10 && mid.x + mid.width > 0);
      const caption = await page.locator('.drive .dsay:not(.signal)').boundingBox();
      const cockpit = await page.locator('.drive').boundingBox();
      const height = (mid.y - cockpit.y) / cockpit.height;
      assert.ok(mid.y >= caption.y + caption.height && height > 0, JSON.stringify({mid,caption,animal}));
      if (animal === 'fish') assert.ok(height > .32 && height < .65, 'fish above water or behind helm ' + height);
      assert.equal(await group.evaluate(el => getComputedStyle(el.parentElement).zIndex), '20000');
      if (runDir) await page.screenshot({path:path.join(runDir, vid + '-cross.png')});
      await page.waitForTimeout(750);
      const end = await group.boundingBox();
      assert.ok(end.x < mid.x - 10);
      await checkTrees();
      await shot('exit');
      const score = page.locator('.drive .dtally img').last();
      await score.waitFor({timeout:5000});
      assert.equal(await score.evaluate(im => im._picture), animal);
      assert.equal(await score.evaluate(im => getComputedStyle(im).transform), 'none');
      assert.equal(await page.locator('.drive img.face-left:not(.dfamily img)').count(),0);
      if (animal === 'fish') {
        assert.deepEqual(await page.evaluate(()=>window.cheers),['💛','✨','🐟']);
        assert.equal(await page.evaluate(()=>window.waves),6);
      }
      const key = {cow:'m_cows',duck:'m_ducks',fish:'m_swim'}[animal];
      const expected = (lang==='both'?['ko','en']:[lang]).flatMap(l=>{
        const url='assets/tts/'+l+'/'+key+'.mp3'; return ['start '+url,'end '+url];
      });
      await page.waitForFunction(() => window.spoken.some(e=>e.includes('/m_duckssafe.mp3')),null,{timeout:10000});
      const events = await page.evaluate(()=>window.spoken);
      assert.deepEqual(events.filter(e=>e.endsWith('/'+key+'.mp3')),expected);
      assert.ok(events.indexOf(expected.at(-1)) < events.findIndex(e=>e.includes('/m_duckssafe.mp3')));
      await page.locator('.drive.stopped').waitFor({state:'detached',timeout:15000});
      await page.waitForTimeout(450);
      await shot('depart');
      const x = [start, mid, end].map(r => Math.round(r.x));
      console.log(activeContext, animal, x, visuals.map(row => row[2]));
      return {x,visuals,events,mid,caption,height};
    }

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

            const sirenGain = { police: .41, fire: .52, ambulance: .60 }[vid];
            const intermittent = ['car', 'taxi', 'boat', 'bicycle'].includes(vid);
            if (sirenGain || intermittent) {
              await page.waitForFunction(level => [...rideSounds].some(e =>
                Math.abs(e.gain.value - level) < .005), sirenGain || .60, { timeout: 4300 });
              const sound = await page.evaluate(() => [...rideSounds].map(({source, gain, time}) => ({
                loop: source.loop, start: source.loopStart, end: source.loopEnd,
                duration: source.buffer.duration, gain: gain.value, time
              })));
              assert.equal(sound.length, 1, vid + ' duplicate drive sound');
              assert.equal(sound[0].loop, !!sirenGain, vid);
              if (sirenGain) {
                const { start, end, duration } = sound[0];
                if (vid === 'police') {
                  assert.ok(Math.abs(duration - 4.5) < .01);
                  assert.equal(start, 3606 / 44100);
                  assert.equal(end, 144820 / 44100);
                }
                assert.ok(start > 0 && end > start + 1 && end < duration, vid + ' invalid loop');
              }
              console.log(vid, 'drive sound', JSON.stringify(sound[0]));
            }
            const layout = await verifyCockpitLayout(vid, vp);

            let shotPath = null;
            if (runDir) {
              shotPath = path.join(runDir, `${vid}.png`);
              await page.screenshot({ path: shotPath });
            }

            const crossing = ({tractor:'cow', train:'cow', boat:'fish', car:'duck'})[vid];
            const inputResult = process.env.CROSS_REVIEW && crossing
              ? await reviewCrossing(vid, crossing, style, lang, runDir)
              : await exerciseCockpitInput(vid, runDir, lang);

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
            await page.waitForFunction(() => rideSounds.size === 0, null, { timeout: 750 });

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
