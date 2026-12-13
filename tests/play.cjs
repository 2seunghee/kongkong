// Run from site/ with Playwright and Chrome. No network or microphone needed.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const fs = require('node:fs');
const assert = require('node:assert/strict');

(async () => {
  const b = await chromium.launch({channel: 'chrome', args: ['--mute-audio', '--autoplay-policy=no-user-gesture-required']});
  const errors = [];
  try {
    const p = await b.newPage({viewport: {width: 360, height: 740}, hasTouch: true, serviceWorkers: 'block'});
    p.setDefaultTimeout(6000);
    const cdp = await p.context().newCDPSession(p);
    p.on('pageerror', e => { errors.push(e.message); console.log(e.stack); });
    await p.route('**/*', r => {
      const u = new URL(r.request().url());
      if (u.hostname !== 'test.local') return r.abort();
      const path = u.pathname === '/' ? 'index.html' : '.' + decodeURIComponent(u.pathname);
      if (!fs.existsSync(path)) { errors.push(path); return r.abort(); }
      if (r.request().method() === 'HEAD') return r.fulfill({headers: {'content-length': String(fs.statSync(path).size)}});
      return r.fulfill({path});
    });
    await p.goto('https://test.local/', {waitUntil: 'domcontentloaded'});
    const ids = await p.locator('.tile').evaluateAll(a => a.map(e => e.id.slice(5)));
    assert.equal(ids.length, 13);
    assert.equal(await p.locator('.tile .story').count(), ids.length);
    const sheets = fs.readdirSync('assets').filter(x => /^story_.*\.webp$/.test(x));
    assert.equal(sheets.length, 5);
    for (const file of sheets) {
      const size = await p.evaluate(async name => {
        const image = new Image();
        image.src = 'assets/' + name;
        await image.decode();
        return [image.naturalWidth, image.naturalHeight];
      }, file);
      assert.equal(size[0], size[1]);
      assert.ok(size[0] >= 1024 && size[0] % 4 === 0, file);
    }
    const art = () => p.locator('html').getAttribute('data-art');
    const choose = async style => {
      const lock = p.locator('#parent-lock');
      if (await lock.isVisible()) await lock.click({delay: 950});
      const btn = p.locator('#art-seg button[data-art="' + style + '"]');
      await btn.click();
      assert.equal(await art(), style);
      assert.equal(await btn.getAttribute('aria-pressed'), 'true');
      const atlas = await p.locator('.tile .story').first().evaluate(el => el.style.backgroundImage);
      assert.ok(atlas.includes(style === 'ink' ? 'ink_atlas' : 'story_atlas'), atlas);
    };
    assert.equal(await art(), 'ink');
    await choose('water');
    await p.reload({waitUntil:'domcontentloaded'});
    assert.equal(await art(), 'water');
    const selectors = {xmas: '.card', birthday: '.candle', family: '.card', body: '.nkid',
      animals: '.card', vehicles: '.card', balloons: '.balloon', peekaboo: '.scratch', drawing: 'canvas',
      shapes: '.piece', routine: '.petnav.next', peel: '.gcard', songs: '.card:visible'};
    const pressHome = async ms => {
      const r = await p.locator('#home').boundingBox();
      await cdp.send('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: [{x:r.x+r.width/2,y:r.y+r.height/2}]});
      await p.waitForTimeout(ms);
      await cdp.send('Input.dispatchTouchEvent', {type:'touchEnd',touchPoints:[]});
    };
    const visible = sel => p.locator(sel).isVisible();
    let count = 0;
    for (let run = 0; run < +(process.env.ROUNDS || 10); run++) {
      const style = run % 2 ? 'water' : 'ink';
      await choose(style);
      const lang = ['both','ko','en'][run % 3];
      const [width,height] = [[360,740],[740,360],[768,1024],[320,568],[412,915]][run%5];
      await p.setViewportSize({width,height});
      await p.evaluate(lang => document.querySelector('[data-lang="'+lang+'"]').click(),lang);
      for (const id of ids) {
        await p.evaluate(id => document.getElementById('tile-'+id).click(),id);
        await p.locator('#game').waitFor();
        assert.equal(await p.locator('#exit-lock,#exit-dialog,.shoutback,.dback,#update-bar').count(), 0);
        const target = p.locator('#stage '+selectors[id]).first();
        await target.waitFor();
        const fits = await p.locator('#game-title').evaluate(async title => {
          const icon = title.querySelector('img');
          if (icon?.src) await icon.decode();
          return title.scrollWidth <= title.clientWidth + 1;
        });
        assert.ok(fits, [id, lang, width, height, 'title clipped'].join(' '));
        if (['animals','vehicles','routine'].includes(id)) {
          const pictures = p.locator(id === 'routine' ? '.pet .pic' : '.story-grid .story');
          assert.equal(await pictures.count(), {animals:4, vehicles:6, routine:1}[id]);
          const sizes = await pictures.evaluateAll(list => list.map(n => Math.min(n.offsetWidth, n.offsetHeight)));
          assert.ok(sizes.every(px => px >= 54), [id, lang, width, height, sizes].join(' '));
        }
        if (id === 'xmas' || id === 'songs') await target.evaluate(n=>n.click());
        else if (id === 'shapes') {
          for (const piece of await p.locator('.piece').all()) await piece.press('Enter');
          await p.locator('img.reward').waitFor();
          const reward = await p.locator('img.reward').evaluate(async im => {
            await im.decode();
            return [im.src.startsWith('blob:'), getComputedStyle(im).position, im.offsetWidth];
          });
          assert.ok(reward[0] && reward[1] === 'absolute' && reward[2] > 30, JSON.stringify(reward));
        }
        else await target.evaluate(n=>{
          const r=n.getBoundingClientRect();
          const options={bubbles:true,pointerId:25,clientX:r.x+r.width*.425,clientY:r.y+r.height*.342};
          for(const type of ['pointerdown','pointerup']) n.dispatchEvent(new PointerEvent(type,options));
        });
        if (id === 'routine') {
          await p.locator('.pet .illustrated img.f0').evaluate(async im => {
            if (!im.src) await new Promise(resolve => im.addEventListener('load', resolve, {once:true}));
            await im.decode();
          });
          assert.equal(await p.locator('.pet .illustrated').count(), 1);
          // The second pet is the rabbit. It accepts a carrot and refuses meat.
          await p.locator('.g-care .act').nth(2).tap();
          const pet = p.locator('.pet .illustrated');
          const jawOpen = () => pet.evaluate(n => {
            const jaw = n.querySelector('.jaw');
            return !!jaw && parseFloat(getComputedStyle(jaw).scale.split(' ').at(-1)) > .1;
          });
          for (const i of [0, 1]) {
            const food = await p.locator('.foodtray button').nth(i).boundingBox();
            const x = food.x + food.width / 2, y = food.y + food.height / 2;
            await p.mouse.move(x, y);
            await p.mouse.down();
            await p.mouse.move(x, y - 40, {steps: 3});
            await p.waitForTimeout(160);
            assert.equal(await pet.evaluate(n => n.classList.contains('hungry')), i === 0);
            assert.equal(await jawOpen(), style === 'ink' && i === 0);
            assert.equal(await pet.locator('.smile:visible').count(), 0);
            await p.mouse.up();
            await p.locator(i ? '.pet .nope' : '.pet .chewing').waitFor();
            await p.locator('.pet :is(.chewing,.eyes-shut)').waitFor({state:'detached'});
            assert.equal(await jawOpen(), false);
          }
          if (run < 2) {
            // Follow the tip of the brush in the rabbit's coordinates. The same
            // stroke must stay inside the painted smile after a screen rotation.
            await p.locator('.g-care .act').nth(1).tap();
            await pet.locator('.smile svg').waitFor();
            await p.waitForTimeout(330);
            const contact = async () => {
              const ok = await pet.evaluate(face => {
                const brush = face.querySelector('.brushing');
                const teeth = face.querySelector('.smile svg path');
                if (!brush?.querySelector('img')?.naturalWidth || !teeth) return false;
                const r = teeth.getBoundingClientRect(), p = face.getBoundingClientRect();
                const cs = getComputedStyle(brush), m = new DOMMatrix(cs.transform);
                const [ox, oy] = cs.transformOrigin.split(' ').map(parseFloat);
                const [tx, ty] = cs.translate.split(' ').map(parseFloat);
                const x = p.left + brush.offsetLeft + m.e + ox + tx * brush.offsetWidth / 100;
                const y = p.top + brush.offsetTop + m.f + oy + ty * brush.offsetHeight / 100;
                return r.width > 0 && r.width < p.width * .2 &&
                  x > r.left - 2 && x < r.right + 2 && y > r.top - 2 && y < r.bottom + 2;
              });
              assert.ok(ok, style + ' brush tip missed the smile');
            };
            await contact();
            await p.setViewportSize({width:height, height:width});
            await p.waitForTimeout(150);
            await contact();
            await pet.locator('.brushing').waitFor({state:'detached'});
            assert.equal(await p.locator('.pet :is(.teeth,.still,.suds)').count(), 0);
            await p.setViewportSize({width,height});
          }
        }
        if (id==='vehicles') {
          await p.locator('.shout').dispatchEvent('pointerdown');
          await p.locator('.drive').waitFor();
        }
        if (!count) {
          await p.locator('#home').tap();
          await p.waitForTimeout(900);
          assert.equal(await visible('#game'), true);
          await pressHome(420);
          await p.waitForTimeout(500);
          assert.equal(await visible('#game'), true);
        }
        await pressHome(940);
        await p.locator('#menu').waitFor();
        assert.equal(await p.locator('#stage > *').count(),0);
        count++;
      }
      console.log(run+1,style,lang,width,height,count,errors.length);
    }
    assert.deepEqual(errors,[]);
    console.log('PASS',count);
  } finally {await b.close();}
})();
