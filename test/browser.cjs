const engine = process.env.BROWSER || 'chromium';
const browserType = require('playwright')[engine];
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {pathToFileURL} = require('node:url');
const vm = require('node:vm');
(async () => {
  const {simulation} = await import('../scripts/demo.js');
  fs.mkdirSync('output/playwright', {recursive:true});
  const sim = simulation();
  const status = { serving: true, port: 32001 };
  const plugin = vm.runInNewContext(fs.readFileSync('dist/graphical-flow-calibrator.reaplugin/plugin.js','utf8')+';createPlugin({})',
    {fetch: async () => ({json:async()=>status}), setTimeout, clearTimeout});
  const browser = await browserType.launch({channel:engine==='chromium'?'chrome':undefined,headless:true});
  try {
    const page = await browser.newPage({viewport:{width:1180,height:740}});
    page.setDefaultTimeout(6000);
    const errors = [];
    page.on('pageerror', e=>{console.error(e);errors.push(e)});
    const snap = async name=>{
      await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))));
      await page.screenshot({path:'output/playwright/'+engine+'-'+name+'.png'});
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
    await page.locator('#filter').click();
    assert.ok((await page.locator('.row strong').allTextContents()).every(title=>title==='Adaptive v2'));
    assert.equal(await page.locator('#filter').getAttribute('aria-pressed'),'true');
    await page.locator('#filter').click();
    await page.locator('#reset').click();
    await page.setViewportSize({width:390,height:844});
    await snap('mobile');
    await page.locator('#picker').click();
    await page.locator('.row').nth(1).click();
    await page.locator('#apply:enabled').waitFor();
    assert.equal(await page.locator('#recorded').textContent(),'×0.839');
    await page.setViewportSize({width:1024,height:600});
    let writes = 0, skipFirstPage = false;
    let workflow = {profileHash:'profile:00000000000000000001', profile:{title:'Blooming espresso'}};
    const uiUrl = 'http://127.0.0.1:8080/api/v1/plugins/graphical-flow-calibrator.reaplugin/ui';
    const skin = 'http://127.0.0.1:32001';
    await page.route('**/*',async route=>{
      const req=route.request(), url = new URL(req.url());
      if(url.pathname==='/skin') return route.fulfill({contentType:'text/html',body:
        '<script>onmessage=e=>document.title=e.data.type</script><button id="open" onclick="document.documentElement.requestFullscreen().then(()=>document.querySelector(\'iframe\').src=\''+uiUrl+'?embed=1&shotId=demo-1\')">Open</button>'+
        '<iframe style="display:block;width:960px;height:560px" sandbox="allow-scripts allow-same-origin allow-forms" src="'+(engine==='chromium'?'about:blank':uiUrl+'?embed=1&shotId=demo-1')+'"></iframe>'});
      if(url.pathname.endsWith('/ui')) {
        const ui = await plugin.__httpRequestHandler({endpoint:'ui',method:'GET',headers:{host:url.host},
          query:Object.fromEntries(url.searchParams)});
        return route.fulfill({status:200,body:ui.body,headers:{...ui.headers,'X-Frame-Options':'SAMEORIGIN'}});
      }
      if(url.pathname==='/api/v1/webui/server/status') return route.fulfill({json:status});
      if(url.pathname==='/api/v1/workflow') return route.fulfill({json:workflow});
      if(url.pathname==='/brew') return route.fulfill({contentType:'text/html',body:'Streamline'});
      if(skipFirstPage && url.pathname==='/api/v1/shots') {
        const data = await (await sim('/api/v1/shots?offset=0&limit=30',{})).json();
        const first = url.searchParams.get('offset')==='0';
        const wrongVersion = structuredClone(data.items[2]);
        wrongVersion.id = 'other-version';
        wrongVersion.workflow.profileHash = 'profile:00000000000000000003';
        return route.fulfill({json:{items:first?[wrongVersion]:[data.items[2]],total:2}});
      }
      if(req.method()==='POST') {
        assert.equal(url.pathname,'/api/v1/plugins/auto-flow-cal.reaplugin/mode');
        writes++;
      }
      const result = await sim(req.url(), {method:req.method(),body:req.postData()});
      return route.fulfill({status:result.status,json:await result.json()});
    });
    await page.goto(uiUrl+'?shotId=demo-1&theme=light');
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
    if (engine==='chromium') {
      await page.locator('#fullscreen').click();
      await page.waitForFunction(()=>!!document.fullscreenElement);
      await page.locator('#fullscreen').click();
      await page.waitForFunction(()=>!document.fullscreenElement);
    }
    skipFirstPage = true;
    await page.goto(uiUrl+'?profileId=profile%3A00000000000000000001&returnTo='+encodeURIComponent(skin+'/brew'));
    await page.locator('.row').first().waitFor();
    assert.equal(await page.locator('.row').count(),1);
    skipFirstPage = false;
    assert.ok((await page.locator('.row strong').allTextContents()).every(title=>title==='Blooming espresso'));
    await page.locator('#status.warn').waitFor();
    await snap('profile');
    await page.locator('#close').click();
    await page.waitForURL(skin+'/brew');
    const menu = JSON.parse(plugin.__httpRequestHandler({endpoint:'skin'}).body);
    const brew = menu.surfaces.find(s=>s.tile==='temperature' && s.kind==='tile-hint');
    assert.equal(brew.text,'📈 Flow');
    const brewUrl = uiUrl+'?view='+brew.action.view;
    await page.goto(brewUrl);
    await page.locator('#status.warn').waitFor();
    assert.equal(await page.locator('#title').textContent(),'Blooming espresso');
    const titles = await page.locator('.row strong').allTextContents();
    assert.ok(titles.length > 0 && titles.every(t=>t==='Blooming espresso'));
    workflow = {};
    await page.locator('#refresh').click();
    await page.locator('#empty').filter({hasText:'Load a profile in Decaid'}).waitFor();
    assert.equal(await page.locator('.row').count(),0);
    assert.ok(await page.locator('#apply').isDisabled());
    workflow = {profileHash:'profile:1234567890abcdef1234',profile:{title:'Adaptive v2'}};
    await page.locator('#refresh').click();
    await page.locator('#apply:enabled').waitFor();
    assert.equal(await page.locator('#title').textContent(),'Adaptive v2');
    await page.goto(brewUrl);
    await page.locator('#apply:enabled').waitFor();
    assert.equal(await page.locator('#filterText').textContent(),'Adaptive v2');
    await page.locator('#filter').click();
    await page.locator('.row strong').filter({hasText:'Blooming espresso'}).first().waitFor();
    await page.goto(skin+'/skin');
    if(engine==='chromium') await page.locator('#open').click();
    await page.waitForFunction(()=>document.title==='streamline:ready');
    const frame = page.frameLocator('iframe');
    await frame.locator('#apply:enabled').waitFor();
    await frame.locator('#fullscreen').click();
    await frame.locator('#fullscreen[aria-pressed="true"]').waitFor();
    await frame.locator('#fullscreen').click();
    await frame.locator('#close').click();
    await page.waitForFunction(()=>document.title==='streamline:close');
    if(engine==='chromium') assert.ok(await page.evaluate(()=>!!document.fullscreenElement));
    assert.equal(writes,1);
    assert.equal(errors.length,0);
    console.log(engine + ' offline demo, profile history, navigation and packaged browser flow passed');
  } finally {await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1});
