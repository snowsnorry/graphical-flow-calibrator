const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {pathToFileURL} = require('node:url');
const vm = require('node:vm');
(async () => {
  const {simulation} = await import('../scripts/demo.js');
  fs.mkdirSync('output/playwright', {recursive:true});
  const sim = simulation();
  const plugin = vm.runInNewContext(fs.readFileSync('dist/graphical-flow-calibrator.reaplugin/plugin.js','utf8')+';createPlugin({})');
  const ui = plugin.__httpRequestHandler({endpoint:'ui',method:'GET'});
  const browser = await chromium.launch({channel:'chrome',headless:true});
  try {
    const page = await browser.newPage({viewport:{width:1180,height:740}});
    page.setDefaultTimeout(4000);
    const errors = [];
    page.on('pageerror', e=>{console.error(e);errors.push(e)});
    const snap = async name=>{
      await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))));
      await page.screenshot({path:'output/playwright/'+name+'.png'});
    };
    await page.goto(pathToFileURL('dist/demo.html').href);
    await page.locator('#apply:enabled').waitFor();
    await snap('desktop');
    const slider = await page.locator('#slider').boundingBox();
    await page.mouse.move(slider.x + slider.width * 0.31, slider.y + 16);
    await page.mouse.down();
    await page.mouse.move(slider.x + slider.width * 0.235, slider.y + 16, {steps:10});
    await page.mouse.up();
    assert.ok(parseInt(await page.locator('#slider').inputValue()) < 800);
    await snap('adjusted');
    await page.locator('#reset').click();
    await page.setViewportSize({width:390,height:844});
    await snap('mobile');
    await page.locator('#picker').click();
    await page.locator('.row').nth(1).click();
    await page.locator('#apply:enabled').waitFor();
    assert.equal(await page.locator('#recorded').textContent(),'×0.839');
    await page.setViewportSize({width:1024,height:600});
    let writes = 0;
    await page.route('**/*',async route=>{
      const req=route.request(), url = new URL(req.url());
      if(url.pathname==='/skin') return route.fulfill({contentType:'text/html',body:
        '<script>onmessage=e=>document.title=e.data.type</script><iframe sandbox="allow-scripts allow-same-origin allow-forms" src="/api/v1/plugins/graphical-flow-calibrator.reaplugin/ui?embed=1&shotId=demo-1"></iframe>'});
      if(url.pathname.endsWith('/ui')) return route.fulfill({status:200,body:ui.body,headers:ui.headers});
      if(req.method()==='POST') {
        assert.equal(url.pathname,'/api/v1/plugins/auto-flow-cal.reaplugin/mode');
        writes++;
      }
      const result = await sim(req.url(), {method:req.method(),body:req.postData()});
      return route.fulfill({status:result.status,json:await result.json()});
    });
    await page.goto('http://calibrator.test/api/v1/plugins/graphical-flow-calibrator.reaplugin/ui?shotId=demo-1&theme=light');
    await page.locator('#apply:enabled').waitFor();
    assert.equal(await page.locator('#recorded').textContent(),'×0.839');
    await page.locator('#slider').press('ArrowRight');
    assert.equal(await page.locator('#multiplier').textContent(),'×0.840');
    await page.locator('#reset').click();
    await page.locator('#minus').click();
    await page.locator('#canvas').hover();
    await page.locator('#tooltip').waitFor();
    await snap('light');
    await page.locator('#apply').click();
    await page.locator('#cancel').click();
    assert.equal(writes,0);
    await page.locator('#apply').click();
    await page.locator('#confirm').click();
    await page.locator('.success').waitFor();
    assert.equal(writes,1);
    assert.equal(await page.locator('#current').textContent(),'×0.838');
    await page.locator('.row').nth(2).click();
    await page.locator('.warn').waitFor();
    assert.equal(await page.locator('#apply').isDisabled(),true);
    await page.locator('.row').nth(3).click();
    await page.getByText('This shot has no usable weight flow.',{exact:false}).waitFor();
    await page.locator('#more').click();
    await page.locator('.row').nth(33).waitFor({state:'attached'});
    await page.goto('http://calibrator.test/skin');
    await page.waitForFunction(()=>document.title==='streamline:ready');
    await page.frameLocator('iframe').locator('#close').click();
    await page.waitForFunction(()=>document.title==='streamline:close');
    assert.equal(writes,1);
    assert.equal(errors.length,0);
    console.log('Offline demo and packaged browser flow passed');
  } finally {await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1});
