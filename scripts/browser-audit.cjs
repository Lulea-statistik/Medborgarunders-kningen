const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const pages=['index.html','ranking.html','trends.html','background.html','gender.html','age.html','income.html','locality.html'];
(async()=>{
 const browser=await chromium.launch({headless:true});
 const catalog=JSON.parse(fs.readFileSync('site-data/catalog.json','utf8'));
 assert(catalog.years.includes('2021'));
 assert(catalog.years.length>=5);
 for(const q of Object.values(catalog.questions)) for(const y of catalog.years) assert(q.files[y], 'Missing year: '+q.label+' '+y);
 const report=[];
 try{
 for(const name of pages){
   const page=await browser.newPage({viewport:{width:1440,height:1000}});
   const errors=[];
   page.on('pageerror',e=>errors.push(e.message));
   page.on('response',r=>{if(r.status()>=400 && r.url().includes('site-data/'))errors.push(r.status()+' '+r.url())});
   await page.goto('http://127.0.0.1:8000/'+name,{waitUntil:'domcontentloaded'});
   await page.waitForFunction(()=>document.querySelector('#region')?.value==='2580' && document.querySelectorAll('tbody tr').length>0 && !/Laddar/.test(document.querySelector('#status')?.textContent),{},{timeout:180000});
   assert.equal(await page.locator('nav a[href$=".html"]').count(),8);
   for(const link of await page.locator('nav a').evaluateAll(a=>a.map(x=>x.getAttribute('href'))))if(link.endsWith('.html'))assert(pages.includes(link),link);
   const year=page.locator('#year');
   if(await year.count()){
      await year.selectOption('2021');
      await page.waitForFunction(()=>new URLSearchParams(location.search).get('year')==='2021',{},{timeout:180000});
   }
   const theme=page.locator('#theme');
   await theme.selectOption('TAB4470');
   await page.waitForFunction(()=>new URLSearchParams(location.search).get('theme')==='TAB4470',{},{timeout:180000});
   assert.equal(await page.locator('#region').inputValue(),'2580');
   const region=page.locator('.search-wrap').filter({has:page.locator('#region')});
   await region.locator('.search-toggle').click();
   await region.locator('input').fill('Boden');
   await region.locator('.search-options button').filter({hasText:/Boden/}).first().click();
   await page.waitForFunction(()=>new URLSearchParams(location.search).get('region')==='2582',{},{timeout:180000});
   await region.locator('.search-toggle').click();
   await region.locator('input').fill('Luleå');
   await region.locator('.search-options button').filter({hasText:/Luleå/}).first().click();
   await page.waitForFunction(()=>new URLSearchParams(location.search).get('region')==='2580',{},{timeout:180000});
   await region.locator('.search-toggle').click();
   await region.locator('input').fill('zzzzzzzz');
   assert.equal(await region.locator('.search-options').innerText(),'Inga träffar');
   await region.locator('input').press('Escape');
   assert.equal(await region.locator('.search-panel').isVisible(),false);
   assert.equal(errors.length,0,errors.join('\n'));
   await page.screenshot({path:'audit/screenshots/'+name+'.png',fullPage:false});
   report.push({page:name,status:'pass',rows:await page.locator('tbody tr').count()});
   console.log(name, 'PASS');
   await page.close();
 }
 }finally{fs.mkdirSync('audit',{recursive:true});fs.writeFileSync('audit/browser-report.json',JSON.stringify(report,null,2));await browser.close()}
})().catch(e=>{console.error(e);process.exit(1)});
