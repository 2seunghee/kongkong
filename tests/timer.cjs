// Run from site/ with Chrome and Playwright. Use a fixed wall clock and real pointer input.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert = require('node:assert/strict');

(async () => {
  const browser = await chromium.launch({channel:'chrome', args:['--mute-audio','--autoplay-policy=no-user-gesture-required']});
  try {
    for (const lang of ['both','ko','en']) {
      const page = await browser.newPage({
        viewport: lang === 'en' ? {width:568,height:320} : {width:320,height:568},
        hasTouch:true, serviceWorkers:'block'
      });
      page.setDefaultTimeout(5000);
      const errors = [], clips = [];
      page.on('pageerror', err => errors.push(err.message));
      await page.route('**/*', route => {
        const url = new URL(route.request().url());
        if (url.hostname !== 'test.local') return route.abort();
        if (url.pathname.endsWith('p_farewell.mp3')) clips.push(url.pathname.split('/')[3]);
        return route.fulfill({path:url.pathname === '/' ? 'index.html' : '.' + url.pathname});
      });
      const t0 = Date.now();
      await page.clock.setFixedTime(t0);
      await page.goto('https://test.local/');
      const find = selector => page.locator(selector);
      const visible = selector => find(selector).isVisible();
      const deadline = () => page.evaluate(() => Number(localStorage.getItem('kk-play-until')));
      const advance = async ms => {
        await page.clock.setFixedTime(t0 + ms);
        await page.evaluate(() => window.dispatchEvent(new Event('pageshow')));
      };
      const setMinutes = async minutes => {
        if (await visible('#parent-lock')) await find('#parent-lock').press('Enter');
        await find('#timer-' + minutes).tap();
      };
      await setMinutes(5);
      await find('[data-lang="' + lang + '"]').tap();
      await find('#tile-animals').tap();
      assert.equal(await deadline(), t0 + 300000);
      assert.equal(await find('#play-clock span').textContent(), '5:00');
      const rect = await find('#play-clock').boundingBox();
      assert.ok(rect.y < 30 && rect.x + rect.width > page.viewportSize().width - 45);
      await advance(150000);
      assert.equal(await find('#play-clock span').textContent(), '2:30');
      assert.ok(Number(await find('#sand-top').getAttribute('height')) < 17);
      await find('#home').press('Enter');
      assert.equal(await visible('.brand #play-clock'),true);
      await find('#tile-shapes').tap();
      await page.reload();
      assert.equal(await deadline(),t0 + 300000);
      assert.equal(await visible('#game'),true);
      await page.clock.setFixedTime(t0 + 299900);
      // A hold already in progress must not win a race with expiry.
      await find('#home').dispatchEvent('pointerdown', {pointerId:2});
      await advance(300001);
      await find('#sleep').waitFor();
      await page.waitForTimeout(950);
      assert.equal(await visible('#menu'),false);
      assert.equal(await find('#stage > *').count(),0);
      assert.equal(await visible('#farewell [lang=ko]'),lang !== 'en');
      assert.equal(await visible('#farewell [lang=en]'),lang !== 'ko');
      assert.deepEqual(clips.sort(),lang === 'both' ? ['en','ko'] : [lang]);
      const paw = () => find('#bye-paw').evaluate(el => getComputedStyle(el).transform);
      const before = await paw();
      await page.waitForTimeout(170);
      assert.notEqual(await paw(),before);
      await page.reload();
      assert.equal(await visible('#sleep'),true);
      await find('#grownup').click({delay:1000});
      assert.equal(await visible('#gate'),true);
      const key = digit => find('#digits button').filter({hasText:digit});
      for (let i=0;i<4;i++) await key('2').tap();
      assert.equal(await visible('#menu'),false);
      await find('#cancel-gate').tap();
      await find('#grownup').tap();
      const words = lang === 'en' ? 'zero one two three four five six seven eight nine'.split(' ') : [...'영일이삼사오육칠팔구'];
      const code = (await find('#challenge').textContent()).split('\n')[0].split(' · ').map(w => String(words.indexOf(w)));
      assert.equal(new Set(code).size,4);
      for (const d of code) await key(d).tap();
      assert.equal(await visible('#menu'),true);
      assert.equal(await deadline(),0);
      await setMinutes(0);
      await find('#tile-animals').tap();
      await advance(2400000);
      assert.equal(await visible('#play-clock'),false);
      assert.equal(await visible('#game'),true);
      assert.deepEqual(errors,[]);
      console.log('PASS',lang,'timer, expiry, speech, wave, parent check, unlimited play');
      await page.close();
    }
  } finally { await browser.close(); }
})();