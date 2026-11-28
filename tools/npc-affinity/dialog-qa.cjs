// Measure the actual game dialog and exercise its keyboard and touch entry points.
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { newWorld } = require('../farm-cooking-b/qa/lib.cjs');
const { visitResident, openResidents } = require('./qa-helpers.cjs');

async function verify(browser, url, width, height, mobile) {
  const page = await browser.newPage({viewport:{width,height},isMobile:mobile,hasTouch:mobile,serviceWorkers:'block'});
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const press = selector => mobile ? page.locator(selector).tap() : page.locator(selector).click();
  page.setDefaultTimeout(12000);
  const box = page.locator('#dialog');
  try {
    await page.goto(url);
    await newWorld(page);
    const ids = mobile ? ['maru','gaengi','harin'] : ['harin','sola','yeoul','tobak','gaengi','maru','seoon'];
    const portraits = new Set();
    for (const id of ids) {
      await visitResident(page,press,id);
      await page.waitForFunction(() => !!document.querySelector('.ss-npc-portrait canvas'));
      const metrics = await box.evaluate(el => {
        const speech = el.querySelector('#ssNpcLine'), next = el.querySelector('#ssNpcGifts');
        const line = speech.getBoundingClientRect(), button = next.getBoundingClientRect();
        const portrait = el.querySelector('.ss-npc-portrait canvas');
        return {lineSize:parseFloat(getComputedStyle(speech).fontSize), btnSize:parseFloat(getComputedStyle(next).fontSize),
          width:el.clientWidth, full:el.scrollWidth, rect:el.getBoundingClientRect().toJSON(),
          gap:button.top-line.bottom, buttonBottom:button.bottom, portrait:portrait.toDataURL(),
          tooSmall:[...el.querySelectorAll('button,summary')].filter(e => e.checkVisibility()
            && (e.offsetHeight < 44 || e.offsetWidth < 44)).map(e => e.id || e.textContent)};
      });
      assert.ok(metrics.lineSize >= 20 && metrics.btnSize >= 15);
      assert.equal(metrics.full,metrics.width);
      assert.ok(metrics.rect.left >= 0 && metrics.rect.right <= width+1);
      assert.ok(metrics.rect.top >= 0 && metrics.rect.bottom <= height+1);
      assert.ok(metrics.gap >= 0);
      assert.ok(metrics.buttonBottom <= metrics.rect.bottom);
      assert.deepEqual(metrics.tooSmall,[]);
      assert.equal(await page.getByRole('dialog').getAttribute('aria-labelledby'),'ssNpcSpeaker');
      assert.ok(await page.locator('#backBtn').evaluate(el => el === document.activeElement));
      portraits.add(metrics.portrait);
      assert.doesNotMatch(await box.innerText(),/다음 대화|다시 듣기|힌트 듣기|호감도|첫 만남|마을 소식/);
      if (id === 'maru' || id === 'gaengi')
        assert.deepEqual(await box.locator('button:visible').allTextContents(),['×','선물하기']);
      const previous = await page.locator('#ssNpcLine').innerText();
      await press('#backBtn'); await visitResident(page,press,id);
      assert.notEqual(await page.locator('#ssNpcLine').innerText(),previous);
      await press('#ssNpcGifts');
      assert.equal(await page.locator('[data-affinity-gift]').count(),2);
      await page.getByRole('button',{name:'취소'}).click();
      if (process.env.NPC_SCREENSHOTS && width===390 && id==='maru')
        await page.screenshot({path:process.env.NPC_SCREENSHOTS+'/conversation.png'});
      await press('#backBtn');
      assert.equal(await page.locator('#overlay').isVisible(),false);
    }
    assert.equal(portraits.size,ids.length);
    const before = await page.evaluate(()=>window.__sandstarCharacter.snapshot().affinity);
    await openResidents(page,press);
    assert.equal(await page.locator('.ss-resident-card > summary').count(),7);
    assert.equal(await page.locator('[data-affinity-gift]').count(),0);
    if (process.env.NPC_SCREENSHOTS && width===390)
      await page.screenshot({path:process.env.NPC_SCREENSHOTS+'/residents.png'});
    await press('[data-resident="maru"] summary');
    assert.match(await page.locator('[data-resident="maru"]').innerText(),/선물 힌트/);
    assert.ok(await box.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    assert.deepEqual(await page.evaluate(()=>window.__sandstarCharacter.snapshot().affinity),before);
    await press('#backBtn');
    assert.deepEqual(errors,[]);
    console.log('Resident dialog PASS',width,height);
  } finally {await page.close();}
}

(async () => {
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH || undefined,
    args:['--no-sandbox','--enable-unsafe-swiftshader']});
  try {
    for (const [w,h,mobile] of [[320,568,true],[390,844,true],[844,390,true],[1280,800,false]])
      await verify(browser,process.argv[2],w,h,mobile);
  } finally {await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
