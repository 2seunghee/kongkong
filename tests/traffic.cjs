// Browser regression check for road traffic lights, oncoming/crossing vehicles,
// lane & verge motion sync, and boat dolphin surface floating.
// Run from site/ (or repo root) with Chrome and Playwright. No network needed.
// Example:
//   PLAYWRIGHT_MODULE=/path/to/playwright node tests/traffic.cjs --style both --orient portrait
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');

const SITE_DIR = path.resolve(__dirname, '..');

function printHelp() {
  console.log([
    'Usage: node tests/traffic.cjs [options]',
    '',
    'Options (or env vars):',
    '  --style <ink|water|both>           Art style (env: ART_STYLE or STYLE, default: ink)',
    '  --orient <portrait|landscape|both> Orientation (env: ORIENT, default: portrait)',
    '  --out <dir>                        Optional screenshot/report dir outside site/ (env: OUT_DIR)',
    '  --no-shots                         Skip saving PNG captures (env: NO_SHOTS=1)',
    '  --help                             Show this help'
  ].join('\n'));
}

function parseArgs(argv) {
  const opts = {
    style: process.env.ART_STYLE || process.env.STYLE || 'ink',
    orient: process.env.ORIENT || 'portrait',
    out: process.env.OUT_DIR || '',
    noShots: process.env.NO_SHOTS === '1' || process.env.NO_SHOTS === 'true'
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
    else if (a === '--out') opts.out = next();
    else if (a.startsWith('--out=')) opts.out = a.slice(6);
    else if (a === '--no-shots') opts.noShots = true;
    else throw new Error('Unknown argument: ' + a);
  }
  return opts;
}

function expandStyles(val) {
  const v = val.toLowerCase();
  if (v === 'both' || v === 'all') return ['ink', 'water'];
  if (v === 'ink' || v === 'water') return [v];
  throw new Error('Invalid --style: ' + val);
}

function expandViewports(val) {
  const v = val.toLowerCase();
  if (v === 'both' || v === 'all') {
    return [
      { name: 'portrait', width: 390, height: 844 },
      { name: 'landscape', width: 844, height: 390 }
    ];
  }
  if (v === 'portrait') return [{ name: 'portrait', width: 390, height: 844 }];
  if (v === 'landscape') return [{ name: 'landscape', width: 844, height: 390 }];
  throw new Error('Invalid --orient: ' + val);
}

function resolveOutDir(rawOut) {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const dir = rawOut ? path.resolve(rawOut) : path.join(os.tmpdir(), 'kongkong-traffic-' + stamp);
  const rel = path.relative(SITE_DIR, dir);
  if (!rel.startsWith('..') && !path.isAbsolute(rel)) {
    throw new Error('Output directory must be outside site/: ' + dir);
  }
  return dir;
}

function parseScaleX(scaleStr, matrixStr) {
  if (scaleStr && scaleStr !== 'none') {
    const first = parseFloat(scaleStr.trim().split(/\s+/)[0]);
    if (Number.isFinite(first)) return first;
  }
  if (matrixStr && matrixStr.startsWith('matrix(')) {
    const a = parseFloat(matrixStr.slice(7).split(',')[0]);
    if (Number.isFinite(a)) return a;
  }
  return 1;
}

function parseTranslateY(tr) {
  if (!tr || tr === 'none') return 0;
  const m = /translateY\((-?[\d.]+)px\)/.exec(tr);
  if (m) return parseFloat(m[1]);
  if (tr.startsWith('matrix(')) {
    const parts = tr.slice(7, -1).split(',').map(Number);
    if (parts.length === 6 && Number.isFinite(parts[5])) return parts[5];
  }
  return 0;
}

