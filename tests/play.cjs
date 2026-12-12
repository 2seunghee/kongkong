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
    const selectors = {xmas: '.card', birthday: '.candle', family: '.card', body: '.nkid',
      animals: '.card', vehicles: '.card', balloons: '.balloon', peekaboo: '.scratch', drawing: 'canvas',
      shapes: '.piece', routine: '.petnav.next', peel: '.gcard', songs: '.card:visible'};
    const slide = async (fraction = 1) => {
      const [x,y,w] = await p.evaluate(() => {
        const r = document.querySelector('#exit-lock').getBoundingClientRect();
        return [r.x + r.width / 2, r.y + r.height / 2, document.querySelector('.bar').clientWidth - r.width];
      });
      const touch = (type, distance) => cdp.send('Input.dispatchTouchEvent', {type, touchPoints: type === 'touchEnd' ? [] : [{x:x+distance,y}]});
      await touch('touchStart',0);
      for(let i=1;i<=4;i++) await touch('touchMove',w*fraction*i/4);
      await touch('touchEnd',0);
    };
    const visible = sel => p.locator(sel).isVisible();
    let count = 0;
    for (let run = 0; run < +(process.env.ROUNDS || 10); run++) {
      const lang = ['both','ko','en'][run % 3];
      const [width,height] = [[360,740],[740,360],[768,1024],[320,568],[412,915]][run%5];
      await p.setViewportSize({width,height});
      await p.evaluate(lang => document.querySelector('[data-lang="'+lang+'"]').click(),lang);
      for (const id of ids) {
        await p.evaluate(id => document.getElementById('tile-'+id).click(),id);
        await p.locator('#game').waitFor();
        assert.equal(await p.locator('#home,.shoutback,.dback,#update-bar').count(), 0);
        const target = p.locator('#stage '+selectors[id]).first();
        await target.waitFor();
        if (id === 'xmas' || id === 'songs') await target.evaluate(n=>n.click());
        else if (id === 'shapes') await target.press('Enter');
        else await target.evaluate(n=>{
          const r=n.getBoundingClientRect();
          const options={bubbles:true,pointerId:25,clientX:r.x+r.width*.425,clientY:r.y+r.height*.342};
          for(const type of ['pointerdown','pointerup']) n.dispatchEvent(new PointerEvent(type,options));
        });
        if (id==='vehicles') {
          await p.locator('.shout').dispatchEvent('pointerdown');
          await p.locator('.drive').waitFor();
        }
        if (!count) {
          await p.locator('#exit-lock').tap();
          await p.waitForTimeout(70);
          assert.equal(await visible('#exit-dialog'),false);
          const lock = await p.locator('#exit-lock').boundingBox();
          await p.mouse.move(lock.x+22,lock.y+22);
          await p.mouse.down(); await p.waitForTimeout(1100); await p.mouse.up();
          assert.equal(await visible('#exit-dialog'),false);
          await slide(.45);
          assert.equal(await visible('#exit-dialog'),false);
          await slide(); await p.locator('#exit-resume').tap();
          assert.equal(await visible('#game'),true);
        }
        await slide();
        assert.equal(await visible('#exit-dialog'),true,id+' '+run);
        if (id === 'vehicles' || id === 'xmas') {
          await p.locator('#exit-cards').tap();
          assert.equal(await visible('#game'),true);
          assert.equal(await p.locator('.shout,.drive').count(),0);
          await slide();
        }
        await p.locator('#exit-menu').tap();
        await p.locator('#menu').waitFor();
        assert.equal(await p.locator('#stage > *').count(),0);
        count++;
      }
      console.log(run+1,lang,width,height,count,errors.length);
    }
    assert.deepEqual(errors,[]);
    console.log('PASS',count);
  } finally {await b.close();}
})();