(async () => {
  const opts = parseArgs(process.argv.slice(2));
  const styles = expandStyles(opts.style);
  const viewports = expandViewports(opts.orient);
  const outDir = opts.noShots ? null : resolveOutDir(opts.out);
  if (outDir) fs.mkdirSync(outDir, { recursive: true });

  const browser = await chromium.launch({
    channel: 'chrome',
    args: ['--mute-audio', '--autoplay-policy=no-user-gesture-required']
  });

  const allErrors = [];
  const summary = { styles, viewports, outDir, runs: [] };

  try {
    const page = await browser.newPage({
      viewport: { width: viewports[0].width, height: viewports[0].height },
      hasTouch: true,
      serviceWorkers: 'block'
    });
    page.setDefaultTimeout(12000);
    const cdp = await page.context().newCDPSession(page);

    let activeCtx = 'boot';
    const blockedExternal = new Set();
    page.on('pageerror', err => {
      const msg = `[pageerror:${activeCtx}] ${err.message}`;
      allErrors.push(msg);
      console.error(msg);
    });
    page.on('console', m => {
      if (m.type() === 'error') {
        const loc = m.location() ? m.location().url : '';
        if (m.text() === 'Failed to load resource: net::ERR_FAILED' && loc && blockedExternal.has(loc)) return;
        const msg = `[console.error:${activeCtx}] ${m.text()}`;
        allErrors.push(msg);
        console.error(msg);
      }
    });

    await page.route('**/*', route => {
      const reqUrl = route.request().url();
      const u = new URL(reqUrl);
      if (u.hostname !== 'test.local') {
        blockedExternal.add(reqUrl);
        return route.abort();
      }
      const rel = u.pathname === '/' ? 'index.html' : decodeURIComponent(u.pathname).replace(/^\/+/, '');
      const fp = path.resolve(SITE_DIR, rel);
      const chk = path.relative(SITE_DIR, fp);
      if (chk.startsWith('..') || path.isAbsolute(chk) || !fs.existsSync(fp)) {
        allErrors.push(`[missing:${activeCtx}] ${rel}`);
        return route.abort();
      }
      if (route.request().method() === 'HEAD') {
        return route.fulfill({ headers: { 'content-length': String(fs.statSync(fp).size) } });
      }
      return route.fulfill({ path: fp });
    });

    await page.goto('https://test.local/', { waitUntil: 'domcontentloaded' });
    await page.locator('#menu').waitFor();

    const unlockParent = async () => {
      const lock = page.locator('#parent-lock');
      if (await lock.isVisible()) await lock.click({ delay: 950 });
    };
    const setUnlimited = async () => {
      await unlockParent();
      if (await page.locator('#timer-0').count()) await page.locator('#timer-0').click();
    };
    const chooseStyle = async style => {
      await unlockParent();
      const btn = page.locator('#art-seg button[data-art="' + style + '"]');
      await btn.click();
      assert.equal(await page.locator('html').getAttribute('data-art'), style);
    };
    const leaveToMenu = async () => {
      const r = await page.locator('#home').boundingBox();
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: [{ x: r.x + r.width / 2, y: r.y + r.height / 2 }]
      });
      await page.waitForTimeout(940);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await page.locator('#menu').waitFor();
      assert.equal(await page.locator('#stage > *').count(), 0, 'Stage not cleared');
    };
    const enterVehicle = async vid => {
      for (let t = 0; t < 60; t++) {
        await page.locator('#tile-vehicles').click();
        await page.locator('#stage .card').first().waitFor();
        const idx = await page.locator('#stage .card').evaluateAll((nodes, id) => {
          return nodes.findIndex(n => n._v && n._v.id === id);
        }, vid);
        if (idx >= 0) {
          const cr = await page.locator('#stage .card').nth(idx).boundingBox();
          await page.touchscreen.tap(cr.x + cr.width / 2, cr.y + cr.height / 2);
          await page.locator('#stage .shout').waitFor();
          await page.locator('#stage .shout').dispatchEvent('pointerdown');
          await page.locator('#stage .drive.v-' + vid).waitFor();
          return;
        }
        await page.locator('#home').press('Enter');
        await page.locator('#menu').waitFor();
      }
      throw new Error('Could not find vehicle card: ' + vid);
    };

    // 1) Road check: lane stability, verge motion sync, oncoming car direction/position, red-light crosser direction & sprite facing
    const checkRoadTraffic = async (style, vp, runDir) => {
      activeCtx = `${style}-${vp.name}:car`;
      await enterVehicle('car');

      // Sample every rendered frame, including the first reveal. Measure from
      // the horizon so the shared camera bob cannot masquerade as reversing.
      await page.locator('.drive .dobjs').evaluate((world, art) => {
        const tracks = new Map();
        world.approaches = tracks;
        // Measure the bottom of the ink, not the transparent edge of a sprite.
        const margin = art === 'ink'
          ? { d_tree:14/320, d_pine:10/320, d_house:11/320 }
          : { d_tree:22/288, d_pine:22/288, d_house:22/288 };
        world.scenery = new Map();
        function sample() {
          if (!world.isConnected) return;
          const origin = world.getBoundingClientRect();
          for (const img of world.querySelectorAll('img.dthing')) {
            if (margin[img._picture] && img.style.transform) {
              const pic = img._picture, box = img.getBoundingClientRect();
              if (!world.scenery.has(img)) world.scenery.set(img, {pic, points:[], cut:false});
              const track = world.scenery.get(img);
              if (getComputedStyle(img).clipPath !== 'none' || img.style.transform.includes('translateY(')) track.cut = true;
              track.points.push({foot:box.bottom-origin.top-box.height*margin[pic], width:box.width, opacity:+img.style.opacity});
            }
            if (!img._picture?.startsWith('d_on_')) continue;
            if (!tracks.has(img)) tracks.set(img, {pic: img._picture, points: [], lifted: false});
            const track = tracks.get(img);
            if (img.style.clipPath || img.style.transform.includes('translateY(')) track.lifted = true;
            const box = img.getBoundingClientRect();
            track.points.push({y: box.bottom - origin.top, width: box.width, x: box.left + box.width / 2 - origin.left - origin.width / 2});
          }
          requestAnimationFrame(sample);
        }
        sample();
      }, style);

      const frames = [];
      let shotDriving = false, shotRed = false, shotCrosser = false, shotOncoming = false;
      const t0 = Date.now();

      while (Date.now() - t0 < 28000) {
        // Dismiss road errand waitTaps so red light and oncoming traffic are observed reliably
        const dtap = page.locator('#stage .drive .dtap');
        if (await dtap.isVisible()) {
          const b = await page.locator('#stage .drive').boundingBox();
          await page.touchscreen.tap(b.x + b.width * 0.5, b.y + b.height * 0.5);
        }

        const f = await page.evaluate(() => {
          const d = document.querySelector('#stage .drive.v-car');
          if (!d) return null;
          const driveR = d.getBoundingClientRect();
          const tin = d.querySelector('.dtex.main .dtexin');
          const verge = d.querySelector('.dtex.side .dtexin');
          const tinCs = tin ? getComputedStyle(tin) : null;
          const lamp = d.querySelector('.dlamp');
          const cross = d.querySelector('.dcross');
          const zebra = d.querySelector('.dzebra');
          const oncoming = [...d.querySelectorAll('.dthing')].filter(el => (el._picture || '').startsWith('d_on_')).map(el => {
            const r = el.getBoundingClientRect();
            const m = /scale\((-?[\d.]+),\s*([\d.]+)\)/.exec(el.style.transform || '');
            return {
              pic: el._picture,
              cx: +(r.left + r.width / 2).toFixed(1),
              bottom: +r.bottom.toFixed(1),
              w: +r.width.toFixed(1),
              scale: m ? +parseFloat(m[2]).toFixed(3) : 1,
              rising: (el.style.transform || '').includes('translateY(')
            };
          });
          const crossers = [...d.querySelectorAll('.dcrosser')].map(el => {
            const r = el.getBoundingClientRect();
            const cs = getComputedStyle(el);
            return {
              vehicle: el.dataset.vehicle || el._picture || '',
              src: el.getAttribute('src') || '',
              cx: +(r.left + r.width / 2).toFixed(1),
              left: +r.left.toFixed(1),
              top: +r.top.toFixed(1),
              bottom: +r.bottom.toFixed(1),
              w: +r.width.toFixed(1),
              inlineScale: el.style.scale || '',
              computedScale: cs.scale || '',
              computedTransform: cs.transform || ''
            };
          });
          const roadside = [...d.querySelectorAll('.dthing')]
            .filter(el => el._picture === 'd_tree' || el._picture === 'd_pine' || el._picture === 'd_house')
            .slice(0, 4)
            .map(el => {
              const r = el.getBoundingClientRect();
              return { pic: el._picture, bottom: +r.bottom.toFixed(1), cx: +(r.left + r.width / 2).toFixed(1) };
            });

          return {
            driveMidX: +(driveR.left + driveR.width / 2).toFixed(1),
            stopped: d.classList.contains('stopped'),
            tinAnimName: tinCs ? tinCs.animationName : '',
            tinTransform: tinCs ? tinCs.transform : '',
            vergeTransform: verge ? verge.style.transform : '',
            lampCls: lamp ? lamp.className : '',
            crossRect: cross ? { top: +cross.getBoundingClientRect().top.toFixed(1), bottom: +cross.getBoundingClientRect().bottom.toFixed(1) } : null,
            zebraCount: zebra ? zebra.querySelectorAll('i').length : 0,
            oncoming,
            crossers,
            roadside
          };
        });

        if (f) {
          frames.push({ ms: Date.now() - t0, ...f });
          if (runDir && !shotDriving && !f.stopped && frames.length >= 4) {
            shotDriving = true;
            await page.screenshot({ path: path.join(runDir, 'road-driving.png') });
          }
          if (runDir && !shotOncoming && f.oncoming.length) {
            shotOncoming = true;
            await page.screenshot({ path: path.join(runDir, 'road-oncoming.png') });
          }
          if (runDir && !shotRed && f.stopped && f.lampCls.includes('red')) {
            shotRed = true;
            await page.screenshot({ path: path.join(runDir, 'road-red.png') });
          }
          if (runDir && !shotCrosser && f.crossers.length) {
            shotCrosser = true;
            await page.screenshot({ path: path.join(runDir, 'road-crosser.png') });
          }

          const hasCrosserTrack = frames.filter(x => x.crossers.length > 0).length >= 3;
          const hasOncomingTrack = frames.filter(x => x.oncoming.length > 0).length >= 3;
          const hasGreenAfterRed = frames.some(x => x.lampCls.includes('green'));
          if (hasCrosserTrack && hasOncomingTrack && hasGreenAfterRed) break;
        }
        await page.waitForTimeout(160);
      }

      // Check A: Road lane surface stays stationary (no sliding dashes/texture on the lane itself)
      const tinAnimNames = new Set(frames.map(f => f.tinAnimName));
      assert.deepEqual([...tinAnimNames], ['none'], `${activeCtx}: expected .dtex.main .dtexin animationName=none, got ${[...tinAnimNames]}`);
      const tinTransforms = new Set(frames.map(f => f.tinTransform));
      assert.equal(tinTransforms.size, 1, `${activeCtx}: road lane surface transform drifted: ${[...tinTransforms]}`);

      // Check B: Verge travels during driving and stops cleanly at red light
      const drivingVergeY = frames.filter(f => !f.stopped).map(f => parseTranslateY(f.vergeTransform));
      assert.ok(drivingVergeY.length >= 4, `${activeCtx}: too few driving frames`);
      const vergeMoved = drivingVergeY.some((y, i) => i > 0 && Math.abs(y - drivingVergeY[i - 1]) > 0.5);
      assert.equal(vergeMoved, true, `${activeCtx}: verge did not move while driving`);

      const redStopped = frames.filter(f => f.stopped && f.lampCls.includes('red'));
      assert.ok(redStopped.length >= 5, `${activeCtx}: did not capture enough red-light stopped frames (${redStopped.length})`);
      // Wait past braking ramp (~first 4 frames of redStopped) -> verge & crossRect must settle still
      const settledRed = redStopped.slice(4);
      if (settledRed.length >= 3) {
        const vMin = Math.min(...settledRed.map(f => parseTranslateY(f.vergeTransform)));
        const vMax = Math.max(...settledRed.map(f => parseTranslateY(f.vergeTransform)));
        assert.ok(vMax - vMin <= 1.5, `${activeCtx}: verge kept moving while stopped at red light (${vMin}..${vMax})`);
        const cTops = settledRed.filter(f => f.crossRect).map(f => f.crossRect.top);
        assert.ok(Math.max(...cTops) - Math.min(...cTops) <= 1.5, `${activeCtx}: crossing drifted while stopped (${cTops.join(',')})`);
      }

      // Check C: Zebra stripes rendered
      const maxZebra = Math.max(...frames.map(f => f.zebraCount));
      assert.ok(maxZebra >= 7, `${activeCtx}: expected explicit zebra stripes, got ${maxZebra}`);

      // Check D: track each car separately, even when two use the same artwork.
      const onFrames = frames.filter(f => f.oncoming.length > 0);
      const tracks = await page.locator('.drive .dobjs').evaluate(world => [...world.approaches.values()]);
      assert.ok(tracks.some(t => t.points.length >= 3), `${activeCtx}: no approaching vehicle`);
      for (const {pic, points, lifted} of tracks) {
        assert.equal(lifted, false, `${activeCtx}: ${pic} used a clipped or lifted entrance`);
        let front = -Infinity, widest = 0;
        for (const {x, y, width} of points) {
          assert.ok(x < 0, `${activeCtx}: ${pic} on wrong side of road`);
          assert.ok(y >= front - .5, `${activeCtx}: ${pic} reversed relative to horizon (${front} -> ${y})`);
          assert.ok(width >= widest - .5, `${activeCtx}: ${pic} shrank (${widest} -> ${width})`);
          front = Math.max(front, y);
          widest = Math.max(widest, width);
        }
      }

      // A new tree or house should grow from a distant, complete silhouette.
      // Exclude the already populated foreground from the entrance count.
      const scenery = await page.locator('.drive .dobjs').evaluate(world => [...world.scenery.values()]);
      let arrivals = 0;
      for (const {pic, points, cut} of scenery) {
        assert.equal(cut, false, `${activeCtx}: ${pic} rose through the ground`);
        let floor = 0, widest = 0;
        for (const {foot, width} of points) {
          assert.ok(foot >= floor - .5, `${activeCtx}: ${pic} foot lifted (${floor} -> ${foot})`);
          assert.ok(width >= widest - .5, `${activeCtx}: ${pic} got smaller on approach`);
          floor = Math.max(floor, foot);
          widest = Math.max(widest, width);
        }
        const first = points[0], clear = points.find(p => p.opacity >= .96);
        if (first.opacity < .25 && clear) {
          assert.ok(clear.width > first.width * 1.5, `${activeCtx}: ${pic} appeared at full size`);
          arrivals++;
        }
      }
      assert.ok(arrivals > 0, `${activeCtx}: no distant scenery tracked through approach`);

      // Check E: Red-light crossing vehicle (.dcrosser) moves right -> left and faces its direction of travel (never reverses!)
      const crossFrames = frames.filter(f => f.crossers.length > 0);
      assert.ok(crossFrames.length >= 2, `${activeCtx}: .dcrosser did not appear during red light`);
      const cxs = crossFrames.map(f => f.crossers[0].cx);
      assert.ok(cxs[cxs.length - 1] < cxs[0] - 20, `${activeCtx}: .dcrosser did not travel right-to-left (cx=${cxs.join(' -> ')})`);
      for (let i = 1; i < cxs.length; i++) {
        assert.ok(cxs[i] <= cxs[i - 1] + 2, `${activeCtx}: .dcrosser reversed direction (cx=${cxs.join(' -> ')})`);
      }
      const sampleCrosser = crossFrames[Math.floor(crossFrames.length / 2)].crossers[0];
      const sx = parseScaleX(sampleCrosser.inlineScale || sampleCrosser.computedScale, sampleCrosser.computedTransform);
      const isRightFacingInk = style === 'ink' && (sampleCrosser.vehicle === 'taxi' || sampleCrosser.vehicle === 'truck') && !sampleCrosser.src.includes('assets/c_v_');
      const expectedSign = isRightFacingInk ? -1 : 1;
      assert.equal(Math.sign(sx), expectedSign,
        `${activeCtx}: .dcrosser (${sampleCrosser.vehicle}, style=${style}) facing mismatch: scaleX=${sx}, expected sign=${expectedSign}`);

      await leaveToMenu();
      return {
        oncomingFrames: onFrames.length,
        approachFrames: tracks.map(t => t.points.length),
        sceneryApproaches: arrivals,
        redStoppedFrames: redStopped.length,
        crosserFrames: crossFrames.length,
        crosserVehicle: sampleCrosser.vehicle,
        crosserScaleX: sx,
        crosserCxPath: [cxs[0], cxs[cxs.length - 1]]
      };
    };

    // 2) Boat check: consecutive-frame dolphin surface-floating regression check
    const checkBoatDolphin = async (style, vp, runDir) => {
      activeCtx = `${style}-${vp.name}:boat`;
      await enterVehicle('boat');

      const frames = [];
      let floatingStreak = 0;
      let maxFloatingStreak = 0;
      let staticDolphinSeen = 0;

      // Observe 14 consecutive frames (~2.8s) of normal sailing
      for (let i = 0; i < 14; i++) {
        const f = await page.evaluate(() => {
          const d = document.querySelector('#stage .drive.v-boat');
          if (!d) return null;
          const g = d.querySelector('.dground').getBoundingClientRect();
          const staticDolphins = [...d.querySelectorAll('.dthing')].filter(el =>
            el.dataset.sea === 'd_dolphin' || el._picture === 'dolphin' || el._picture === 'd_dolphin'
          ).map(el => {
            const r = el.getBoundingClientRect();
            const abovePx = Math.max(0, Math.min(r.bottom, g.top) - r.top);
            return {
              top: +r.top.toFixed(1),
              bottom: +r.bottom.toFixed(1),
              h: +r.height.toFixed(1),
              aboveRatio: r.height > 0 ? +(abovePx / r.height).toFixed(2) : 0,
              clip: el.style.clipPath || ''
            };
          });
          return {
            horizonY: +g.top.toFixed(1),
            stopped: d.classList.contains('stopped'),
            staticDolphins,
            jumpCount: d.querySelectorAll('.sea-jump').length
          };
        });
        if (f) {
          frames.push({ i, ...f });
          staticDolphinSeen += f.staticDolphins.length;
          const hasFloating = f.staticDolphins.some(dl => dl.aboveRatio > 0.15 || !dl.clip);
          floatingStreak = hasFloating ? floatingStreak + 1 : 0;
          maxFloatingStreak = Math.max(maxFloatingStreak, floatingStreak);
        }
        if (runDir && (i === 2 || i === 8)) {
          await page.screenshot({ path: path.join(runDir, `boat-sail-${i}.png`) });
        }
        await page.waitForTimeout(200);
      }

      // Regression assertions:
      // 1) No static gliding d_dolphin .dthing lingering above the sea surface across consecutive frames
      assert.equal(staticDolphinSeen, 0, `${activeCtx}: static d_dolphin .dthing appeared on sea surface (${staticDolphinSeen} frame-hits, maxStreak=${maxFloatingStreak})`);
      assert.ok(maxFloatingStreak < 3, `${activeCtx}: dolphin lingered above water for ${maxFloatingStreak} consecutive frames`);

      // Let the automatic leap finish, then test a tap on a fresh voyage.
      // Otherwise the previous jump can satisfy both touch assertions.
      const jumper = page.locator('.drive .sea-dive img');
      if (!frames.some(frame => frame.jumpCount)) await jumper.waitFor({state: 'attached', timeout: 1700});
      await jumper.waitFor({state: 'detached', timeout: 1800});
      await leaveToMenu();
      await enterVehicle('boat');
      await page.waitForTimeout(550);
      const box = await page.locator('#stage .drive.v-boat').boundingBox();
      const wheelBox = await page.locator('#stage .drive.v-boat .dwheel').boundingBox();
      const tapY = Math.max(box.y + box.height * 0.40, Math.min(box.y + box.height * 0.56, wheelBox ? wheelBox.y - 16 : box.y + box.height * 0.52));
      const tapX = await page.locator('.drive').evaluate((drive, y) => {
        const r = drive.getBoundingClientRect();
        const objects = [...drive.querySelectorAll('[data-sea]')].map(el => el.getBoundingClientRect());
        return [.35,.45,.55,.65,.25,.75].map(t => r.left + t*r.width).find(x =>
          objects.every(b => x < b.left-20 || x > b.right+20 || y < b.top-20 || y > b.bottom+20));
      }, tapY);
      assert.ok(Number.isFinite(tapX), 'No open water to tap');
      await page.touchscreen.tap(tapX, tapY);
      await jumper.waitFor({state:'attached', timeout:800});
      await page.locator('#stage .drive.v-boat .sea-ring').first().waitFor({ timeout: 2500 });
      const jumpSeen = await jumper.count();
      assert.equal(jumpSeen, 1, 'Expected exactly one dolphin from the tap');
      if (runDir) {
        await page.screenshot({ path: path.join(runDir, 'boat-tap-jump.png') });
      }
      // Check after the 1200ms jump, before the first automatic leap.
      await page.waitForTimeout(1450);
      const jumpAfter = await jumper.count();
      assert.equal(jumpAfter, 0, `${activeCtx}: transient .sea-jump remained in DOM after 1.45s (${jumpAfter})`);

      await leaveToMenu();
      return {
        framesChecked: frames.length,
        staticDolphinSeen,
        maxFloatingStreak,
        tapJumpSeen: jumpSeen,
        tapJumpRemainingAfter: jumpAfter
      };
    };

    await setUnlimited();

    for (const style of styles) {
      for (const vp of viewports) {
        const key = `${style}-${vp.name}`;
        const runDir = outDir ? path.join(outDir, key) : null;
        if (runDir) fs.mkdirSync(runDir, { recursive: true });
        await page.setViewportSize({ width: vp.width, height: vp.height });
        await chooseStyle(style);

        const road = await checkRoadTraffic(style, vp, runDir);
        const boat = await checkBoatDolphin(style, vp, runDir);

        summary.runs.push({ key, style, viewport: vp, road, boat });
        console.log(`OK ${key} road(on=${road.oncomingFrames}, red=${road.redStoppedFrames}, cross=${road.crosserVehicle}@sx=${road.crosserScaleX}) boat(staticDolphin=${boat.staticDolphinSeen}, jump=${boat.tapJumpSeen}->${boat.tapJumpRemainingAfter})`);
      }
    }

    if (outDir) {
      fs.writeFileSync(path.join(outDir, 'summary.json'), JSON.stringify({ ...summary, errors: allErrors }, null, 2));
    }

    assert.deepEqual(allErrors, [], 'Errors detected:\n' + allErrors.join('\n'));
    console.log(`PASS traffic runs=${summary.runs.length}${outDir ? ' out=' + outDir : ''}`);
  } finally {
    await browser.close();
  }
})();
