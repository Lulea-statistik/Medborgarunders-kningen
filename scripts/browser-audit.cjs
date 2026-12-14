const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const pages=['index.html','ranking.html','trends.html','background.html','gender.html','age.html','income.html','locality.html','summary.html','skr.html'];
(async()=>{
 const browser=await chromium.launch({headless:true});
 const catalog=JSON.parse(fs.readFileSync('site-data/catalog.json','utf8'));
 assert.equal(catalog.tables.TAB4470,'Skola och omsorg');
 assert.equal(Object.keys(catalog.table_source_titles).length,Object.keys(catalog.tables).length);
 assert(Object.values(catalog.tables).every(t=>!/^Medborgarnas /i.test(t)&&!/efter region och bakgrund/i.test(t)));
 assert(catalog.years.includes('2021'));
 assert(catalog.years.length>=5);
 for(const q of Object.values(catalog.questions)) for(const y of catalog.years) assert(q.files[y], 'Missing year: '+q.label+' '+y);
 const defaultYear=catalog.years.at(-1);
 const report=[];
 try{
 for(const name of pages){
   const page=await browser.newPage({viewport:{width:1440,height:1000}});
   const errors=[];
   page.on('pageerror',e=>errors.push(e.message));
   page.on('response',r=>{if(r.status()>=400 && r.url().includes('site-data/'))errors.push(r.status()+' '+r.url())});
   const metrics={};
   let start=performance.now();
   await page.goto('http://127.0.0.1:8000/'+name,{waitUntil:'domcontentloaded'});
   await page.waitForFunction(()=>document.querySelector('#region')?.value==='2580' && document.querySelectorAll('tbody tr').length>0 && !/Laddar/.test(document.querySelector('#status')?.textContent),{},{timeout:180000});
   async function snapshot(label){
      const resources=await page.evaluate(()=>performance.getEntriesByType('resource').filter(e=>e.name.includes('/site-data/')).map(e=>({bytes:e.encodedBodySize,transfer:e.transferSize})));
      metrics[label]={elapsed_ms:Math.round(performance.now()-start),data_requests:resources.length,encoded_bytes:resources.reduce((a,e)=>a+e.bytes,0),transfer_bytes:resources.reduce((a,e)=>a+e.transfer,0)};
      await page.evaluate(()=>performance.clearResourceTimings());
   }
   assert.equal(await page.locator(name==='trends.html'?'#to':'#year').inputValue(),defaultYear,name+' default year');
   await snapshot('initial');
   assert.equal(await page.locator('html').getAttribute('data-table-sort-version'),'44');
   assert.equal(await page.locator('html').getAttribute('data-panel-controls-version'),'64');
   assert.equal(await page.locator('main > section > h2').count(),await page.locator('main > section > h2 .panel-controls').count());
   for(const panel of await page.locator('main > section.managed-panel:visible').all()){
      const toggle=panel.locator(':scope > h2 .collapse-toggle');
      const body=panel.locator(':scope > .collapse-content');
      await toggle.click();
      assert.equal(await toggle.getAttribute('aria-expanded'),'false');
      assert.equal(await body.isVisible(),false);
      await toggle.click();
      assert.equal(await body.isVisible(),true);
   }
   assert.equal(await page.locator('main > section > h2 .panel-top').count(),await page.locator('main > section > h2 .panel-controls').count());
   await page.emulateMedia({reducedMotion:'reduce'});
   const lastTop=page.locator('main > section.managed-panel:visible .panel-top').last();
   await lastTop.scrollIntoViewIfNeeded();
   await lastTop.click();
   await page.waitForFunction(()=>window.scrollY===0);
   const firstPanel=page.locator('main > section.managed-panel:visible').first();
   const panelFocus=firstPanel.locator(':scope > h2 .panel-focus');
   await panelFocus.click();
   await page.waitForFunction(()=>!!document.fullscreenElement||!!document.querySelector('.panel-focus-fallback'));
   assert.equal(await panelFocus.getAttribute('aria-pressed'),'true');
   await panelFocus.click();
   await page.waitForFunction(()=>!document.fullscreenElement&&!document.querySelector('.panel-focus-fallback'));
   assert.equal(await panelFocus.getAttribute('aria-pressed'),'false');
   await panelFocus.click();
   await page.waitForFunction(()=>!!document.fullscreenElement||!!document.querySelector('.panel-focus-fallback'));
   await firstPanel.locator(':scope > h2 .panel-top').click();
   await page.waitForFunction(()=>!document.fullscreenElement&&!document.querySelector('.panel-focus-fallback')&&window.scrollY===0);
   assert(await page.locator('thead th .sort-indicator').count()>0);
   await page.waitForFunction(()=>[...document.querySelectorAll('table thead th')].every(h=>h.dataset.sortReady==='1'));
   // Verify every rendered table has interactive headers, including dynamic matrices.
   for(const table of await page.locator('table').all()){
      const headers=table.locator('thead th');
      if(await headers.count())assert.equal(await headers.count(),await table.locator('thead th[data-sort-ready="1"]').count());
   }
   if(name==='skr.html'){
      await page.locator('#year').selectOption('all');await page.waitForFunction(()=>new URLSearchParams(location.search).get('year')==='all');
      const mapping=await page.evaluate(()=>window.SKR_GROUPS);
      assert.equal(Object.keys(mapping.municipalities).length,290);
      assert.equal(mapping.municipalities['2580'],'B3');
      assert.equal(mapping.municipalities['2582'],'B5');
      assert.deepEqual(Object.keys(mapping.municipalities).sort(),Object.keys(catalog.regions).filter(c=>/^(01|03|04|05|06|07|08|09|10|12|13|14|17|18|19|20|21|22|23|24|25)[0-9]{2}$/.test(c)&&!c.endsWith('00')).sort());
      const points=page.locator('#scatter circle.skr-point');
      const read=()=>points.evaluateAll(gs=>gs.map(g=>({r:g.dataset.region,y:g.dataset.year,g:g.dataset.group,v:Number(g.dataset.value),d:Number(g.dataset.deviation),ref:Number(g.dataset.reference)})));
      const actual=await read(),q=catalog.questions[await page.locator('#question').inputValue()];
      const expected=[];
      for(const y of catalog.years){
        const cube=JSON.parse(fs.readFileSync('site-data/'+q.files[y],'utf8')),i=cube.backgrounds.indexOf('000');
        const rows=Object.entries(cube.regions).filter(([r,o])=>mapping.municipalities[r]&&Number.isFinite(o.result?.[i])).map(([r,o])=>({r,v:o.result[i]}));
        const values=rows.map(z=>z.v).sort((a,b)=>a-b),n=values.length,ref=(values[Math.floor((n-1)/2)]+values[Math.floor(n/2)])/2;
        for(const z of rows)expected.push({r:z.r,y,g:mapping.municipalities[z.r],v:z.v,d:z.v-ref,ref});
      }
      const extra=async id=>page.locator('#'+id+'Plot .skr-extra-point').evaluateAll(gs=>gs.map(g=>({r:g.dataset.region,year:g.dataset.year,g:g.dataset.group,x:Number(g.dataset.x),y:Number(g.dataset.y)})));
      const byKey=new Map(expected.map(z=>[z.r+'|'+z.y,z]));
      const annual=await extra('annual'),peer=await extra('peer'),population=await extra('population'),trend=await extra('trend');
      const pop=JSON.parse(fs.readFileSync('site-data/population.json','utf8'));
      assert(annual.length>0&&peer.length>0&&population.length>0&&trend.length>0);
      assert.equal(annual.length,expected.filter(z=>byKey.has(z.r+'|'+(Number(z.y)-1))).length);
      for(const z of annual){const now=byKey.get(z.r+'|'+z.year),old=byKey.get(z.r+'|'+(Number(z.year)-1));assert.equal(z.x,now.v);assert(Math.abs(z.y-(now.v-old.v))<1e-8)}
      for(const z of peer){const v=expected.filter(x=>x.g===z.g&&x.y===z.year).map(x=>x.v).sort((a,b)=>a-b),n=v.length;assert(n>=3);assert(Math.abs(z.y-(z.x-(v[Math.floor((n-1)/2)]+v[Math.floor(n/2)])/2))<1e-8)}
      for(const z of population){assert.equal(z.x,pop.years[z.year][z.r]);assert.equal(z.y,byKey.get(z.r+'|'+z.year).v)}
      for(const z of trend){const rows=expected.filter(x=>x.r===z.r),n=rows.length;assert(n>=3);const mx=rows.reduce((s,x)=>s+Number(x.y),0)/n,my=rows.reduce((s,x)=>s+x.v,0)/n;assert(Math.abs(z.x-my)<1e-8);assert(Math.abs(z.y-rows.reduce((s,x)=>s+(Number(x.y)-mx)*(x.v-my),0)/rows.reduce((s,x)=>s+(Number(x.y)-mx)**2,0))<1e-8)}
      assert.equal(new Set(trend.map(z=>z.r)).size,trend.length);
      await page.locator('#axisScale').selectOption('fixed');
      await page.waitForFunction(()=>new URLSearchParams(location.search).get('axisScale')==='fixed');
      assert.equal((await extra('annual')).length,annual.length);
      await page.locator('#axisScale').selectOption('auto');
      await page.waitForFunction(()=>new URLSearchParams(location.search).get('axisScale')==='auto');
      const order=(a,b)=>(a.y+a.r).localeCompare(b.y+b.r);
      assert.deepEqual(actual.sort(order),expected.sort(order));
      await page.locator('#reference').selectOption('mean');
      await page.waitForFunction(()=>new URLSearchParams(location.search).get('reference')==='mean');
      const means=await read();
      for(const y of catalog.years){const rows=means.filter(z=>z.y===y);assert(Math.abs(rows.reduce((a,z)=>a+z.d,0))<1e-6)}
      await page.locator('#legend button[data-group="B3"]').click();
      assert.equal(await points.filter({has:page.locator('[data-group="B3"]')}).count(),0);
      assert(!(await read()).some(z=>z.g==='B3'));
      for(const id of ['annual','peer','population','trend'])assert(!(await extra(id)).some(z=>z.g==='B3'));
      await page.locator('#legend button[data-group="B3"]').click();
      assert.equal(await points.count(),actual.length);
   }
   if(['gender.html','age.html','income.html','locality.html'].includes(name)){
      const icon=page.locator('#rows .history-icon').first(),key=await icon.getAttribute('data-question');
      const before=await page.locator('#question').inputValue(),url=page.url();
      await icon.click();
      await page.waitForFunction(()=>document.querySelector('#historyDialog').open&&document.querySelectorAll('#popupRows tr').length>0);
      assert.equal(await page.locator('#popupTitle').textContent(),catalog.questions[key].label);
      const popup=await page.locator('#popupRows tr').allTextContents();
      assert.equal(popup.length,catalog.years.length);
      assert.equal(await page.locator('#popupChart > div').count(),catalog.years.length);
      assert.equal(await page.locator('#question').inputValue(),before);
      assert.equal(page.url(),url);
      await page.keyboard.press('Escape');
      assert.equal(await page.locator('#historyDialog').isVisible(),false);
      await page.locator('#question').selectOption(key);
      await page.waitForFunction(k=>new URLSearchParams(location.search).get('question')===k,key);
      assert.deepEqual(await page.locator('#historyRows tr').allTextContents(),popup);
      await icon.click();
      await page.waitForFunction(()=>document.querySelectorAll('#popupRows tr').length>0);
      await page.locator('#popupClose').click();
      assert.equal(await page.locator('#historyDialog').isVisible(),false);
   }
   if(name==='locality.html'){
      await page.waitForFunction(()=>document.querySelectorAll('#geoRows tr').length>0,{},{timeout:180000});
      assert(await page.locator('#geoRows tr').count()>0);
      for(const pair of ['100-110','110-120','100-120']){
        await page.locator('#geoPair').selectOption(pair);
        assert(await page.locator('#geoRows tr').count()>0);
        for(const ref of ['pop10','pop25','pop20']){
          await page.locator('#geoPeers').selectOption(ref);
          assert.equal(await page.locator('#geoRows tr').count(),await page.locator('#geoSensitivity tr').count());
        }
      }
      await page.locator('#geoFilter').selectOption('separated');
      assert((await page.locator('#geoRows tr').evaluateAll(nodes=>nodes.map(n=>n.dataset.interval))).every(c=>['above','below'].includes(c)));
      await page.locator('#geoFilter').selectOption('all');
      assert(await page.locator('#geoRows tr').count()>0);
   }
   assert.equal(await page.locator('body>header').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(255, 255, 255)');
   assert.equal(await page.locator('nav a[aria-current="page"]').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(0, 90, 167)');
   if(['index.html','summary.html'].includes(name)){
      const search=page.locator('#resultSearch'),rows=page.locator('#rows tr'),initial=await rows.count();
      assert(initial>0);
      const source=await rows.evaluateAll(rs=>rs.map(r=>({theme:r.cells[0].textContent,question:r.cells[1].textContent})));
      const query=source[0].theme.toLocaleUpperCase('sv-SE');
      await search.fill(query);
      const expected=source.filter(r=>query.toLocaleLowerCase('sv-SE').split(/\s+/).every(t=>(r.theme+' '+r.question).toLocaleLowerCase('sv-SE').includes(t))).length;
      assert.equal(await page.locator('#rows tr:not([hidden])').count(),expected);
      await search.fill('zzzz_no_matching_question_zzzz');
      assert.equal(await page.locator('#rows tr:not([hidden])').count(),0);
      assert(await page.locator('#resultSearchEmpty').isVisible());
      if(name==='index.html')assert(await page.locator('#export').isDisabled());
      await page.locator('#clearResultSearch').click();
      assert.equal(await page.locator('#rows tr:not([hidden])').count(),initial);
      assert.equal(await search.inputValue(),'');
   }
   if(name==='summary.html'){
      const year=page.locator('#year'),from=page.locator('#from'),first=catalog.years[0],second=catalog.years[1],latest=catalog.years.at(-1),previous=catalog.years.at(-2);
      await year.selectOption(latest);
      assert(await from.locator('option[value="'+latest+'"]').isDisabled());
      assert(await year.locator('option[value="'+first+'"]').isDisabled());
      await from.selectOption(previous);
      await page.waitForFunction(v=>new URLSearchParams(location.search).get('from')===v,previous);
      await year.selectOption(second);
      await page.waitForFunction(v=>new URLSearchParams(location.search).get('year')===v,second);
      assert.equal(await from.inputValue(),first);
      assert.equal(await from.locator('option:disabled').count(),catalog.years.length-1);
      assert((await page.locator('#yearNote').textContent()).includes('Jämförelseåret ändrades'));
      await year.selectOption(latest);
      await page.waitForFunction(v=>new URLSearchParams(location.search).get('year')===v,latest);
      assert.equal(await from.locator('option:disabled').count(),1);
      await page.goto('http://127.0.0.1:8000/summary.html?region=2580&year='+first+'&from='+first,{waitUntil:'domcontentloaded'});
      await page.waitForFunction(v=>new URLSearchParams(location.search).get('year')===v&&document.querySelectorAll('#rows tr').length>0,second,{timeout:180000});
      assert.equal(await from.inputValue(),first);
   }
   if(name==='index.html'){
      const themes=await page.locator('#rows tr').evaluateAll(rs=>rs.map(r=>({n:r.cells.length,theme:r.cells[0].dataset.theme,label:r.cells[0].textContent,color:r.cells[0].style.backgroundColor,question:r.cells[1].textContent})));
      assert(themes.length>0);
      assert(themes.every(x=>x.n===4&&x.label===catalog.tables[x.theme]&&x.color&&x.question));
      for(const x of themes)assert(themes.filter(y=>y.theme===x.theme).every(y=>y.color===x.color));
      const themeHeader=page.locator('#results thead th').first();
      await themeHeader.click();
      const names=await page.locator('#rows tr').evaluateAll(rs=>rs.map(r=>r.cells[0].textContent));
      assert(names.every((v,i)=>!i||names[i-1].localeCompare(v,'sv-SE',{numeric:true,sensitivity:'base'})<=0));
   }
   if(name==='ranking.html'){
      async function verifyMunicipalChart(){
        const bars=await page.locator('#municipalPlot .municipal-hit').evaluateAll(gs=>gs.map(g=>({region:g.dataset.region,value:Number(g.dataset.value),rank:Number(g.dataset.rank),highlight:!!g.querySelector('.municipal-bar.lulea'),label:g.getAttribute('aria-label')})));
        const table=await page.locator('#ranking tr').evaluateAll(rs=>rs.map(r=>({value:Number(r.cells[2].dataset.sortValue),rank:Number(r.cells[0].textContent)})));
        assert(bars.length>0);
        assert.deepEqual(bars.map(({value,rank})=>({value,rank})),table);
        assert.equal(new Set(bars.map(x=>x.region)).size,bars.length);
        assert(bars.every(x=>x.highlight===(x.region==='2580')&&x.label.includes('Percentil:')));
        assert.equal(await page.locator('#municipalChart').evaluate(e=>e.scrollHeight<=e.clientHeight&&e.scrollWidth<=e.clientWidth),true);
        return bars;
      }
      const initialBars=await verifyMunicipalChart();
      async function verifyNational(){
        const p=await page.evaluate(()=>Object.fromEntries(['year','question','background','theme','region'].map(k=>[k,document.getElementById(k).value])));
        const q=catalog.questions[p.question];
        const cube=JSON.parse(fs.readFileSync('site-data/'+q.files[p.year],'utf8'));
        const value=cube.regions['00']?.result?.[cube.backgrounds.indexOf(p.background)];
        const national=page.locator('#municipalPlot .national-hit');
        assert.equal(await national.count(),Number.isFinite(value)?1:0);
        if(Number.isFinite(value))assert.equal(Number(await national.getAttribute('data-value')),value);
        assert.equal(await page.locator('#municipalChartTitle').textContent(),catalog.tables[q.table]+': '+q.label.trim().charAt(0).toLocaleUpperCase('sv-SE')+q.label.trim().slice(1));
      }
      await verifyNational();
      const firstBar=page.locator('#municipalPlot .municipal-hit').first();
      await firstBar.focus();
      assert(await page.locator('#municipalTooltip').isVisible());
      assert((await page.locator('#municipalTooltip').textContent()).includes('Placering:'));
      await firstBar.evaluate(e=>e.blur());
      const history=page.locator('#history tr');
      const profiles=await history.evaluateAll(rs=>rs.map(r=>({rank:r.cells[1].textContent,rankPos:r.cells[1].querySelector('.position-marker')?.style.left,pct:r.cells[4].textContent,pctPos:r.cells[4].querySelector('.position-marker')?.style.left})));
      assert(profiles.some(x=>x.rankPos&&x.pctPos));
      for(const x of profiles){
        if(x.rankPos){const [rank,n]=x.rank.split('/').map(Number);assert(Math.abs(parseFloat(x.rankPos)-(n>1?100*(n-rank)/(n-1):50))<.001)}
        if(x.pctPos)assert(Math.abs(parseFloat(x.pctPos)-parseFloat(x.pct.replace(',','.')))<.011);
      }
      await page.locator('#direction').selectOption('asc');
      await page.waitForFunction(()=>new URLSearchParams(location.search).get('direction')==='asc');
      const ascendingBars=await verifyMunicipalChart();
      assert(ascendingBars.every((x,i)=>!i||x.value>=ascendingBars[i-1].value));
      assert.equal(ascendingBars.length,initialBars.length);
      assert(await page.locator('#history td:nth-child(2) .position-track[data-direction="asc"]').count()>0);
      assert(await page.locator('#history td:nth-child(5) .position-track[data-direction="desc"]').count()>0);
      await page.locator('#direction').selectOption('desc');
      await page.waitForFunction(()=>new URLSearchParams(location.search).get('direction')==='desc');
      const rows=page.locator('#ranking tr'),header=page.locator('table').filter({has:page.locator('#ranking')}).locator('thead th').nth(2);
      assert.equal(await page.locator('#ranking .ranking-track').count(),await rows.count());
      const values=()=>rows.evaluateAll(rs=>rs.map(r=>Number(r.cells[2].dataset.sortValue)));
      await header.click();let asc=await values();assert(asc.every((v,i)=>!i||v>=asc[i-1]));
      await header.click();let desc=await values();assert(desc.every((v,i)=>!i||v<=desc[i-1]));
      await header.press('Enter');assert.deepEqual(await values(),asc);
      const names=page.locator('table').filter({has:page.locator('#ranking')}).locator('thead th').nth(1);
      await names.click();const ns=await rows.evaluateAll(rs=>rs.map(r=>r.cells[1].textContent));assert(ns.every((v,i)=>!i||ns[i-1].localeCompare(v,'sv-SE',{numeric:true,sensitivity:'base'})<=0));
      await names.click();assert.equal(await names.getAttribute('aria-sort'),'descending');
      // Question distribution comparison: check published data independently of ranking sort.
      await page.locator('#questionDistStart').click();
      await page.waitForFunction(()=>document.getElementById('questionDistStatus').textContent.includes('frågor med beräknat mått'),null,{timeout:180000});
      assert(!(await page.locator('#questionDistStatus').textContent()).includes('kunde inte laddas'));
      const compareRows=page.locator('#questionDistChart .question-dist-row');
      assert(await compareRows.count()>0&&await compareRows.count()<=10);
      const current=await page.evaluate(()=>Object.fromEntries(['year','question','background'].map(k=>[k,document.getElementById(k).value])));
      const q=catalog.questions[current.question],cube=JSON.parse(fs.readFileSync('site-data/'+q.files[current.year],'utf8'));
      const bi=cube.backgrounds.indexOf(current.background);
      const municipalValues=Object.entries(cube.regions).filter(([r])=>/^(01|03|04|05|06|07|08|09|10|12|13|14|17|18|19|20|21|22|23|24|25)[0-9]{2}$/.test(r)&&!r.endsWith('00')).map(([r,v])=>v.result?.[bi]).filter(Number.isFinite).sort((a,b)=>a-b);
      const qtl=p=>{const i=(municipalValues.length-1)*p,j=Math.floor(i);return municipalValues[j]+(municipalValues[Math.min(j+1,municipalValues.length-1)]-municipalValues[j])*(i-j)};
      const lo=qtl(.2)-qtl(.05),mid=qtl(.575)-qtl(.425),hi=qtl(.95)-qtl(.8);
      await page.locator('#questionDistSearch').fill(q.label);
      const match=compareRows.filter({has:page.locator('button',{hasText:q.label})}).and(page.locator('[data-question="'+current.question+'"]'));
      assert.equal(await match.count(),1);
      assert.equal(Number(await match.getAttribute('data-n')),municipalValues.length);
      assert(Math.abs(Number(await match.getAttribute('data-value'))-(qtl(.9)-qtl(.1)))<1e-8);
      for(const [metric,expected] of [['concentration',mid>1e-8?(lo+hi)/2/mid:null],['asymmetry',hi>1e-8?lo/hi:null]]){
       await page.locator('#questionDistMetric').selectOption(metric);
       if(expected===null)assert.equal(await match.count(),0);
       else assert(Math.abs(Number(await match.getAttribute('data-value'))-expected)<1e-8);
      }
      await page.locator('#questionDistMetric').selectOption('spread');
      await page.locator('#questionDistSearch').fill('');
      const vals=()=>compareRows.evaluateAll(rs=>rs.map(r=>Number(r.dataset.value)));
      let cv=await vals();assert(cv.every((v,i)=>!i||v<=cv[i-1]));
      if(await page.locator('#questionDistNext').isEnabled()){
       await page.locator('#questionDistNext').click();assert((await page.locator('#questionDistPage').textContent()).startsWith('11'));
       await page.locator('#questionDistPrev').click();
      }
      await page.locator('#questionDistOrder').selectOption('asc');cv=await vals();assert(cv.every((v,i)=>!i||v>=cv[i-1]));
      await page.locator('#questionDistOrder').selectOption('desc');
      // The scatter must include every eligible question, even with an undefined ratio.
      const scatter=page.locator('#questionScatterPlot'),points=scatter.locator('.scatter-point');
      const referencePoints=[];
      for(const [id,question] of Object.entries(catalog.questions)){
       if(!question.files[current.year])continue;
       const data=JSON.parse(fs.readFileSync('site-data/'+question.files[current.year],'utf8'));
       const idx=data.backgrounds.indexOf(current.background);
       const v=Object.entries(data.regions).filter(([r])=>/^(01|03|04|05|06|07|08|09|10|12|13|14|17|18|19|20|21|22|23|24|25)[0-9]{2}$/.test(r)&&!r.endsWith('00')).map(([r,o])=>o.result?.[idx]).filter(Number.isFinite).sort((a,b)=>a-b);
       if(v.length<20)continue;
       const quantile=p=>{const i=(v.length-1)*p,j=Math.floor(i);return v[j]+(v[Math.min(j+1,v.length-1)]-v[j])*(i-j)};
       referencePoints.push({id,x:quantile(.9)-quantile(.1),y:quantile(.5)});
      }
      const medianOf=values=>{const v=[...values].sort((a,b)=>a-b);return (v[Math.floor((v.length-1)/2)]+v[Math.floor(v.length/2)])/2};
      const rx=medianOf(referencePoints.map(p=>p.x)),ry=medianOf(referencePoints.map(p=>p.y));
      assert(Math.abs(Number(await scatter.getAttribute('data-reference-x'))-rx)<1e-8);
      assert(Math.abs(Number(await scatter.getAttribute('data-reference-y'))-ry)<1e-8);
      const actual=await points.evaluateAll(gs=>gs.map(g=>({id:g.dataset.question,x:Number(g.dataset.spread),y:Number(g.dataset.median),field:Number(g.dataset.field)})));
      assert.equal(actual.length,referencePoints.length);
      const counts=[0,0,0,0];
      for(const p of referencePoints){
       const a=actual.find(x=>x.id===p.id);assert(a);
       assert(Math.abs(a.x-p.x)<1e-8&&Math.abs(a.y-p.y)<1e-8);
       const field=(p.y>=ry?0:2)+(p.x>=rx?1:0);assert.equal(a.field,field);counts[field]++;
      }
      assert.deepEqual(await page.locator('#questionScatterFields > div').evaluateAll(ds=>ds.map(d=>Number(d.dataset.count))),counts);
      assert.equal(await points.filter({has:page.locator('circle')}).count(),referencePoints.length);
      assert.equal(await scatter.locator('.scatter-point.current').getAttribute('data-question'),current.question);
      await page.locator('#questionDistSearch').fill(q.label);
      assert.equal(await points.count(),referencePoints.length);
      assert.equal(Number(await scatter.getAttribute('data-reference-x')),rx);
      assert.equal(Number(await scatter.getAttribute('data-reference-y')),ry);
      assert.equal(await scatter.locator('[data-question="'+current.question+'"]').getAttribute('data-match'),'true');
      await page.locator('#questionDistSearch').fill('');
      const focusPoint=scatter.locator('[data-question="'+current.question+'"]');
      await focusPoint.focus();assert((await page.locator('#questionScatterDetail').textContent()).includes(q.label));
      assert(await page.locator('#questionScatterDetail button').isVisible());
      await focusPoint.evaluate(e=>e.blur());
      // Stability: independently calculate the same municipalities across every year.
      await page.locator('#stabilityStart').click();
      await page.waitForFunction(()=>document.getElementById('stabilityStatus').textContent.includes('frågor jämförbara över hela perioden'),null,{timeout:180000});
      assert(!(await page.locator('#stabilityStatus').textContent()).includes('kunde inte laddas'));
      const years=[...catalog.years].sort(),historyRows=page.locator('#stabilityHistory tr');
      const referenceRaw=[];
      for(const [id,question] of Object.entries(catalog.questions)){
       if(!years.every(y=>question.files[y]))continue;
       const series=years.map(y=>{
        const data=JSON.parse(fs.readFileSync('site-data/'+question.files[y],'utf8')),idx=data.backgrounds.indexOf(current.background);
        return new Map(Object.entries(data.regions).filter(([r])=>/^(01|03|04|05|06|07|08|09|10|12|13|14|17|18|19|20|21|22|23|24|25)[0-9]{2}$/.test(r)&&!r.endsWith('00')).map(([r,o])=>[r,o.result?.[idx]]).filter(([r,v])=>Number.isFinite(v)));
       });
       const common=[...series[0].keys()].filter(r=>series.every(m=>m.has(r)));
       referenceRaw.push({id,series,common});
      }
      function expectedStability(matched){
       const eligible=referenceRaw.filter(x=>matched?x.common.length>=20:x.series.every(m=>m.size>=20)).map(x=>({...x,values:x.series.map(m=>{
        const v=(matched?x.common.map(r=>m.get(r)):[...m.values()]).sort((a,b)=>a-b);
        const q=p=>{const i=(v.length-1)*p,j=Math.floor(i);return v[j]+(v[Math.min(j+1,v.length-1)]-v[j])*(i-j)};
        const low=q(.2)-q(.05),mid=q(.575)-q(.425),high=q(.95)-q(.8);
        return {n:v.length,spread:q(.9)-q(.1),median:q(.5),concentration:mid>1e-8?(low+high)/2/mid:null,asymmetry:high>1e-8?low/high:null};
       })}));
       const refs=years.map((y,i)=>({x:medianOf(eligible.map(x=>x.values[i].spread)),y:medianOf(eligible.map(x=>x.values[i].median))}));
       return {eligible,refs};
      }
      async function verifyStability(matched){
       const e=expectedStability(matched),selected=e.eligible.find(x=>x.id===current.question);
       assert((await page.locator('#stabilityStatus').textContent()).includes(e.eligible.length+' av '));
       assert(selected,'Selected default question must have enough municipalities in both modes');
       assert.equal(await historyRows.count(),years.length);
       const actual=await historyRows.evaluateAll(rs=>rs.map(r=>({...r.dataset})));
       for(let i=0;i<years.length;i++){
        const a=actual[i],v=selected.values[i],ref=e.refs[i];
        assert.equal(a.year,years[i]);assert.equal(Number(a.n),v.n);
        for(const k of ['spread','median','concentration','asymmetry']){
         if(v[k]===null)assert.equal(a[k],'');
         else assert(Math.abs(Number(a[k])-v[k])<1e-8);
        }
        assert(Math.abs(Number(a.refX)-ref.x)<1e-8&&Math.abs(Number(a.refY)-ref.y)<1e-8);
        assert.equal(Number(a.field),(v.median>=ref.y?0:2)+(v.spread>=ref.x?1:0));
       }
       assert.equal(await page.locator('#stabilityCharts svg[data-metric="median"] circle').count(),years.length);
       assert.equal(await page.locator('#stabilityPath > span').count(),years.length);
       const table=page.locator('#stabilityRows tr');assert(await table.count()>0&&await table.count()<=10);
       await page.locator('#stabilitySearch').fill(q.label);
       const row=table.and(page.locator('[data-question="'+current.question+'"]'));
       assert.equal(await row.count(),1);
       await page.locator('#stabilitySort').selectOption('spread');
       const sv=selected.values.map(v=>v.spread);
       assert(Math.abs(Number(await row.getAttribute('data-value'))-(Math.max(...sv)-Math.min(...sv)))<1e-8);
       await page.locator('#stabilitySearch').fill('');
       await page.locator('#stabilitySort').selectOption('shape');
      }
      await verifyStability(true);
      await page.locator('#stabilityCohort').selectOption('annual');
      await verifyStability(false);
      await page.locator('#stabilityCohort').selectOption('matched');

      // Graphic character profile: all controls must match the precomputed audit.
      await page.waitForFunction(()=>!document.getElementById('characterPanel').hidden,null,{timeout:180000});
      const character=JSON.parse(fs.readFileSync('site-data/question-character.json','utf8'));
      const profile=character.questions[current.question],ny=character.years.length;
      assert(profile);
      assert((await page.locator('#characterTitle').textContent()).includes(q.label));
      assert.equal(await page.locator('#characterPatterns .char-profile-card').count(),6);
      assert.equal(await page.locator('#characterPanels [data-panel]').count(),6);
      assert.equal(await page.locator('#characterPanels .char-heat-cell').count(),24);
      assert.equal(await page.locator('#characterSection table').count(),0);
      async function verifyCharacter(prof,strict,clip){
       const lower=prof.asymmetry.find(x=>x.side==='lower'&&x.strict===strict),upper=prof.asymmetry.find(x=>x.side==='upper'&&x.strict===strict);
       for(const p of prof.patterns){
        const card=page.locator('#characterPatterns [data-pattern="'+p.pattern+'"]'),x=p.pattern==='lower_tail'?lower:p.pattern==='upper_tail'?upper:null;
        const raw=strict?p.strict_robust:p.robust,log=x?.transformed[clip].robust;
        const state=!p.complete||(x&&!x.transformed[clip].complete)?'missing':x?(raw&&log?'both':raw?'raw-only':log?'logit-only':'none'):raw?'raw-only-metric':'none';
        assert.equal(await card.getAttribute('data-robust'),String(raw));
        assert.equal(await card.getAttribute('data-state'),state);
        assert.equal(await card.getAttribute('data-min'),p.complete?String(strict?p.strictMin:p.min):'');
        assert.equal(await card.getAttribute('data-total'),p.complete?String(strict?p.strictTotal:p.total):'');
        const expected=p.complete?(strict?p.strictMin:p.min)/ny*100:0;
        assert(Math.abs(parseFloat(await card.locator('.char-track i').evaluate(e=>e.style.width))-expected)<0.001);
       }
       for(const k of character.keys){
        for(const [side,scale,x] of [['lower','raw',lower.raw],['lower','logit',lower.transformed[clip]],['upper','raw',upper.raw],['upper','logit',upper.transformed[clip]]]){
         const p=x.panels.find(z=>z.key===k),cell=page.locator('#characterPanels [data-panel="'+k+'"] [data-side="'+side+'"][data-scale="'+scale+'"]'),valid=p.valid===ny;
         assert.equal(await cell.textContent(),valid?p.hits+'/'+ny:'–');
         assert.equal(await cell.getAttribute('data-valid'),String(valid));
         assert.equal(await cell.getAttribute('data-pass'),String(valid&&p.hits>=character.required));
        }
       }
       const sum=x=>x.complete?String(x.panels.reduce((s,p)=>s+p.hits,0)):'';
       const values=await page.locator('#characterScale .char-compare-line').evaluateAll(es=>es.map(e=>e.dataset.value));
       assert.deepEqual(values,[sum(lower.raw),sum(lower.transformed[clip]),sum(upper.raw),sum(upper.transformed[clip])]);
       const groups=character.robustness.filter(x=>x.strict===strict&&String(x.clip)===clip);
       const expected=groups.flatMap(x=>x.both.map(z=>z.id)).sort();
       const actual=await page.locator('#characterPersistent button').evaluateAll(bs=>bs.map(b=>b.dataset.question).sort());
       assert.deepEqual(actual,expected);
       const totals=await page.locator('#characterOverall .char-compare-line').evaluateAll(es=>es.map(e=>Number(e.dataset.value)));
       assert.deepEqual(totals,groups.flatMap(x=>[x.raw,x.logit]));
       const activeYear=await page.locator('#year').inputValue(),activeGroup=await page.locator('#background').inputValue(),series=prof.series[activeGroup+'|annual'];
       if(series&&character.years.includes(activeYear)){
        assert.equal(await page.locator('#characterMetrics .char-spark-card').count(),4);
        for(const metric of ['median','spread','concentration','asymmetry']){
         const card=page.locator('#characterMetrics [data-metric="'+metric+'"]');
         const explanation=card.locator('.char-metric-explanation');
         assert.equal(await explanation.count(),metric==='median'?0:1);
         if(metric!=='median')assert((await explanation.textContent()).trim().length>40);
         const expected=[series.map(z=>metric==='median'?z.median:z.raw[metric])];
         if(metric!=='median')expected.push(series.map(z=>z.logit[clip][metric]));
         const actual=await card.locator('svg').evaluateAll(svgs=>svgs.map(s=>[...s.querySelectorAll('circle')].map(e=>({year:e.dataset.year,value:Number(e.dataset.value)}))));
         assert.deepEqual(actual,expected.map(v=>v.flatMap((x,i)=>Number.isFinite(x)?[{year:String(character.years[i]),value:x}]:[])));
        }
       }
      }
      for(const strict of [false,true]){
       await page.locator('#characterStrict').selectOption(strict?'strict':'ordinary');
       for(const clip of ['0.1','0.5','1']){
        await page.locator('#characterClip').selectOption(clip);
        await verifyCharacter(profile,strict,clip);
       }
      }
      // A real question with a changed heatmap: ensure changing clip changes the graphical cells.
      const visibleHits=x=>x.panels.map(p=>p.valid===ny?p.hits+'/'+ny:'–');
      const candidate=Object.entries(character.questions).find(([id,p])=>p.asymmetry.some(x=>!x.strict&&JSON.stringify(visibleHits(x.transformed['0.1']))!==JSON.stringify(visibleHits(x.transformed['1']))));
      if(candidate){
       const [id,p]=candidate;
       await page.locator('#theme').selectOption(catalog.questions[id].table);
       await page.locator('#question').selectOption(id);
       await page.waitForFunction(label=>document.getElementById('characterTitle').textContent==='Vald fråga: '+label,catalog.questions[id].label,{timeout:180000});
       await page.locator('#characterStrict').selectOption('ordinary');
       await page.locator('#characterClip').selectOption('0.1');
       await verifyCharacter(p,false,'0.1');
       const before=await page.locator('#characterPanels [data-scale="logit"]').allTextContents();
       await page.locator('#characterClip').selectOption('1');
       await verifyCharacter(p,false,'1');
       const after=await page.locator('#characterPanels [data-scale="logit"]').allTextContents();
       assert.notDeepEqual(before,after,'Logit clipping must update graphical cells when audit values differ');
       await page.locator('#theme').selectOption(q.table);
       await page.locator('#question').selectOption(current.question);
      }
      await page.locator('#characterStrict').selectOption('ordinary');
      await page.locator('#characterClip').selectOption('0.5');




   }
   const expectedNav=[...pages,'report.html','similarity.html','time.html'].sort();
   const actualNav=await page.locator('header nav a[href$=".html"]').evaluateAll(a=>a.map(x=>x.getAttribute('href')).sort());
   assert.deepEqual(actualNav,expectedNav,'Main navigation must contain every analysis page and the annual report exactly once');
   const year=page.locator('#year');
   if(await year.count()){
      const targetYear=name==='summary.html'?catalog.years[1]:'2021';
      await year.selectOption(targetYear);
      await page.waitForFunction(y=>new URLSearchParams(location.search).get('year')===y,targetYear,{timeout:180000});
   }
   await page.evaluate(()=>performance.clearResourceTimings());
   start=performance.now();
   const theme=page.locator('#theme');
   assert.equal(await theme.locator('option[value="TAB4470"]').textContent(),'Skola och omsorg');
   await theme.selectOption('TAB4470');
   await page.waitForFunction(()=>new URLSearchParams(location.search).get('theme')==='TAB4470',{},{timeout:180000});
   await snapshot('theme_change');
   assert.equal(await page.locator('#region').inputValue(),'2580');
   const intervalGroups={'gender.html':['000','020','010'],'age.html':['000','030','040','050','060'],'income.html':['000','170','180','190'],'locality.html':['000','100','110','120']};
   if(intervalGroups[name]){
      const selected=await page.evaluate(()=>Object.fromEntries(['region','year','question'].map(k=>[k,document.getElementById(k).value])));
      const q=catalog.questions[selected.question];
      const cube=JSON.parse(fs.readFileSync('site-data/'+q.files[selected.year],'utf8'));
      const row=cube.regions[selected.region];
      const result=b=>{const i=cube.backgrounds.indexOf(b);return [row?.result?.[i]??null,row?.uncertainty?.[i]??null]};
      const ref=result('000');
      const groups=page.locator('#intervalChart svg g[data-background]');
      assert.deepEqual(await groups.evaluateAll(gs=>gs.map(g=>g.dataset.background)),intervalGroups[name]);
      for(const b of intervalGroups[name]){
        const [v,u]=result(b),[t,tu]=ref;
        const expected=b==='000'?'reference':![v,u,t,tu].every(Number.isFinite)?'missing':v-u>t+tu+1e-9?'above':v+u<t-tu-1e-9?'below':'overlap';
        const g=page.locator('#intervalChart g[data-background="'+b+'"]');
        assert.equal(await g.getAttribute('data-interval'),expected);
        assert.equal(await g.locator('circle').count(),Number.isFinite(v)?1:0);
        if(Number.isFinite(v))assert(Math.abs(Number(await g.locator('circle').getAttribute('cx'))-(300+Math.max(0,Math.min(100,v))*5.2))<1e-6);
        assert.equal(await g.locator('line').count(),Number.isFinite(v)&&Number.isFinite(u)?3:0);
      }
      assert((await page.locator('#intervalQuestion').textContent()).includes(q.label));
   }
   const region=page.locator('.search-wrap').filter({has:page.locator('#region')});
   start=performance.now();
   await region.locator('.search-toggle').click();
   await region.locator('input').fill('Boden');
   await region.locator('.search-options button').filter({hasText:/Boden/}).first().click();
   await page.waitForFunction(()=>new URLSearchParams(location.search).get('region')==='2582',{},{timeout:180000});
   await snapshot('region_change_to_boden');
   if(name==='ranking.html'){
      assert.equal(await page.locator('#municipalPlot .municipal-hit').count(),await page.locator('#ranking tr').count());
      assert.equal(await page.locator('#municipalPlot .municipal-hit:not([data-region="2580"]) .lulea').count(),0);
      assert.equal(await page.locator('#municipalPlot [data-region="2580"] .lulea').count(),await page.locator('#municipalPlot [data-region="2580"]').count());
      assert.equal(await page.locator('#municipalPlot [data-region="2582"] .selected').count(),await page.locator('#municipalPlot [data-region="2582"]').count());
      assert(await page.locator('#selectedLegend').isVisible());
   }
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
   if(['trends.html','background.html','gender.html','age.html','income.html','locality.html','summary.html','skr.html'].includes(name)){
      assert((await page.locator('.unit-note').textContent()).includes('procentenheter'));
      assert(!/\bpp\b/.test(await page.locator('main').innerText()));
   }
   if(name==='summary.html'){
      const state=await page.evaluate(()=>Object.fromEntries(['region','year','from','reference'].map(k=>[k,document.getElementById(k).value])));
      const cur=JSON.parse(fs.readFileSync('site-data/summary/'+state.year+'.json','utf8')),prev=JSON.parse(fs.readFileSync('site-data/summary/'+state.from+'.json','utf8'));
      const visual=await page.locator('#rows tr').evaluateAll(rs=>rs.map(r=>({key:r.dataset.question,n:r.cells.length,theme:r.cells[0].dataset.theme,color:r.cells[0].style.backgroundColor,values:[2,3,5,6,9].map(i=>r.cells[i].dataset.sortValue??null),profiles:[2,3,5,6,9].map(i=>!!r.cells[i].querySelector('.summary-track'))})));
      assert(visual.length>0);
      for(const row of visual){
        assert.equal(row.n,12);assert.equal(row.theme,catalog.questions[row.key].table);assert(row.color);
        const x=cur[row.key],v=x?.values[state.region]??null,old=prev[row.key]?.values[state.region]??null,med=x?.median??null;
        const expected=[v,med,v!==null&&med!==null?v-med:null,v===null?null:1+Object.values(x.values).filter(z=>z>v).length,v!==null&&old!==null&&state.from!==state.year&&!/korruption/i.test(catalog.questions[row.key].label)?v-old:null];
        assert.deepEqual(row.values,expected.map(v=>v===null?null:String(v)));
        assert.deepEqual(row.profiles,expected.map(Number.isFinite));
      }
      const sections=page.locator('section[data-collapse]');
      assert.equal(await sections.count(),7);
      const toggle=page.locator('section[data-collapse="top"] .collapse-toggle');
      await toggle.click();
      assert.equal(await toggle.getAttribute('aria-expanded'),'false');
      assert.equal(await page.locator('#topSection .collapse-content').isVisible(),false);
      await toggle.click();
      assert.equal(await toggle.getAttribute('aria-expanded'),'true');
      assert.equal(await page.locator('#topSection .collapse-content').isVisible(),true);
      await page.waitForFunction(()=>document.querySelectorAll('#findingsTop .top-panel').length===2,{},{timeout:180000});
      assert.equal(await page.locator('#findingsGroups').count(),0);
      assert.equal(await page.locator('#geoSection').count(),0);
      // The generic year test selects the earliest valid two-year comparison.
      assert.equal(await page.locator('#from').inputValue(),catalog.years[0]);
      assert.equal(await page.locator('#year').inputValue(),catalog.years[1]);
      assert(await page.locator('#quadrantPlot circle[data-question]').count()>0);
      const latest=catalog.years.at(-1);
      await page.locator('#year').selectOption(latest);
      await page.waitForFunction(y=>new URLSearchParams(location.search).get('year')===y,latest);
      assert(await page.locator('#quadrantPlot circle[data-question]').count()>0);
      await page.locator('#theme').selectOption('');
      await page.waitForFunction(()=>new URLSearchParams(location.search).get('theme')==='',{},{timeout:180000});
      assert.equal(await page.locator('#topCharts .top-panel').count(),4);
      for(const [id,sign] of [['strength',1],['weakness',-1],['improvement',1],['decline',-1]]){
        const items=await page.locator('#topCharts [data-chart="'+id+'"] .top-item').evaluateAll(nodes=>nodes.map(n=>Number(n.dataset.value)));
        assert(items.length<=10);
        assert(items.every(v=>Number.isFinite(v)&&sign*v>0));
        assert(items.every((v,i)=>i===0||sign*items[i-1]>=sign*v));
      }
      await page.locator('#reference').selectOption('pop20');
      await page.waitForFunction(()=>new URLSearchParams(location.search).get('reference')==='pop20');
      const populationForYear=JSON.parse(fs.readFileSync('site-data/population.json','utf8')).years[latest];
      assert.equal(await page.locator('#populationRows tr').count(),populationForYear?20:0);
      await page.locator('#reference').selectOption('all');
      await page.waitForFunction(()=>new URLSearchParams(location.search).get('reference')==='all');
      const strengthBefore=await page.locator('#topCharts [data-chart="strength"] .top-item').evaluateAll(nodes=>nodes.map(n=>n.dataset.question));
      assert((await page.locator('#uncertaintyCounts').textContent()).includes('bedömbara'));
      await page.locator('#changeFilter').selectOption('separated');
      await page.waitForFunction(()=>new URLSearchParams(location.search).get('changeFilter')==='separated');
      for(const selector of ['#rows tr','#topCharts [data-chart="improvement"] .top-item','#topCharts [data-chart="decline"] .top-item','#quadrantPlot circle[data-question]']){
        const classes=await page.locator(selector).evaluateAll(nodes=>nodes.map(n=>n.dataset.interval));
        assert(classes.every(c=>['above','below'].includes(c)),selector);
      }
      assert.deepEqual(await page.locator('#topCharts [data-chart="strength"] .top-item').evaluateAll(nodes=>nodes.map(n=>n.dataset.question)),strengthBefore);
      await page.locator('#changeFilter').selectOption('all');
      await page.waitForFunction(()=>new URLSearchParams(location.search).get('changeFilter')==='all');
      const baseCount=await page.locator('#rows tr').count();
      const threshold=await page.evaluate(()=>({positive:robustChange(40,5,5,112),negative:robustChange(10,5,5,112),missing:robustChange(null,5,5,112),zero:robustChange(20,0,5,112)}));
      assert.deepEqual(threshold,{positive:true,negative:false,missing:null,zero:null});
      await page.locator('#changeFilter').selectOption('robust');
      await page.waitForFunction(()=>new URLSearchParams(location.search).get('changeFilter')==='robust');
      for(const selector of ['#rows tr','#topCharts [data-chart="improvement"] .top-item','#topCharts [data-chart="decline"] .top-item','#quadrantPlot circle[data-question]']){
        const states=await page.locator(selector).evaluateAll(nodes=>nodes.map(n=>n.dataset.robust));
        assert(states.every(v=>v==='true'),selector);
      }
      assert(await page.locator('#rows tr').count()<=baseCount);
      await page.locator('#changeFilter').selectOption('all');
      await page.waitForFunction(()=>new URLSearchParams(location.search).get('changeFilter')==='all');
      assert.equal(await page.locator('#rows tr').count(),baseCount);
      const dots=page.locator('#quadrantPlot circle[data-question]');
      assert(await dots.count()>0);
      await dots.first().focus();
      await dots.first().press('Enter');
      assert.equal(await page.locator('#pointDetail a').count(),1);
      await page.locator('#quadrant').selectOption('weak');
      assert((await dots.evaluateAll(nodes=>nodes.map(n=>n.getAttribute('aria-label')))).every(Boolean));
      await page.locator('#quadrant').selectOption('all');
      assert(await dots.count()>0);
   }
   if(name==='trends.html'){
      await page.locator('#compare').selectOption('2582');
      await page.waitForFunction(()=>new URLSearchParams(location.search).get('compare')==='2582');
      for(const bg of ['000','020','030','170']){
        await page.locator('#background').selectOption(bg);
        await page.waitForFunction(b=>new URLSearchParams(location.search).get('background')===b,bg);
        const rows=await page.locator('#history tr').evaluateAll(nodes=>nodes.map(n=>({c:n.dataset.interval,values:[...n.cells].map(x=>x.textContent)})));
        assert(rows.every(r=>['above','below','overlap','missing'].includes(r.c)));
        assert(rows.some(r=>r.values[1].includes('±')&&r.values[2].includes('±')));
      }
      const trendYears=catalog.years.map(String).sort(),firstTrend=trendYears[0],lastTrend=trendYears.at(-1),penultimate=trendYears.at(-2);
      const verifyTimePairs=async ys=>{
        const expected=ys.slice(1).map((y,i)=>ys[i]+'|'+y);
        if(ys.length>2)expected.push(ys[0]+'|'+ys.at(-1));
        const rows=await page.locator('#changeRows tr').evaluateAll(nodes=>nodes.map(n=>({region:n.dataset.region,pair:n.dataset.from+'|'+n.dataset.to,interval:n.dataset.interval})));
        assert.equal(rows.length,expected.length*2);
        for(const region of ['2580','2582'])assert.deepEqual(rows.filter(r=>r.region===region).map(r=>r.pair),expected);
        assert(rows.every(r=>['above','below','overlap','missing'].includes(r.interval)));
      };
      await verifyTimePairs(trendYears.filter(y=>y<=defaultYear));
      await page.locator('#to').selectOption(lastTrend);await page.waitForFunction(y=>new URLSearchParams(location.search).get('to')===y,lastTrend);
      await verifyTimePairs(trendYears);
      await page.locator('#from').selectOption(penultimate);
      await page.waitForFunction(y=>new URLSearchParams(location.search).get('from')===y,penultimate);
      await verifyTimePairs(trendYears.slice(-2));
      await page.locator('#from').selectOption(lastTrend);
      await page.waitForFunction(y=>new URLSearchParams(location.search).get('from')===y,lastTrend);
      await verifyTimePairs([lastTrend]);
      await page.locator('#from').selectOption(firstTrend);
      await page.waitForFunction(y=>new URLSearchParams(location.search).get('from')===y,firstTrend);
      await verifyTimePairs(trendYears);
      await page.locator('#compare').selectOption('');
      await page.waitForFunction(()=>new URLSearchParams(location.search).get('compare')==='');
      assert((await page.locator('#history tr').evaluateAll(nodes=>nodes.map(n=>n.dataset.interval))).every(c=>c==='none'));
      assert.equal(errors.length,0,errors.join('\n'));
   }
   if(name==='background.html'){
      assert.equal(await page.locator('#intervalChart [data-background]').count(),22);
      assert.equal(await page.locator('#rows [data-interval]').count(),21);
      assert.equal(await page.locator('#intervalChart [data-background="000"]').count(),1);
      const classes=await page.locator('#rows [data-interval]').evaluateAll(nodes=>nodes.map(n=>n.dataset.interval));
      assert(classes.every(c=>['above','below','overlap','missing'].includes(c)));
      assert(classes.some(c=>c!=='missing'));
      assert.equal(await page.locator('#pairRows tr').count(),23);
      for(const [family,n] of [['gender',1],['age',6],['income',3],['education',3],['locality',3],['residence',6],['disability',1]]){
        await page.locator('#pairFamily').selectOption(family);
        await page.waitForFunction(f=>new URLSearchParams(location.search).get('pairFamily')===f,family);
        assert.equal(await page.locator('#pairRows tr').count(),n);
      }
      await page.locator('#pairFamily').selectOption('all');
      await page.waitForFunction(()=>new URLSearchParams(location.search).get('pairFamily')==='all');
      await page.locator('#pairFilter').selectOption('separated');
      await page.waitForFunction(()=>new URLSearchParams(location.search).get('pairFilter')==='separated');
      assert((await page.locator('#pairRows tr').evaluateAll(nodes=>nodes.map(n=>n.dataset.interval))).every(c=>['above','below'].includes(c)));
      await page.locator('#pairFilter').selectOption('all');
      await page.waitForFunction(()=>new URLSearchParams(location.search).get('pairFilter')==='all');
      assert.equal(await page.locator('#profileRows tr').count(),1);
      await page.locator('#theme').selectOption('');
      await page.waitForFunction(()=>new URLSearchParams(location.search).get('theme')==='');
      assert.equal(await page.locator('#profileRows tr').count(),Object.keys(catalog.tables).length);
      assert.equal(await page.locator('#themeTimeRows tr').count(),0);
      const latestYear=catalog.years.at(-1);
      await page.locator('#year').selectOption(latestYear);
      await page.waitForFunction(y=>new URLSearchParams(location.search).get('year')===y,latestYear);
      const timeRows=await page.locator('#themeTimeRows tr').evaluateAll(nodes=>nodes.map(n=>({matched:Number(n.dataset.matched),eligible:Number(n.dataset.eligible),near:Number(n.dataset.near),same:Number(n.dataset.same),far:Number(n.dataset.far)})));
      assert.equal(timeRows.length,Object.keys(catalog.tables).length);
      assert(timeRows.some(x=>x.matched>0));
      assert(timeRows.every(x=>x.matched<=x.eligible&&x.matched===x.near+x.same+x.far));
      await page.locator('#themeFrom').selectOption(latestYear);
      await page.waitForFunction(y=>new URLSearchParams(location.search).get('themeFrom')===y,latestYear);
      assert.equal(await page.locator('#themeTimeRows tr').count(),0);
      await page.locator('#themeFrom').selectOption(catalog.years[0]);
      await page.waitForFunction(y=>new URLSearchParams(location.search).get('themeFrom')===y,catalog.years[0]);
      assert.equal(await page.locator('#themeCompareRows tr').count(),0);
      await page.locator('#themeCompare').selectOption('2582');
      await page.waitForFunction(()=>new URLSearchParams(location.search).get('themeCompare')==='2582');
      const comparison=await page.locator('#themeCompareRows tr').evaluateAll(nodes=>nodes.map(n=>({matched:Number(n.dataset.matched),total:Number(n.dataset.total),less:Number(n.dataset.less),equal:Number(n.dataset.equal),more:Number(n.dataset.more)})));
      assert.equal(comparison.length,Object.keys(catalog.tables).length);
      assert(comparison.some(x=>x.matched>0));
      assert(comparison.every(x=>x.matched<=x.total&&x.matched===x.less+x.equal+x.more));
      await page.locator('#themeCompare').selectOption('2580');
      await page.waitForFunction(()=>new URLSearchParams(location.search).get('themeCompare')==='2580');
      assert.equal(await page.locator('#themeCompareRows tr').count(),0);
      await page.locator('#themeCompare').selectOption('');
      await page.waitForFunction(()=>new URLSearchParams(location.search).get('themeCompare')==='');
      const persistent=page.locator('#persistentRows tr');
      const persistentFrom=await page.locator('#themeFrom').inputValue(),persistentTo=await page.locator('#year').inputValue();
       const persistentYears=catalog.years.map(String).filter(y=>y>=persistentFrom&&y<=persistentTo);
       const patterns=await persistent.evaluateAll(nodes=>nodes.map(n=>({c:n.dataset.pattern,n:Number(n.dataset.assessed),a:Number(n.dataset.above),b:Number(n.dataset.below),intervals:[...n.querySelectorAll('td[data-interval]')].map(td=>td.dataset.interval)})));
       assert(patterns.length>0);
       for(const x of patterns){
         assert.equal(x.intervals.length,persistentYears.length);
         assert(x.intervals.every(c=>['above','below','overlap','missing'].includes(c)));
         assert.equal(x.n,x.intervals.filter(c=>c!=='missing').length);
         assert.equal(x.a,x.intervals.filter(c=>c==='above').length);
         assert.equal(x.b,x.intervals.filter(c=>c==='below').length);
         assert(x.a+x.b<=x.n&&x.n<=persistentYears.length);
       }
       assert(patterns.every(x=>x.c!=='above'||x.a>=3));
      assert(patterns.every(x=>x.c!=='below'||x.b>=3));
      for(const mode of ['below','above','mixed','all']){
        await page.locator('#persistentFilter').selectOption(mode);
        await page.waitForFunction(m=>new URLSearchParams(location.search).get('persistentFilter')===m,mode);
        if(mode!=='all')assert((await persistent.evaluateAll(nodes=>nodes.map(n=>n.dataset.pattern))).every(x=>x===mode));
      }
      assert.equal(await persistent.count(),patterns.length);
      const tc=page.locator('#themeMatrix td[data-background]');
      assert.equal(await tc.count(),Object.keys(catalog.tables).length*(Object.keys(catalog.backgrounds).length-1));
      for(const mode of ['below','above','coverage','median']){
        await page.locator('#themeMatrixMode').selectOption(mode);
        await page.waitForFunction(m=>new URLSearchParams(location.search).get('themeMatrixMode')===m,mode);
        const vals=await tc.evaluateAll(nodes=>nodes.map(n=>({v:n.dataset.value,total:Number(n.dataset.total),valid:Number(n.dataset.valid),assessed:Number(n.dataset.assessed)})));
        assert(vals.every(x=>x.assessed<=x.total&&x.valid<=x.total&&x.assessed>=0));
        if(mode!=='median')assert(vals.every(x=>x.v===''||(Number(x.v)>=0&&Number(x.v)<=100)));
      }
      const first=await tc.first().evaluate(n=>({theme:n.dataset.theme,b:n.dataset.background}));
      await tc.first().locator('button').click();
      await page.waitForFunction(x=>{const p=new URLSearchParams(location.search);return p.get('theme')===x.theme&&p.get('profileGroup')===x.b},first);
      assert.equal(await page.locator('#profileRows tr').count(),1);
      await page.locator('#theme').selectOption('');
      await page.waitForFunction(()=>new URLSearchParams(location.search).get('theme')==='');
      assert.equal(await page.locator('#profileRows tr').evaluateAll(nodes=>nodes.reduce((n,x)=>n+Number(x.dataset.total),0)),Object.keys(catalog.questions).length);
      await page.locator('#profileGroup').selectOption('170');
      await page.waitForFunction(()=>new URLSearchParams(location.search).get('profileGroup')==='170');
      assert((await page.locator('#profileRows tr').evaluateAll(nodes=>nodes.map(x=>[Number(x.dataset.valid),Number(x.dataset.total)]))).every(([n,t])=>n>=0&&n<=t));
      await page.locator('#theme').selectOption('TAB4470');
      await page.waitForFunction(()=>new URLSearchParams(location.search).get('theme')==='TAB4470');
      const cells=page.locator('#matrix td[data-background]');
      const before=await cells.count();
      assert(before>0);
      for(const mode of ['level','interval','delta']){
        await page.locator('#matrixMode').selectOption(mode);
        await page.waitForFunction(m=>new URLSearchParams(location.search).get('matrixMode')===m,mode);
        assert.equal(await cells.count(),before);
        const texts=await cells.allTextContents();
        if(mode==='interval')assert(texts.every(v=>['↑','↓','≈','–'].includes(v)));
        if(mode==='level')assert(texts.every(v=>v==='–'||v.endsWith(' %')));
      }
      assert.equal(await cells.first().getAttribute('title').then(v=>v.includes('Samtliga:')),true);
   }
   await page.screenshot({path:'audit/screenshots/'+name+'.png',fullPage:false});
   report.push({page:name,status:'pass',metrics,rows:await page.locator('tbody tr').count()});
   console.log(name, 'PASS', JSON.stringify(metrics));
   await page.close();
 }


 {
 // Time differences use question-specific observed endpoints or strict municipal participation years.
 const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[];
 page.on('pageerror',e=>errors.push(e.message));page.on('response',r=>{if(r.status()>=400&&r.url().includes('site-data/'))errors.push(r.url())});
 const timeCode=fs.readFileSync('time.html','utf8'),timeCore=new Function('const finite=Number.isFinite;'+timeCode.slice(timeCode.indexOf('function interval(a,b)'),timeCode.indexOf('const names={above:'))+';return {compare}')();
 const fixture=[{year:'2021',v:20,u:2},{year:'2022',v:null,u:null},{year:'2023',v:40,u:3},{year:'2024',v:null,u:null},{year:'2025',v:55,u:2}];
 const question=timeCore.compare(fixture,['2021','2023','2024','2025'],'question',false),strict=timeCore.compare(fixture,['2021','2023','2024','2025'],'municipality',false);
 assert.equal(question.long,35);assert.equal(question.previous,15);assert.equal(question.calendarDiff,null);assert.equal(question.intervals.long,'above');assert.equal(strict.previous,null);assert.equal(timeCore.compare(fixture,['2021','2025'],'question',true).long,null);
 await page.goto('http://127.0.0.1:8000/time.html');
 await page.waitForFunction(()=>document.querySelectorAll('#rows tr').length>0&&document.querySelector('#status').textContent.includes('jämförbara frågor'),{},{timeout:180000});
 assert.equal(await page.locator('#year').inputValue(),defaultYear);assert.equal(await page.locator('#region').inputValue(),'2580');
 assert.deepEqual(await page.locator('header nav a[href$=".html"]').evaluateAll(a=>a.map(x=>x.getAttribute('href')).sort()),[...pages,'report.html','similarity.html','time.html'].sort());
 assert.equal(await page.locator('header nav a[aria-current="page"]').getAttribute('href'),'time.html');
 const verify=async(region,end,mode)=>{
  const years=catalog.years.filter(y=>y<=end).sort(),bundles=Object.fromEntries(years.map(y=>[y,JSON.parse(fs.readFileSync('site-data/regions/'+region+'/'+y+'.json','utf8'))]));
  const series=Object.fromEntries(Object.entries(catalog.questions).map(([id,q])=>[id,years.map(y=>{const c=bundles[y][q.files[y]],i=c?.backgrounds?.indexOf('000')??-1,row=c?.regions?.[region];return {year:y,v:i<0?null:row?.result?.[i]??null,u:i<0?null:row?.uncertainty?.[i]??null}})]));
  const participation=years.filter((y,i)=>Object.values(series).some(s=>Number.isFinite(s[i].v)));
  const expected={};
  for(const [id,rs] of Object.entries(series)){
   const obs=rs.filter(r=>Number.isFinite(r.v)),lookup=y=>rs.find(r=>r.year===y),first=mode==='municipality'?lookup(participation[0]):obs[0],last=mode==='municipality'?lookup(participation.at(-1)):obs.at(-1),prev=mode==='municipality'?lookup(participation.at(-2)):obs.at(-2),calendar=last?lookup(String(Number(last.year)-1)):null,excluded=/korruption/i.test(catalog.questions[id].label);
   const d=(a,b)=>!excluded&&a&&b&&a.year!==b.year&&Number.isFinite(a.v)&&Number.isFinite(b.v)?b.v-a.v:null;
   expected[id]={first:first?.year||'',last:last?.year||'',previous:prev?.year||'',long:d(first,last),prevDelta:d(prev,last),calendar:d(calendar,last)};
  }
  const actual=await page.locator('#rows tr').evaluateAll(es=>Object.fromEntries(es.map(e=>[e.dataset.question,{first:e.dataset.first,last:e.dataset.last,previous:e.dataset.previous,long:e.dataset.long===''?null:Number(e.dataset.long),prevDelta:e.dataset.prevDelta===''?null:Number(e.dataset.prevDelta),calendar:e.dataset.calendar===''?null:Number(e.dataset.calendar)}])));
  assert.deepEqual(actual,expected);
  const cards=await page.locator('#timeCards strong').allTextContents();assert.deepEqual(cards.slice(0,3),[participation[0]||'–',participation.at(-1)||'–',String(participation.length)]);
  const key=await page.locator('#question').inputValue(),hist=await page.locator('#historyRows tr').evaluateAll(es=>es.map(e=>({year:e.dataset.year,v:e.dataset.value===''?null:Number(e.dataset.value)})));
  assert.deepEqual(hist,series[key].map(r=>({year:r.year,v:r.v})));
  const points=await page.locator('#intervalChart g[data-role]').evaluateAll(es=>es.map(e=>({role:e.dataset.role,year:e.dataset.year,c:e.dataset.interval,v:e.querySelector('circle')?Number(e.querySelector('circle').dataset.value):null})));
  const selected=expected[key],rs=series[key],ref=rs.find(r=>r.year===selected.last),excluded=/korruption/i.test(catalog.questions[key].label);
  const classification=r=>{if(excluded||!r||!ref||r.year===ref.year||![r.v,r.u,ref.v,ref.u].every(Number.isFinite))return 'missing';return r.v-r.u>ref.v+ref.u+1e-9?'above':r.v+r.u<ref.v-ref.u-1e-9?'below':'overlap'};
  assert.deepEqual(points.slice(0,3),[['Senaste år',selected.last],['Första år',selected.first],['Föregående deltagandeår',selected.previous]].map(([role,year],i)=>{const r=rs.find(x=>x.year===year);return {role,year,c:i===0?'reference':classification(r),v:r?.v??null}}));
  assert.equal(await page.locator('#intervalSection h2').evaluate(h=>{const copy=h.cloneNode(true);copy.querySelectorAll('.panel-controls').forEach(n=>n.remove());return copy.textContent.trim()}),'Resultat och 95-procentiga konfidensintervall');
  for(const section of ['detail','intervalSection','historySection'])assert(await page.locator('#'+section+' h2 .panel-focus').isVisible());

  return {expected,years,participation};
 };
 await verify('2580',defaultYear,'question');
 const latest=catalog.years.at(-1);await page.locator('#year').selectOption(latest);await page.waitForFunction(y=>new URLSearchParams(location.search).get('year')===y,latest);
 await verify('2580',latest,'question');
 await page.locator('#periodMode').selectOption('municipality');await page.waitForFunction(()=>new URLSearchParams(location.search).get('periodMode')==='municipality');
 await verify('2580',latest,'municipality');
 await page.locator('#region').selectOption('2582');await page.waitForFunction(()=>new URLSearchParams(location.search).get('region')==='2582');
 await verify('2582',latest,'municipality');
 await page.locator('#periodMode').selectOption('question');await page.waitForFunction(()=>new URLSearchParams(location.search).get('periodMode')==='question');
 await verify('2582',latest,'question');
 await page.locator('#difference').selectOption('previous');await page.waitForFunction(()=>new URLSearchParams(location.search).get('difference')==='previous');
 const sorted=await page.locator('#rows tr').evaluateAll(es=>es.map(e=>e.dataset.prevDelta===''?null:Number(e.dataset.prevDelta)));assert(sorted.every((v,i)=>!i||v===null||sorted[i-1]!==null&&Math.abs(sorted[i-1])>=Math.abs(v)-1e-10));
 await page.locator('#difference').selectOption('calendar');await page.waitForFunction(()=>new URLSearchParams(location.search).get('difference')==='calendar');
 assert.equal(await page.locator('#intervalChart g[data-role="Föregående kalenderår"]').count(),1);
 const first=page.locator('#rows .history-icon').first();await first.click();assert(await page.locator('#historyDialog').isVisible());assert.equal(await page.locator('#popupRows tr').count(),catalog.years.length);await page.locator('#popupClose').click();
 assert.deepEqual(errors,[]);await page.screenshot({path:'audit/screenshots/time.html.png',fullPage:true});await page.close();
 report.push({page:'time.html',status:'pass'});console.log('Tidsskillnader: frågespecifika och gemensamma deltagandeår samt föregående kalenderår verifierade');
 }
 {
 // Municipal similarity is a distinct page with period and clustering controls.
 const sim=await browser.newPage({viewport:{width:1440,height:1000}}),simErrors=[];
 sim.on('pageerror',e=>simErrors.push(e.message));
 sim.on('response',r=>{if(r.status()>=400&&r.url().includes('site-data/'))simErrors.push(r.url())});
 const simCore=fs.readFileSync('similarity.html','utf8').split('/* similarity-core-start */')[1].split('/* similarity-core-end */')[0];
 const core=new Function(simCore+';return {prepareSimilarity,pairDistance,analyzeSimilarity,silhouette,classicalMDS,THEME_GROUPS,buildThemeModel,themePosition,buildTrajectories,trajectoryChange,themePearson,themeCorrelationSeries,correlationPairs,ROBUST_NINE,robustPanel,robustModels,robustComparison,adjustedRand,hierarchy,synthesisModels,synthesisRanking,synthesisThemes,synthesisDiagnostics,signedAttraction,signedPosition,trajectoryAttraction,uniformAngles,anglesForOrder,anchorError,optimizeAnchorOrder,buildAnchorLayouts,priorityWeights,normalizeThemeWeights,empiricalPanel,empiricalFit,empiricalValidation,EMPIRICAL_TARGETS,empiricalExcluded,hybridWeights}')();
 const empiricalFixture=[];for(let i=0;i<50;i++)for(let y=0;y<6;y++){const x=Array.from({length:10},(_,j)=>50+15*Math.sin((i+1)*(j+1)*1.231+y*.31+j)),v=20+.8*x[0]+.15*x[1]-.1*x[2];empiricalFixture.push({id:String(i),year:String(2021+y),x,y:[v,v*.9+4,v*.8+10]})}
 const empiricalSynthetic=core.empiricalValidation({rows:empiricalFixture,years:Array.from({length:6},(_,i)=>String(2021+i)),municipalities:50,common:Array(10).fill(5)});
 assert(empiricalSynthetic&&empiricalSynthetic.weights[0]>.7&&empiricalSynthetic.weights[2]===0);assert(Math.abs(empiricalSynthetic.weights.reduce((a,b)=>a+b,0)-1)<1e-10);for(const m of Object.values(empiricalSynthetic.metrics))assert(m.V3.rmse<m.V1.rmse&&m.V3.rmse<m.V2.rmse);
 const rectangle=[[0,0],[3,0],[0,4],[3,4]],rectangleD=rectangle.map(a=>rectangle.map(b=>Math.hypot(a[0]-b[0],a[1]-b[1]))),rectangleM=core.classicalMDS(rectangleD);
 assert(rectangleM.stress<1e-8);assert(Math.abs(rectangleM.positiveShare-1)<1e-8);assert.equal(rectangleM.negativeShare,0);
 const nonmetric=core.classicalMDS([[0,1,3],[1,0,1],[3,1,0]]);assert(nonmetric.negativeShare>0&&nonmetric.stress>0);
 assert.equal(core.classicalMDS([[0,0],[0,0]]).stress,null);assert.equal(core.classicalMDS([]).points.length,0);
 const fixture={regions:{'2580':'A','2582':'B','2480':'C','2481':'D','00':'Riket','25':'Län'},questions:{q1:{files:{'2024':'a','2025':'b'},table:'t',label:'Q1'},q2:{files:{'2024':'c','2025':'d'},table:'t',label:'Q2'}}};
 const fdata={'2024':{q1:{values:{'2580':10,'2582':13,'2480':80,'2481':81,'00':50}},q2:{values:{'2580':20,'2582':24,'2480':90,'2481':91}}},'2025':{q1:{values:{'2580':12,'2582':15,'2480':79,'2481':80}},q2:{values:{'2580':22,'2582':26,'2480':89,'2481':90}}}};
 const fd=core.prepareSimilarity(fixture,fdata,['2024','2025'],100),fm=core.analyzeSimilarity(fd);
 assert.equal(fd.eligible.length,4);assert.equal(fm.best,'2');assert.deepEqual(fm.cuts[2].map(g=>g.map(i=>fd.eligible[i].id)),[['2480','2481'],['2580','2582']]);
 assert(Math.abs(core.pairDistance(fd.eligible[2],fd.eligible[3],fd.byYear).distance-Math.sqrt(12.5))<1e-10);
 assert(Math.abs(core.pairDistance({v:[0,0,0]},{v:[10,0,0]},[{start:0,end:1},{start:1,end:3}]).distance-Math.sqrt(50))<1e-10);
 delete fdata['2025'].q2.values['2582'];assert(!core.prepareSimilarity(fixture,fdata,['2024','2025'],90).eligible.some(r=>r.id==='2582'));
 assert.throws(()=>core.prepareSimilarity(fixture,{'2024':{},'2025':fdata['2025']},['2024','2025'],90),/Ofullständig/);
 const latest=catalog.years.at(-1),municipalIds=Object.keys(catalog.regions).filter(r=>/^(01|03|04|05|06|07|08|09|10|12|13|14|17|18|19|20|21|22|23|24|25)[0-9]{2}$/.test(r)&&!r.endsWith('00')).sort();
 const direct=Object.fromEntries(catalog.years.map(y=>[y,{}]));
 for(const y of catalog.years){
  const summary=JSON.parse(fs.readFileSync('site-data/summary/'+y+'.json','utf8'));
  for(const [id,q] of Object.entries(catalog.questions)){
   if(!q.files[y])continue;
   const cube=JSON.parse(fs.readFileSync('site-data/'+q.files[y],'utf8')),i=cube.backgrounds.indexOf('000'),values={};
   for(const r of municipalIds){const v=cube.regions[r]?.result?.[i];if(Number.isFinite(v))values[r]=v}
   assert.deepEqual(summary[id].values,values,'Direct SCB values '+y+' '+id);
   if(Object.keys(values).length)direct[y][id]=values;
  }
 }

 const mapped=core.THEME_GROUPS.flatMap(t=>t.questions);
 assert.equal(core.THEME_GROUPS.length,10);assert(core.THEME_GROUPS.every(t=>t.questions.length>=9&&t.questions.length<=14));assert.equal(new Set(mapped).size,mapped.length);assert.deepEqual(mapped.slice().sort(),Object.keys(catalog.questions).sort());
 const tp=core.themePosition(Array(10).fill(60),'absolute');assert(Math.hypot(tp.x,tp.y)<1e-10);
 const ta=core.themePosition([10,...Array(9).fill(0)],'relative');assert(Math.abs(ta.y+1)<1e-10);
 const themeFixture={years:['2025'],coverage:100,features:mapped.map(id=>({id,year:'2025'})),eligible:[0,1,2,3].map(i=>({id:String(i),v:mapped.map(id=>40+5*i+2*core.THEME_GROUPS.findIndex(t=>t.questions.includes(id)))}))};
 assert(Math.abs(core.buildThemeModel(themeFixture,'absolute').D[0][1]-5)<1e-10);assert(core.buildThemeModel(themeFixture,'relative').D[0][1]<1e-10);
 const independentForces=(raw,method,reference='annual')=>{
  if(!raw.length)return {dev:[],positions:[],den:100*core.THEME_GROUPS.length};
  const mean=v=>v.reduce((s,x)=>s+x,0)/v.length,m=raw[0][0].length,ny=raw[0].length;
  const refs=Array.from({length:ny},(_,y)=>Array.from({length:m},(_,j)=>{
   const v=raw.map(r=>r[reference==='fixed'?0:y][j]).sort((a,b)=>a-b),mu=mean(v);
   return {center:method==='median'?(v[Math.floor((v.length-1)/2)]+v[Math.ceil((v.length-1)/2)])/2:mu,sd:Math.sqrt(mean(v.map(x=>(x-mu)**2)))};
  }));
  const dev=raw.map(r=>r.map((v,y)=>v.map((x,j)=>method==='z'?(refs[y][j].sd>1e-10?(x-refs[y][j].center)/refs[y][j].sd:0):x-refs[y][j].center)));
  const den=method==='z'?Math.max(m,...dev.flat().map(v=>v.reduce((s,x)=>s+Math.abs(x),0))):100*m;
  const point=v=>({x:v.reduce((s,x,i)=>s+x*Math.sin(2*Math.PI*i/m),0)/den,y:-v.reduce((s,x,i)=>s+x*Math.cos(2*Math.PI*i/m),0)/den});
  return {dev,positions:dev.map(r=>r.map(point)),den};
 };
 const zero=Array(10).fill(50),positive=zero.map((x,i)=>x+(i===0?10:0)),negative=zero.map((x,i)=>x-(i===0?10:0));
 const forceFixture=core.signedAttraction([[zero],[positive],[negative]],'median');
 assert(Math.abs(forceFixture.positions[1][0].y+.01)<1e-12);assert(Math.abs(forceFixture.positions[2][0].y-.01)<1e-12);
 assert.equal(core.signedAttraction([[zero],[positive],[negative]],'z').zeroSD,9);
 async function verifyTheme(years,coverage,eligible){
  await sim.locator('#themeAttraction').selectOption('legacy');
  const themes=core.THEME_GROUPS,values={};
  for(const id of eligible){
   const perYear=years.map(y=>themes.map(t=>{const available=t.questions.filter(q=>direct[y][q]);const v=available.map(q=>direct[y][q][id]).filter(Number.isFinite);return available.length&&v.length>=Math.ceil(available.length*coverage/100-1e-9)?v.reduce((a,b)=>a+b,0)/v.length:null}));
   if(perYear.every(a=>a.every(Number.isFinite)))values[id]=perYear;
  }
  const ids=Object.keys(values).sort(),points=sim.locator('#themePlot .theme-point');
  assert.equal(await sim.locator('#themeClassification li').count(),mapped.length);
  assert.equal(await sim.locator('#themePlot [data-theme]').count(),themes.length);
  for(const mode of ['absolute','relative']){
   await sim.locator('#themeMode').selectOption(mode);
   assert.deepEqual((await points.evaluateAll(es=>es.map(e=>e.dataset.region))).sort(),ids);
   if(ids.length){
    const selected=ids.includes('2580')?'2580':ids[0];await sim.locator('#region').selectOption(selected);
    const expected=Object.fromEntries(ids.map(id=>[id,themes.map((t,i)=>values[id].reduce((sum,v)=>sum+v[i]-(mode==='relative'?v.reduce((a,b)=>a+b,0)/themes.length:0),0)/years.length)]));
    const actual=await sim.locator('#themeProfile .theme-profile-row').evaluateAll(es=>es.map(e=>Number(e.dataset.value)));
    assert.equal(actual.length,themes.length);actual.forEach((v,i)=>assert(Math.abs(v-expected[selected][i])<1e-8));
    const pts=await points.evaluateAll(es=>es.map(e=>({id:e.dataset.region,x:Number(e.dataset.x),y:Number(e.dataset.y),g:e.dataset.cluster})));
    for(const p of pts){const w=expected[p.id].map(v=>Math.max(0,v)),sum=w.reduce((a,b)=>a+b,0);const x=sum>1e-10?w.reduce((a,v,i)=>a+v*Math.cos(-Math.PI/2+2*Math.PI*i/themes.length)/sum,0):0,y=sum>1e-10?w.reduce((a,v,i)=>a+v*Math.sin(-Math.PI/2+2*Math.PI*i/themes.length)/sum,0):0;assert(Math.abs(p.x-x)<1e-8&&Math.abs(p.y-y)<1e-8)}
    const zoomSnapshot=async()=>points.evaluateAll(es=>es.map(e=>({id:e.dataset.region,x:Number(e.dataset.x),y:Number(e.dataset.y),g:e.dataset.cluster,cx:Number(e.getAttribute('cx')),cy:Number(e.getAttribute('cy'))})).sort((a,b)=>a.id.localeCompare(b.id)));
    await sim.locator('#themeZoom').selectOption('auto');
    const auto=await zoomSnapshot(),maxRadius=Math.max(...auto.map(p=>Math.hypot(p.x,p.y))),scale=Number(await sim.locator('#themePlot').getAttribute('data-scale'));
    assert(Math.abs(scale-(maxRadius>1e-10?Math.max(1,.92/maxRadius):1))<1e-9);
    for(const p of auto){assert(Math.abs(p.cx-(450+205*p.x*scale))<1e-8);assert(Math.abs(p.cy-(302+205*p.y*scale))<1e-8);assert(Math.hypot(p.cx-450,p.cy-302)<=205+1e-8)}
    await sim.locator('#themeZoom').selectOption('full');
    assert.equal(Number(await sim.locator('#themePlot').getAttribute('data-scale')),1);
    const full=await zoomSnapshot();assert.deepEqual(auto.map(({cx,cy,...p})=>p),full.map(({cx,cy,...p})=>p));for(const p of full){assert(Math.abs(p.cx-(450+205*p.x))<1e-8);assert(Math.abs(p.cy-(302+205*p.y))<1e-8)}
    await sim.locator('#themeZoom').selectOption('auto');
    if(ids.length>=3){
     await sim.locator('#themeK').selectOption('2');
     const members=await points.evaluateAll(es=>es.map(e=>({id:e.dataset.region,g:e.dataset.cluster})));
     assert.equal(new Set(members.map(x=>x.g)).size,2);
     const cells=await sim.locator('#themeClusterHeat .cell').evaluateAll(es=>es.map(e=>({theme:e.dataset.theme,g:e.dataset.cluster,v:Number(e.dataset.value)})));
     assert.equal(cells.length,2*themes.length);
     for(const c of cells){const i=themes.findIndex(t=>t.id===c.theme),rows=members.filter(r=>r.g===c.g);assert(Math.abs(c.v-rows.reduce((sum,r)=>sum+expected[r.id][i],0)/rows.length)<1e-8)}
    }
   }else assert.equal(await sim.locator('#themeProfile .theme-profile-row').count(),0);
  }
  await sim.locator('#themeMode').selectOption('absolute');
  if(ids.length){
   const selected=ids.includes('2580')?'2580':ids[0];await sim.locator('#region').selectOption(selected);
   const getPoints=()=>points.evaluateAll(es=>es.map(e=>({id:e.dataset.region,x:Number(e.dataset.x),y:Number(e.dataset.y),g:e.dataset.cluster})).sort((a,b)=>a.id.localeCompare(b.id)));
   const baseline=await getPoints();
   for(const method of ['median','mean','z']){
    const e=independentForces(ids.map(id=>values[id]),method);
    await sim.locator('#themeAttraction').selectOption(method);
    assert(Math.abs(Number(await sim.locator('#themePlot').getAttribute('data-denominator'))-e.den)<1e-8);
    const actual=await getPoints();
    for(let i=0;i<actual.length;i++){const p=actual[i],v=e.positions[i],x=v.reduce((s,q)=>s+q.x,0)/years.length,y=v.reduce((s,q)=>s+q.y,0)/years.length;assert.equal(p.id,ids[i]);assert.equal(p.g,baseline[i].g);assert(Math.abs(p.x-x)<1e-8&&Math.abs(p.y-y)<1e-8)}
    const selectedIndex=ids.indexOf(selected);
    const arrows=await sim.locator('#themePlot line[data-force-theme]').evaluateAll(es=>es.map(e=>({id:e.dataset.forceTheme,w:Number(e.dataset.weight),d:Number(e.dataset.deviation)})));
    assert.equal(arrows.length,themes.length);
    for(const a of arrows){const i=themes.findIndex(t=>t.id===a.id),d=e.dev[selectedIndex].reduce((s,v)=>s+v[i],0)/years.length;assert(Math.abs(a.d-d)<1e-8&&Math.abs(a.w-d/e.den)<1e-8)}
    await sim.locator('#themeVectors').uncheck();assert.equal(await sim.locator('#themePlot line[data-force-theme]').count(),0);await sim.locator('#themeVectors').check();
    const before=await getPoints();await sim.locator('#themeZoom').selectOption('full');assert.equal(Number(await sim.locator('#themePlot').getAttribute('data-scale')),1);assert.deepEqual(await getPoints(),before);await sim.locator('#themeZoom').selectOption('auto');
   }
  }
  await sim.locator('#themeAttraction').selectOption('legacy');
  console.log('Temaanalys: '+years.join(',')+' '+coverage+' %: '+ids.length+' kommuner, tio teman; signerade krafter verifierade');
 }
 async function verifySim(years,coverage){
  const eligible=municipalIds.filter(r=>years.every(y=>Object.values(direct[y]).filter(v=>Number.isFinite(v[r])).length>=Math.ceil(Object.keys(direct[y]).length*coverage/100-1e-9)));
  const total=years.reduce((a,y)=>a+Object.keys(direct[y]).length,0);
  await sim.waitForFunction(x=>document.querySelector('#status').textContent===x,years.join(', ')+' · '+eligible.length+' av '+municipalIds.length+' kommuner uppfyller täckningskravet · '+total+' fråge-årsvärden',{timeout:180000});
  const points=sim.locator('#ordinationPlot .ord-point');
  assert.equal(await points.count(),eligible.length);
  assert.deepEqual((await points.evaluateAll(es=>es.map(e=>e.dataset.region))).sort(),eligible.slice().sort());
  const coords=await points.evaluateAll(es=>es.map(e=>({id:e.dataset.region,x:Number(e.dataset.x),y:Number(e.dataset.y),g:e.dataset.cluster})));
  assert(coords.every(p=>Number.isFinite(p.x)&&Number.isFinite(p.y)));
  if(eligible.length>1){
   const selected=eligible.includes('2580')?'2580':eligible[0];await sim.locator('#region').selectOption(selected);
   const p=sim.locator('#ordinationPlot [data-region="'+selected+'"]');assert.equal(await p.getAttribute('stroke'),selected==='2580'?'#b34038':'#172b3a');
   const expectedD=(r,t)=>Math.sqrt(years.map(y=>{const values=Object.values(direct[y]).filter(v=>Number.isFinite(v[r])&&Number.isFinite(v[t]));return values.reduce((sum,v)=>sum+(v[r]-v[t])**2,0)/values.length}).reduce((a,b)=>a+b,0)/years.length);
   let numerator=0,denominator=0;for(let i=0;i<coords.length;i++)for(let j=i+1;j<coords.length;j++){const a=coords[i],b=coords[j],d=expectedD(a.id,b.id);numerator+=(d-Math.hypot(a.x-b.x,a.y-b.y))**2;denominator+=d*d}
   if(denominator>0){const shown=await sim.locator('#ordinationQuality strong').first().textContent();assert(Math.abs(parseFloat(shown.replace(',','.'))-100*Math.sqrt(numerator/denominator))<.051)}
   const before=await points.evaluateAll(es=>es.map(e=>[e.dataset.region,e.dataset.x,e.dataset.y]).sort());
   await sim.locator('#ordinationLabels').check();assert.equal(await sim.locator('#ordinationPlot [data-label-region]').count(),eligible.length);await sim.locator('#ordinationLabels').uncheck();
   const target=eligible.find(r=>r!==selected);await sim.locator('#ordinationPlot [data-region="'+target+'"]').focus();assert.match(await sim.locator('#ordinationDetail').textContent(),/RMS till/);
   await sim.locator('#ordinationPlot [data-region="'+target+'"]').press('Enter');assert.equal(await sim.locator('#region').inputValue(),target);await sim.locator('#region').selectOption(selected);
   if(eligible.length>=3){await sim.locator('#clusterCount').selectOption('2');assert.deepEqual(await points.evaluateAll(es=>es.map(e=>[e.dataset.region,e.dataset.x,e.dataset.y]).sort()),before);assert.equal(new Set(await points.evaluateAll(es=>es.map(e=>e.dataset.cluster))).size,2);await sim.locator('#ordinationFocus').check();const active=await sim.locator('#ordinationLegend button[aria-pressed=true]').getAttribute('data-cluster');assert(await points.evaluateAll((es,x)=>es.every(e=>Number(e.getAttribute('opacity'))===(e.dataset.cluster!==x.active&&e.dataset.region!==x.selected&&e.dataset.region!=='2580'?.19:.88)),{active,selected}));await sim.locator('#ordinationFocus').uncheck()}

   const expected=eligible.filter(r=>r!==selected).map(r=>{
    let common=0;
    const squares=years.map(y=>{const pairs=Object.values(direct[y]).filter(v=>Number.isFinite(v[r])&&Number.isFinite(v[selected]));common+=pairs.length;return pairs.reduce((s,v)=>s+(v[r]-v[selected])**2,0)/pairs.length});
    return {r,d:Math.sqrt(squares.reduce((a,b)=>a+b,0)/years.length),common};
   }).sort((a,b)=>a.d-b.d||a.r.localeCompare(b.r)).slice(0,10);
   const actual=await sim.locator('#nearest .distance-row').evaluateAll(es=>es.map(e=>({r:e.dataset.region,d:Number(e.dataset.distance),detail:e.querySelector('.pill').textContent})));
   assert.deepEqual(actual.map(x=>x.r),expected.map(x=>x.r));
   actual.forEach((x,i)=>{assert(Math.abs(x.d-expected[i].d)<1e-8);assert(x.detail.startsWith(expected[i].common+'/'+total))});
   if(eligible.length>=3){assert.equal(await sim.locator('.cluster-card .dots i').count(),eligible.length);await sim.locator('#clusterCount').selectOption('2');assert.equal(await sim.locator('#clusterCards .cluster-card').count(),2);assert.equal(await sim.locator('#themeHeat .cell').count(),new Set(years.flatMap(y=>Object.keys(direct[y]).map(id=>catalog.questions[id].table))).size*2);await sim.locator('#clusterCards .cluster-card').last().click();assert.equal(await sim.locator('#clusterCards .cluster-card[aria-pressed=true]').count(),1)}
  }else assert.equal(await sim.locator('#nearest .distance-row').count(),0);
  const excluded=municipalIds.find(r=>!eligible.includes(r));if(excluded){await sim.locator('#region').selectOption(excluded);assert.match(await sim.locator('#selectionNote').textContent(),/utesluts/);assert.equal(await sim.locator('#nearest .distance-row').count(),0)}
  await verifyTheme(years,coverage,eligible);
  return eligible;
 }
 await sim.goto('http://127.0.0.1:8000/similarity.html');
 await sim.waitForFunction(y=>document.querySelector('#year')?.value===y&&document.querySelector('#status')?.textContent.includes('uppfyller täckningskravet'),defaultYear,{timeout:180000});
 assert.equal(await sim.locator('#year').inputValue(),defaultYear);assert.equal(await sim.locator('#themeCorrYear').inputValue(),defaultYear);
 await sim.locator('#year').selectOption(latest);
 const forceDefault=await sim.locator('#themeAttraction').inputValue();assert.equal(forceDefault,'median');assert.equal(await sim.locator('#themeWeightMode').inputValue(),'V1');
 await sim.waitForFunction(()=>document.querySelector('#anchorQuality').children.length===4,{},{timeout:180000});
 assert.equal(await sim.locator('#anchorLayout').inputValue(),'P3');
 // Previous position fixtures intentionally exercise the historical geometry.
 await sim.locator('#anchorLayout').selectOption('P1');
 const fixtureAngles=core.anglesForOrder([0,5,8,2,6,9,1,7,3,4]),fixtureR=fixtureAngles.map(a=>fixtureAngles.map(b=>Math.cos(a-b)));
 assert(core.anchorError(core.optimizeAnchorOrder(fixtureR),fixtureR)<1e-10);
 assert.equal(core.optimizeAnchorOrder([[1,null],[null,1]]),null);
 assert.deepEqual(await sim.locator('header nav a[href$=".html"]').evaluateAll(a=>a.map(x=>x.getAttribute('href')).sort()),[...pages,'report.html','similarity.html','time.html'].sort());
 assert.equal(await sim.locator('header nav a[aria-current="page"]').getAttribute('href'),'similarity.html');
 const annualEligible=await verifySim([latest],90);
 await sim.locator('#period').selectOption('pooled');assert(await sim.locator('#year').isDisabled());
 const pooledEligible=await verifySim(catalog.years,90);
 assert(pooledEligible.every(r=>annualEligible.includes(r)));
 await sim.locator('#coverage').selectOption('100');
 const completeEligible=await verifySim(catalog.years,100);
 assert(completeEligible.every(r=>pooledEligible.includes(r)));
 await sim.locator('#coverage').selectOption('90');await verifySim(catalog.years,90);
 if(pooledEligible.length)await sim.locator('#region').selectOption(pooledEligible.includes('2580')?'2580':pooledEligible[0]);

 // Fixed longitudinal question sets, independent of the current single-year filter.
 const ty=catalog.years.slice().sort(),tt=core.THEME_GROUPS;
 const common=tt.map(t=>t.questions.filter(id=>ty.every(y=>direct[y][id])));
 const fixed={};
 for(const id of pooledEligible){
  const matched=common.map(qs=>qs.filter(q=>ty.every(y=>Number.isFinite(direct[y][q][id]))));
  if(matched.some((qs,i)=>!common[i].length||qs.length<Math.ceil(.9*common[i].length-1e-9)))continue;
  const raw=ty.map(y=>matched.map(qs=>qs.reduce((s,q)=>s+direct[y][q][id],0)/qs.length));
  const levels=raw.map(v=>v.reduce((a,b)=>a+b,0)/tt.length);
  fixed[id]={raw,levels,counts:matched.map(qs=>qs.length)};
 }
 const fixedIds=Object.keys(fixed).sort();
 const pos=v=>{const w=v.map(x=>Math.max(0,x)),sum=w.reduce((a,b)=>a+b,0);return {x:sum>1e-10?w.reduce((a,b,i)=>a+b*Math.cos(-Math.PI/2+2*Math.PI*i/tt.length)/sum,0):0,y:sum>1e-10?w.reduce((a,b,i)=>a+b*Math.sin(-Math.PI/2+2*Math.PI*i/tt.length)/sum,0):0}};
 await sim.locator('#period').selectOption('annual');
 await sim.waitForFunction(()=>!document.querySelector('#year').disabled&&document.querySelector('#status').textContent.includes('uppfyller täckningskravet'));
 await sim.locator('#trajectoryStart').click();
 for(const mode of ['absolute','relative']){
  await sim.locator('#themeMode').selectOption(mode);
  await sim.waitForFunction(x=>!document.querySelector('#trajectoryContent').hidden&&document.querySelector('#trajectoryStatus').textContent.includes(x),mode==='relative'?'relativ profil':'absolut profil',{timeout:180000});
  assert.equal(Number(await sim.locator('#trajectoryPlot').getAttribute('data-count')),fixedIds.length);
  if(!fixedIds.length)continue;
  const selected=fixedIds.includes('2580')?'2580':fixedIds[0],expected=Object.fromEntries(fixedIds.map(id=>[id,fixed[id].raw.map((v,i)=>pos(mode==='relative'?v.map(x=>x-fixed[id].levels[i]):v))]));
  await sim.locator('#region').selectOption(selected);
  const pts=sim.locator('#trajectoryPlot .trajectory-point[data-region="'+selected+'"]');
  assert.equal(await pts.count(),ty.length);
  assert.equal(await sim.locator('#trajectoryPlot .trajectory-segment[data-region="'+selected+'"]').count(),ty.length-1);
  const scale=Number(await sim.locator('#trajectoryPlot').getAttribute('data-scale')),rmax=Math.max(...Object.values(expected).flat().map(p=>Math.hypot(p.x,p.y)));
  assert(Math.abs(scale-(rmax>1e-10?Math.max(1,.92/rmax):1))<1e-9);
  const actual=await pts.evaluateAll(es=>es.map(e=>({year:e.dataset.year,x:Number(e.dataset.x),y:Number(e.dataset.y),cx:Number(e.getAttribute('cx')),cy:Number(e.getAttribute('cy'))})));
  actual.forEach((p,i)=>{assert.equal(p.year,ty[i]);assert(Math.abs(p.x-expected[selected][i].x)<1e-8&&Math.abs(p.y-expected[selected][i].y)<1e-8);assert(Math.abs(p.cx-450-205*p.x*scale)<1e-8&&Math.abs(p.cy-302-205*p.y*scale)<1e-8)});
  const changes=await sim.locator('#trajectoryChanges tr').evaluateAll(es=>es.map(e=>({id:e.dataset.theme,raw:Number(e.dataset.raw),relative:Number(e.dataset.relative),contribution:e.dataset.contribution===''?null:Number(e.dataset.contribution)})));
  assert.equal(changes.length,tt.length);
  for(const z of changes){const i=tt.findIndex(t=>t.id===z.id),r=fixed[selected],raw=r.raw.at(-1)[i]-r.raw[0][i];assert(Math.abs(z.raw-raw)<1e-8);assert(Math.abs(z.relative-(raw-r.levels.at(-1)+r.levels[0]))<1e-8)}
  const net=Math.hypot(actual.at(-1).x-actual[0].x,actual.at(-1).y-actual[0].y);
  if(net>1e-10)assert(Math.abs(changes.reduce((a,z)=>a+z.contribution,0)-net)<1e-8);else assert(changes.every(z=>z.contribution===null));
  const other=fixedIds.find(id=>id!==selected);
  if(other){await sim.locator('#trajectoryCompare').selectOption(other);assert.equal(await sim.locator('#trajectoryPlot .trajectory-point[data-region="'+other+'"]').count(),ty.length);assert.equal(Number(await sim.locator('#trajectoryPlot').getAttribute('data-scale')),scale);await sim.locator('#trajectoryCompare').selectOption('');await sim.locator('#region').selectOption(other);assert.equal(Number(await sim.locator('#trajectoryPlot').getAttribute('data-scale')),scale);await sim.locator('#region').selectOption(selected)}
  await sim.locator('#trajectoryZoom').selectOption('full');assert.equal(Number(await sim.locator('#trajectoryPlot').getAttribute('data-scale')),1);await sim.locator('#trajectoryZoom').selectOption('auto');
  await sim.locator('#trajectoryBackground').uncheck();assert.equal(await sim.locator('#trajectoryPlot .trajectory-background').count(),0);await sim.locator('#trajectoryBackground').check();
 }
 await sim.locator('#themeMode').selectOption('absolute');
 if(fixedIds.length){
  const selected=fixedIds.includes('2580')?'2580':fixedIds[0],si=fixedIds.indexOf(selected);
  await sim.locator('#region').selectOption(selected);
  for(const method of ['median','mean','z']){
   await sim.locator('#themeAttraction').selectOption(method);
   for(const reference of ['annual','fixed']){
    await sim.locator('#trajectoryReference').selectOption(reference);
    await sim.waitForFunction(({method,reference})=>!document.querySelector('#trajectoryContent').hidden&&document.querySelector('#trajectoryPlot').dataset.attraction===method&&document.querySelector('#trajectoryPlot').dataset.reference===reference,{method,reference},{timeout:180000});
    const expected=independentForces(fixedIds.map(id=>fixed[id].raw),method,reference);
    const actual=await sim.locator('#trajectoryPlot .trajectory-point[data-region="'+selected+'"]').evaluateAll(es=>es.map(e=>({year:e.dataset.year,x:Number(e.dataset.x),y:Number(e.dataset.y)})));
    assert.equal(actual.length,ty.length);
    assert(Math.abs(Number(await sim.locator('#trajectoryPlot').getAttribute('data-denominator'))-expected.den)<1e-8);
    actual.forEach((v,i)=>{assert.equal(v.year,ty[i]);assert(Math.abs(v.x-expected.positions[si][i].x)<1e-8&&Math.abs(v.y-expected.positions[si][i].y)<1e-8)});
    await sim.locator('#trajectoryVectors').check();
    const arrows=await sim.locator('#trajectoryPlot line[data-force-theme]').evaluateAll(es=>es.map(e=>({id:e.dataset.forceTheme,w:Number(e.dataset.weight),d:Number(e.dataset.deviation)})));
    assert.equal(arrows.length,tt.length);
    for(const a of arrows){const i=tt.findIndex(t=>t.id===a.id),d=expected.dev[si].at(-1)[i];assert(Math.abs(a.d-d)<1e-8&&Math.abs(a.w-d/expected.den)<1e-8)}
    await sim.locator('#trajectoryVectors').uncheck();
    assert.equal(await sim.locator('#trajectoryPlot line[data-force-theme]').count(),0);
    const net=Math.hypot(actual.at(-1).x-actual[0].x,actual.at(-1).y-actual[0].y);
    const contributions=await sim.locator('#trajectoryChanges tr').evaluateAll(es=>es.map(e=>e.dataset.contribution===''?null:Number(e.dataset.contribution)));
    assert.equal(contributions.length,tt.length);
    if(net>1e-10)assert(Math.abs(contributions.reduce((s,v)=>s+v,0)-net)<1e-8);else assert(contributions.every(v=>v===null));
   }
  }
 }
 await sim.locator('#trajectoryReference').selectOption('annual');
 await sim.locator('#themeAttraction').selectOption('median');
 console.log('Temaförflyttningar: '+ty.join(',')+' · '+fixedIds.length+' kommuner · '+common.reduce((a,b)=>a+b.length,0)+' gemensamma frågor; signerade årsbanor verifierade');

 // Correlation verification against independently calculated fixed question profiles.
 const xa=Array.from({length:20},(_,i)=>i);
 assert.equal(core.themePearson(xa,xa.map(x=>2*x+1)),1);assert.equal(core.themePearson(xa,xa.map(x=>-x)),-1);
 assert.equal(core.themePearson(xa,xa.map(()=>3)),null);assert.equal(core.themePearson(xa.slice(1),xa.slice(1)),null);
 const pearson=(a,b)=>{if(a.length<20)return null;const n=a.length,sx=a.reduce((s,v)=>s+v,0),sy=b.reduce((s,v)=>s+v,0),xx=a.reduce((s,v)=>s+v*v,0)-sx*sx/n,yy=b.reduce((s,v)=>s+v*v,0)-sy*sy/n,xy=a.reduce((s,v,i)=>s+v*b[i],0)-sx*sy/n;return xx>1e-10&&yy>1e-10?xy/Math.sqrt(xx*yy):null};
 const calc=(source,years)=>years.map((year,y)=>{const o={year};for(const mode of ['absolute','relative']){const cols=tt.map((_,i)=>Object.values(source).map(r=>r.raw[y][i]-(mode==='relative'?r.levels[y]:0)));o[mode]=cols.map(a=>cols.map(b=>pearson(a,b)))}return o});
 const expectedCorr=calc(fixed,ty);
 // Independent reconstruction from the direct SCB cube values, rather than the
 // site's theme summary or fitted model. The same question IDs are used in each
 // municipality over all years; the three targets never enter the predictors.
 const targets=['TAB5878:1240','TAB5870:1100','TAB5875:1210'];
 const excluded=id=>targets.includes(id)||id.startsWith('TAB5864:')||id.startsWith('TAB5872:')||['TAB5871:1170','TAB5871:1171'].includes(id);
 const ec=tt.map(t=>t.questions.filter(id=>!excluded(id)&&ty.every(y=>direct[y][id]&&Object.keys(direct[y][id]).length)));
 const empiricalRows=[];
 for(const id of pooledEligible){const matched=ec.map(ids=>ids.filter(q=>ty.every(y=>Number.isFinite(direct[y][q]?.[id]))));if(matched.some((m,i)=>!ec[i].length||m.length<Math.ceil(.9*ec[i].length-1e-9)))continue;if(!ty.every(y=>targets.every(q=>Number.isFinite(direct[y][q]?.[id]))))continue;
 for(const year of ty)empiricalRows.push({id,year,x:matched.map(ids=>ids.reduce((sum,q)=>sum+direct[year][q][id],0)/ids.length),y:targets.map(q=>direct[year][q][id])});}
 const ep={years:ty,rows:empiricalRows,common:ec.map(ids=>ids.length),municipalities:new Set(empiricalRows.map(r=>r.id)).size};
 const ev=core.empiricalValidation(ep);
 assert(ev,'V3 requires sufficient public data');
 assert.equal(ep.rows.length,ep.municipalities*ty.length);
 assert(ev.weights.every(w=>Number.isFinite(w)&&w>=0));
 assert(Math.abs(ev.weights.reduce((a,b)=>a+b,0)-1)<1e-10);
 assert.equal(await sim.locator('#themeWeightMode option[value="V3"]').isDisabled(),false);
 const eWeights=await sim.locator('#empiricalWeights tr').evaluateAll(es=>es.map(e=>({id:e.dataset.theme,w:Number(e.dataset.weight)})));
 assert.equal(eWeights.length,tt.length);for(const e of eWeights)assert(Math.abs(e.w-ev.weights[tt.findIndex(t=>t.id===e.id)])<1e-8);
 assert.equal(await sim.locator('#empiricalFolds tr').count(),ty.length+5);
 const eMetrics=await sim.locator('#empiricalMetrics td[data-metric]').evaluateAll(es=>es.map(e=>({model:e.parentElement.dataset.model,mode:e.dataset.mode,key:e.dataset.metric,v:e.dataset.value===''?null:Number(e.dataset.value)})));
 assert.equal(eMetrics.length,16);for(const e of eMetrics)assert(Math.abs(e.v-(e.model==='V5'?ev.hybrid[e.mode][50]:ev.metrics[e.mode][e.model])[e.key])<1e-8);
 // V5 must use each training fold's weights and calibration, never full-panel weights.
 const normPriority=core.priorityWeights().map(v=>v/100);
 assert.deepEqual(core.hybridWeights(ev.weights,0),normPriority);
 assert(core.hybridWeights(ev.weights,1).every((v,i)=>Math.abs(v-ev.weights[i])<1e-12));
 const independentHybrid=(train,test,alpha)=>{
  const m=core.empiricalFit(train),w=normPriority.map((v,i)=>(1-alpha)*v+alpha*m.weights[i]),score=r=>r.x.reduce((s,v,i)=>s+v*w[i],0),values=train.map(score),mean=values.reduce((s,v)=>s+v,0)/values.length,Y=train.map(m.y),varx=values.reduce((s,v)=>s+(v-mean)**2,0),cov=values.reduce((s,v,i)=>s+(v-mean)*Y[i],0),slope=varx>1e-12?Math.max(0,cov/varx):0,sse=test.reduce((s,r)=>s+(m.y(r)-slope*(score(r)-mean))**2,0),den=test.reduce((s,r)=>s+m.y(r)**2,0);return {sse,den,n:test.length};
 };
 const eids=[...new Set(ep.rows.map(r=>r.id))].sort(),egroups=new Map(eids.map((id,i)=>[id,i%5]));
 for(const [mode,groups,group] of [['year',ty,r=>r.year],['municipality',[0,1,2,3,4],r=>egroups.get(r.id)]]){
  assert.equal(Object.keys(ev.hybrid[mode]).length,101);
  for(const a of [0,25,50,73,75,100]){
   const folds=groups.map(g=>independentHybrid(ep.rows.filter(r=>group(r)!==g),ep.rows.filter(r=>group(r)===g),a/100)),sse=folds.reduce((s,f)=>s+f.sse,0),den=folds.reduce((s,f)=>s+f.den,0),n=folds.reduce((s,f)=>s+f.n,0);
   assert(Math.abs(ev.hybrid[mode][a].rmse-Math.sqrt(sse/n))<1e-10);
   assert(Math.abs(ev.hybrid[mode][a].r2-(1-sse/den))<1e-10);
  }
  assert(Math.abs(ev.hybrid[mode][0].rmse-ev.metrics[mode].V2.rmse)<1e-12);
 }
 const hybridShares=await sim.locator('#empiricalWeights tr').evaluateAll(es=>es.map(e=>({id:e.dataset.theme,w:Number(e.dataset.hybrid)})));
 for(const e of hybridShares){const i=tt.findIndex(t=>t.id===e.id);assert(Math.abs(e.w-(normPriority[i]+ev.weights[i])/2)<1e-10);}
 assert.equal(await sim.locator('#hybridMetrics tr').count(),5);
 assert.equal(await sim.locator('#themeWeightMode option[value="V5"]').isDisabled(),false);
 console.log('Empirisk V5: '+JSON.stringify({weights:core.hybridWeights(ev.weights,.5),levels:[0,25,50,75,100].map(a=>({a,year:ev.hybrid.year[a],municipality:ev.hybrid.municipality[a]}))}));
 // Independent KKT check of the nonnegative ridge solution.
 const fit=core.empiricalFit(ep.rows),X=ep.rows.map(r=>r.x.map((v,i)=>(v-fit.xs[i].mean)/fit.xs[i].sd)),Y=ep.rows.map(r=>fit.y(r));
 for(let i=0;i<tt.length;i++){const gradient=X.reduce((sum,x,j)=>sum+x[i]*(fit.predict(ep.rows[j])-Y[j]),0)/X.length+.1*fit.beta[i];assert(fit.beta[i]>1e-8?Math.abs(gradient)<1e-7:gradient>=-1e-7);}
 console.log('Empirisk V3: '+JSON.stringify({municipalities:ep.municipalities,rows:ep.rows.length,years:ty,questions:ep.common,weights:ev.weights,metrics:ev.metrics,folds:ev.yearFolds.map(f=>({year:f.label,metrics:f.metrics,weights:f.weights}))}));
 // Independent reference, anchor geometry, exact optimization, and projection checks.
 if(fixedIds.length>=20&&expectedCorr.every(y=>['absolute','relative'].every(mode=>y[mode].every(row=>row.every(Number.isFinite))))){
  const n=tt.length,mean=v=>v.reduce((a,b)=>a+b,0)/v.length;
  const R=Object.fromEntries(['absolute','relative'].map(mode=>[mode,tt.map((_,i)=>tt.map((_,j)=>mean(expectedCorr.map(y=>y[mode][i][j]))))]));
  const error=(angles,mat)=>{let sum=0,count=0;for(let i=0;i<n;i++)for(let j=i+1;j<n;j++){sum+=(Math.cos(angles[i]-angles[j])-mat[i][j])**2;count++}return Math.sqrt(sum/count)};
  // Exhaustive search, independent of production branch-and-bound: fix rotation,
  // skip reflected duplicates, evaluate all 181440 distinct orders.
  const brute=mat=>{const ord=[0],used=new Set(ord),cost=Array.from({length:n},(_,i)=>Array.from({length:n},(_,j)=>Array.from({length:n},(_,d)=>(Math.cos(2*Math.PI*d/n)-mat[i][j])**2)));let best=Infinity;
   function visit(){if(ord.length===n){if(ord[1]>ord[n-1])return;let s=0;for(let p=0;p<n;p++)for(let q=p+1;q<n;q++)s+=cost[ord[p]][ord[q]][q-p];best=Math.min(best,s);return}
    for(let i=1;i<n;i++)if(!used.has(i)){used.add(i);ord.push(i);visit();ord.pop();used.delete(i)}}
   visit();return Math.sqrt(best/(n*(n-1)/2))};
  const opt={P3:brute(R.absolute),P4:brute(R.relative)},selected=fixedIds.includes('2580')?'2580':fixedIds[0],si=fixedIds.indexOf(selected);
  await sim.locator('#region').selectOption(selected);await sim.locator('#themeAttraction').selectOption('median');
  await sim.locator('#trajectoryReference').selectOption('annual');
  const getAngles=async id=>{const a=await sim.locator('#'+id+' circle[data-theme]').evaluateAll(es=>es.map(e=>({id:e.dataset.theme,x:Number(e.getAttribute('cx')),y:Number(e.getAttribute('cy'))})));assert.equal(a.length,n);return tt.map(t=>{const p=a.find(z=>z.id===t.id);assert(p);assert(Math.abs(Math.hypot(p.x-450,p.y-302)-205)<1e-8);return Math.atan2(p.y-302,p.x-450)})};
  const snapshot=()=>sim.locator('#themePlot .theme-point').evaluateAll(es=>es.map(e=>({id:e.dataset.region,g:e.dataset.cluster})).sort((a,b)=>a.id.localeCompare(b.id)));
  const baseline=await snapshot(),report=[];
  for(const id of ['P1','P2','P3','P4']){
   await sim.locator('#anchorLayout').selectOption(id);
   await sim.waitForFunction(id=>!document.querySelector('#trajectoryContent').hidden&&document.querySelector('#trajectoryPlot').dataset.layout===id,id,{timeout:180000});
   const a=await getAngles('themePlot'),b=await getAngles('trajectoryPlot');
   assert(a.every((v,i)=>Math.abs(Math.cos(v)-Math.cos(b[i]))<1e-10&&Math.abs(Math.sin(v)-Math.sin(b[i]))<1e-10));
   assert.equal(new Set(a.map(v=>Math.round((v+Math.PI/2)*n/(2*Math.PI)+n)%n)).size,n);
   assert.deepEqual(await snapshot(),baseline);
   const abs=error(a,R.absolute),rel=error(a,R.relative);
   for(const [mode,e] of [['absolute',abs],['relative',rel]])assert(Math.abs(Number(await sim.locator('#anchorQuality tr[data-layout="'+id+'"] [data-mode="'+mode+'"]').getAttribute('data-value'))-e)<1e-8);
   if(id==='P3')assert(Math.abs(abs-opt.P3)<1e-8);if(id==='P4')assert(Math.abs(rel-opt.P4)<1e-8);
   const forces=independentForces(fixedIds.map(id=>fixed[id].raw),'median');
   const expected=forces.dev[si].map(v=>({x:v.reduce((s,w,i)=>s+w*Math.cos(a[i]),0)/forces.den,y:v.reduce((s,w,i)=>s+w*Math.sin(a[i]),0)/forces.den}));
   const actual=await sim.locator('#trajectoryPlot .trajectory-point[data-region="'+selected+'"]').evaluateAll(es=>es.map(e=>({x:Number(e.dataset.x),y:Number(e.dataset.y)})));
   assert.equal(actual.length,ty.length);actual.forEach((v,i)=>assert(Math.abs(v.x-expected[i].x)<1e-8&&Math.abs(v.y-expected[i].y)<1e-8));
   const net=Math.hypot(actual.at(-1).x-actual[0].x,actual.at(-1).y-actual[0].y),con=await sim.locator('#trajectoryChanges tr').evaluateAll(es=>es.map(e=>e.dataset.contribution===''?null:Number(e.dataset.contribution)));
   if(net>1e-10)assert(Math.abs(con.reduce((s,v)=>s+v,0)-net)<1e-8);
   const rows=await sim.locator('#anchorPairs tr').count();assert.equal(rows,45);
   const forceRows=await sim.locator('#themeForceProfile .force-row').evaluateAll(es=>es.map(e=>({id:e.dataset.theme,w:Number(e.dataset.weight)})));
   const point=await sim.locator('#themePlot .theme-point[data-region="'+selected+'"]').evaluate(e=>({x:Number(e.dataset.x),y:Number(e.dataset.y)}));
   assert.equal(forceRows.length,n);let x=0,y=0;for(const z of forceRows){const i=tt.findIndex(t=>t.id===z.id);x+=z.w*Math.cos(a[i]);y+=z.w*Math.sin(a[i])}assert(Math.abs(x-point.x)<1e-8&&Math.abs(y-point.y)<1e-8);
   report.push({id,absolute:abs,relative:rel,order:tt.map((t,i)=>({id:t.id,slot:Math.round((a[i]+Math.PI/2)*n/(2*Math.PI)+n)%n})).sort((a,b)=>a.slot-b.slot).map(t=>t.id)});
  }
  await sim.locator('#anchorLayout').selectOption('P3');
  const stable=await getAngles('themePlot');
  await sim.locator('#period').selectOption('pooled');await sim.waitForFunction(()=>document.querySelector('#status').textContent.includes('2021,')&&document.querySelector('#themePlot').dataset.layout==='P3'&&document.querySelector('#themePlot .theme-point'),{},{timeout:180000});
  assert.deepEqual(await getAngles('themePlot'),stable);
  await sim.locator('#coverage').selectOption('100');await sim.waitForFunction(()=>document.querySelector('#themeStatus').textContent.includes('100 %')&&document.querySelector('#themePlot .theme-point'),{},{timeout:180000});
  assert.deepEqual(await getAngles('themePlot'),stable);
  await sim.locator('#coverage').selectOption('90');await sim.waitForFunction(()=>document.querySelector('#themeStatus').textContent.includes('90 %')&&document.querySelector('#themePlot .theme-point'),{},{timeout:180000});
  await sim.locator('#period').selectOption('annual');await sim.waitForFunction(()=>!document.querySelector('#year').disabled&&document.querySelector('#status').textContent.includes('uppfyller täckningskravet')&&!document.querySelector('#status').textContent.includes('2021,'),{},{timeout:180000});
  console.log('Temaplacering P1–P4: '+JSON.stringify({n:fixedIds.length,years:ty,models:report}));
  // Weight options must modify only projection, not cluster labels or references.
  const baselineWeights=await snapshot(),angles=await getAngles('themePlot'),priority=[15,15,5,4,13,8,7,11,10,12];
  assert.deepEqual(core.priorityWeights(),priority);
  assert(core.normalizeThemeWeights(Array(10).fill(0)).every(v=>v===.1));
  const readShares=()=>sim.locator('#themeWeightSliders .theme-weight-row').evaluateAll(es=>es.map(e=>({id:e.dataset.theme,w:Number(e.dataset.weight)})));
  const verifyWeights=async(mode,expected)=>{
   await sim.waitForFunction(mode=>!document.querySelector('#trajectoryContent').hidden&&document.querySelector('#trajectoryPlot').dataset.weightMode===mode,mode,{timeout:180000});
   const shares=await readShares();assert.equal(shares.length,n);assert(Math.abs(shares.reduce((s,z)=>s+z.w,0)-1)<1e-10);
   for(const z of shares)assert(Math.abs(z.w-expected[tt.findIndex(t=>t.id===z.id)])<1e-10);
   assert.deepEqual(await snapshot(),baselineWeights);
   assert.deepEqual(await getAngles('themePlot'),angles);
   const p=await sim.locator('#themePlot .theme-point[data-region="'+selected+'"]').evaluate(e=>({x:Number(e.dataset.x),y:Number(e.dataset.y)}));
   const dev=await sim.locator('#themeForceProfile .force-row').evaluateAll(es=>es.map(e=>({id:e.dataset.theme,d:Number(e.dataset.value),w:Number(e.dataset.weight)})));
   let x=0,y=0;for(const z of dev){const i=tt.findIndex(t=>t.id===z.id);assert(Math.abs(z.w-z.d*expected[i]/100)<1e-10);x+=z.w*Math.cos(angles[i]);y+=z.w*Math.sin(angles[i])}assert(Math.abs(x-p.x)<1e-8&&Math.abs(y-p.y)<1e-8);
   const f=independentForces(fixedIds.map(id=>fixed[id].raw),'median');
   const pts=await sim.locator('#trajectoryPlot .trajectory-point[data-region="'+selected+'"]').evaluateAll(es=>es.map(e=>({x:Number(e.dataset.x),y:Number(e.dataset.y)})));
   assert.equal(pts.length,ty.length);
   pts.forEach((v,y)=>{const ex=f.dev[si][y].reduce((s,d,i)=>s+d*expected[i]*Math.cos(angles[i])/100,0),ey=f.dev[si][y].reduce((s,d,i)=>s+d*expected[i]*Math.sin(angles[i])/100,0);assert(Math.abs(v.x-ex)<1e-8&&Math.abs(v.y-ey)<1e-8)});
   const net=Math.hypot(pts.at(-1).x-pts[0].x,pts.at(-1).y-pts[0].y),con=await sim.locator('#trajectoryChanges tr').evaluateAll(es=>es.map(e=>e.dataset.contribution===''?null:Number(e.dataset.contribution)));
   if(net>1e-10)assert(Math.abs(con.reduce((s,v)=>s+v,0)-net)<1e-8);
  };
  await sim.locator('#themeWeightMode').selectOption('V2');await verifyWeights('V2',priority.map(v=>v/100));
  await sim.locator('#themeWeightMode').selectOption('V3');await verifyWeights('V3',ev.weights);
  await sim.locator('#themeWeightMode').selectOption('V5');await verifyWeights('V5',core.hybridWeights(ev.weights,.5));
  for(const a of [0,73,100]){
   await sim.locator('#hybridShare').evaluate((e,a)=>{e.value=String(a);e.dispatchEvent(new Event('input',{bubbles:true}))},a);
   await verifyWeights('V5',core.hybridWeights(ev.weights,a/100));
   const metrics=await sim.locator('#empiricalMetrics tr[data-model="V5"] td[data-metric]').evaluateAll(es=>es.map(e=>({mode:e.dataset.mode,key:e.dataset.metric,v:Number(e.dataset.value)})));
   assert.equal(metrics.length,4);for(const e of metrics)assert(Math.abs(e.v-ev.hybrid[e.mode][a][e.key])<1e-10);
  }
  await sim.locator('#hybridReset').click();await verifyWeights('V5',core.hybridWeights(ev.weights,.5));
  await sim.locator('#themeWeightMode').selectOption('V4');await sim.locator('#weightResetPriority').click();await verifyWeights('V4',priority.map(v=>v/100));
  await sim.locator('#themeWeightSliders input[data-index="0"]').evaluate(e=>{e.value='30';e.dispatchEvent(new Event('input',{bubbles:true}))});
  await verifyWeights('V4',priority.map((v,i)=>(i===0?30:v)/115));
  await sim.locator('#weightResetEqual').click();await verifyWeights('V4',Array(10).fill(.1));
  await sim.locator('#themeWeightMode').selectOption('V1');await verifyWeights('V1',Array(10).fill(.1));
  // Pure attraction: independently verify fixed 100% scale, no negative forces,
  // both weighting presets, identical cluster membership and longitudinal coordinates.
  await sim.locator('#themeAttraction').selectOption('pure');
  for(const [mode,shares] of [['V1',Array(10).fill(.1)],['V2',priority.map(v=>v/100)],['V5',core.hybridWeights(ev.weights,.5)]]){
   await sim.locator('#themeWeightMode').selectOption(mode);
   await sim.waitForFunction(mode=>!document.querySelector('#trajectoryContent').hidden&&document.querySelector('#trajectoryPlot').dataset.attraction==='pure'&&document.querySelector('#trajectoryPlot').dataset.weightMode===mode,mode,{timeout:180000});
   assert(await sim.locator('#trajectoryReference').isDisabled());
   assert.deepEqual(await snapshot(),baselineWeights);
   assert.deepEqual(await getAngles('themePlot'),angles);
   const p=await sim.locator('#themePlot .theme-point[data-region="'+selected+'"]').evaluate(e=>({x:Number(e.dataset.x),y:Number(e.dataset.y)}));
   const raw=await sim.locator('#themeProfile .theme-profile-row').evaluateAll(es=>es.map(e=>({id:e.dataset.theme,v:Number(e.dataset.raw)})));
   const f=await sim.locator('#themeForceProfile .force-row').evaluateAll(es=>es.map(e=>({id:e.dataset.theme,v:Number(e.dataset.value),w:Number(e.dataset.weight)})));
   assert.equal(raw.length,n);assert.equal(f.length,n);
   let x=0,y=0,score=0;
   for(const z of f){const i=tt.findIndex(t=>t.id===z.id),v=raw.find(q=>q.id===z.id).v;assert(v>=0&&v<=100);assert(Math.abs(z.v-v)<1e-8);assert(z.w>=0&&Math.abs(z.w-v*shares[i]/100)<1e-10);x+=z.w*Math.cos(angles[i]);y+=z.w*Math.sin(angles[i]);score+=v*shares[i]}
   assert(Math.abs(x-p.x)<1e-8&&Math.abs(y-p.y)<1e-8);
   assert.match(await sim.locator('#themeSummary').textContent(),/Viktat attraktionsindex/);
   assert.equal(Number(await sim.locator('#themePlot').getAttribute('data-denominator')),100*n);
   const pts=await sim.locator('#trajectoryPlot .trajectory-point[data-region="'+selected+'"]').evaluateAll(es=>es.map(e=>({x:Number(e.dataset.x),y:Number(e.dataset.y)})));
   assert.equal(pts.length,ty.length);
   pts.forEach((v,y)=>{const ex=fixed[selected].raw[y].reduce((s,d,i)=>s+d*shares[i]*Math.cos(angles[i])/100,0),ey=fixed[selected].raw[y].reduce((s,d,i)=>s+d*shares[i]*Math.sin(angles[i])/100,0);assert(Math.abs(v.x-ex)<1e-8&&Math.abs(v.y-ey)<1e-8)});
   const net=Math.hypot(pts.at(-1).x-pts[0].x,pts.at(-1).y-pts[0].y),con=await sim.locator('#trajectoryChanges tr').evaluateAll(es=>es.map(e=>e.dataset.contribution===''?null:Number(e.dataset.contribution)));
   if(net>1e-10)assert(Math.abs(con.reduce((s,v)=>s+v,0)-net)<1e-8);
  }
  await sim.locator('#themeWeightMode').selectOption('V1');await sim.locator('#themeAttraction').selectOption('median');
  console.log('Ren attraktion: absoluta positiva krafter, viktat index och fasta årsbanor verifierade');
 }
 await sim.locator('#themeCorrStart').click();
 await sim.waitForFunction(()=>!document.querySelector('#themeCorrContent').hidden&&document.querySelector('#themeCorrStatus').textContent.includes('fasta kommuner'),{},{timeout:180000});
 assert.match(await sim.locator('#themeCorrStatus').textContent(),new RegExp(fixedIds.length+' fasta kommuner'));
 async function verifyCorrMatrix(expected){
  for(const [mode,id] of [['absolute','themeCorrAbsolute'],['relative','themeCorrRelative']]){
   const cells=await sim.locator('#'+id+' .tc-cell').evaluateAll(es=>es.map(e=>({i:Number(e.dataset.i),j:Number(e.dataset.j),v:e.dataset.value===''?null:Number(e.dataset.value)})));
   assert.equal(cells.length,tt.length**2);
   for(const c of cells){const v=expected[mode][c.i][c.j];if(v===null)assert.equal(c.v,null);else assert(Math.abs(c.v-v)<1e-8)}
  }
 }
 for(const y of expectedCorr){await sim.locator('#themeCorrYear').selectOption(y.year);await verifyCorrMatrix(y)}
 const last=expectedCorr.at(-1),firstPair=[0,1];
 if(fixedIds.length>=20&&Number.isFinite(last.absolute[0][1])){
  await sim.locator('#themeCorrAbsolute .tc-cell[data-i="0"][data-j="1"]').click();
  assert.equal(await sim.locator('#themeCorrRelative .tc-cell[aria-pressed=true]').count(),2);
  const pts=await sim.locator('#themeCorrTrend circle[data-mode]').evaluateAll(es=>es.map(e=>({mode:e.dataset.mode,year:e.dataset.year,v:Number(e.dataset.value)})));
  for(const p of pts){assert(Math.abs(p.v-expectedCorr.find(e=>e.year===p.year)[p.mode][0][1])<1e-8)}
  assert.equal(pts.length,expectedCorr.reduce((n,r)=>n+['absolute','relative'].filter(m=>Number.isFinite(r[m][0][1])).length,0));
  for(const mode of ['absolute','relative']){
   await sim.locator('#themeCorrScatterMode').selectOption(mode);
   const p=await sim.locator('#themeCorrScatter .tc-scatter-point').evaluateAll(es=>es.map(e=>({id:e.dataset.region,x:Number(e.dataset.x),y:Number(e.dataset.y)})));
   assert.deepEqual(p.map(x=>x.id).sort(),fixedIds);
   for(const z of p){const row=fixed[z.id],offset=mode==='relative'?row.levels.at(-1):0;assert(Math.abs(z.x-(row.raw.at(-1)[0]-offset))<1e-8);assert(Math.abs(z.y-(row.raw.at(-1)[1]-offset))<1e-8)}
  }
  for(const rank of ['absolute','relative','weak','change','stable']){
   await sim.locator('#themeCorrRank').selectOption(rank);
   const vals=await sim.locator('#themeCorrPairs button').evaluateAll(es=>es.map(e=>Number(e.dataset.value)));
   assert.equal(vals.length,10);
   const score=v=>rank==='weak'||rank==='stable'?-Math.abs(v):Math.abs(v);
   for(let i=1;i<vals.length;i++)assert(score(vals[i-1])>=score(vals[i])-1e-10);
  }
  await sim.locator('#themeCorrRank').selectOption('absolute');
 }
 await sim.locator('#themeCorrScatterMode').selectOption('absolute');
 console.log('Temakorrelationer: '+ty.join(',')+' · '+fixedIds.length+' fasta kommuner · 45 temapar');
 for(const y of expectedCorr){const a=[],b=[];for(let i=0;i<tt.length;i++)for(let j=i+1;j<tt.length;j++){if(Number.isFinite(y.absolute[i][j]))a.push(y.absolute[i][j]);if(Number.isFinite(y.relative[i][j]))b.push(y.relative[i][j])}console.log('Temakorrelationer '+y.year+': '+JSON.stringify({n:fixedIds.length,absoluteMeanAbs:a.length?a.reduce((s,v)=>s+Math.abs(v),0)/a.length:null,relativeMeanAbs:b.length?b.reduce((s,v)=>s+Math.abs(v),0)/b.length:null,absoluteNegative:a.filter(v=>v<0).length,relativeNegative:b.filter(v=>v<0).length}))}

 // Robustness: independently calculate a common panel and weighted distances for every variant.
 assert.equal(core.adjustedRand([0,0,1,1],[9,9,8,8]),1);
 assert(Math.abs(core.adjustedRand([0,0,1,1],[0,1,0,1])+.5)<1e-10);
 assert.deepEqual(core.ROBUST_NINE.flatMap(t=>t.questions).sort(),mapped.slice().sort());
 assert.equal(core.ROBUST_NINE.length,9);
 const rmean=a=>a.reduce((s,v)=>s+v,0)/a.length;
 const independentPanel=(ys,coverage,eligible)=>{
  const groups=[tt,core.ROBUST_NINE].map(gs=>gs.map(g=>g.questions.filter(id=>ys.every(y=>direct[y][id]))));
  const rows=[];
  for(const id of eligible.slice().sort()){
   const matched=groups.map(gs=>gs.map(qs=>qs.filter(q=>ys.every(y=>Number.isFinite(direct[y][q][id])))));
   if(matched.some((gs,c)=>gs.some((qs,i)=>!groups[c][i].length||qs.length<Math.ceil(groups[c][i].length*coverage/100-1e-9))))continue;
   rows.push({id,raw:matched.map(gs=>ys.map(y=>gs.map(qs=>rmean(qs.map(q=>direct[y][q][id])))))});
  }
  return {rows,groups,years:ys};
 };
 const independentD=(p,mode,family,omit=-1)=>{
  const c=family==='M4'?1:0,ix=p.groups[c].map((_,i)=>i).filter(i=>i!==omit),ny=p.years.length;
  const vectors=p.rows.map(r=>r.raw[c].map(v=>{const a=ix.map(i=>v[i]);return a.map(x=>mode==='relative'?x-rmean(a):x)}));
  const w=ix.map(i=>family==='M2'?p.groups[c][i].length:1);
  const sd=p.years.map((_,y)=>ix.map((_,i)=>{if(family!=='M3')return 1;const a=vectors.map(v=>v[y][i]),m=rmean(a),s=Math.sqrt(rmean(a.map(x=>(x-m)**2)));return s>1e-10?s:Infinity}));
  return vectors.map(a=>Float64Array.from(vectors.map(b=>Math.sqrt(a.reduce((sum,v,y)=>sum+v.reduce((s,x,i)=>s+w[i]*((x-b[y][i])/sd[y][i])**2,0),0)/(ny*w.reduce((s,v)=>s+v,0))))));
 };
 const labelsOf=(g,n)=>{const a=Array(n);g.forEach((xs,i)=>xs.forEach(x=>a[x]=i));return a};
 const ariIndependent=(a,b)=>{let x=0,y=0,z=0;for(let i=0;i<a.length;i++)for(let j=i+1;j<a.length;j++){const p=a[i]===a[j],q=b[i]===b[j];x+=Number(p);y+=Number(q);z+=Number(p&&q)}const t=a.length*(a.length-1)/2,e=x*y/t,d=(x+y)/2-e;return Math.abs(d)<1e-12?1:(z-e)/d};
 const specs=[['M1',-1],['M2',-1],['M3',-1],['M4',-1],...tt.map((_,i)=>['M5.'+(i+1),i])];
 await sim.locator('#robustStart').click();
 async function verifyRobust(ys,eligible){
  const p=independentPanel(ys,90,eligible),n=p.rows.length;
  if(n<3)return;
  const selected=p.rows.some(r=>r.id==='2580')?'2580':p.rows[0].id,index=p.rows.findIndex(r=>r.id===selected),ids=p.rows.map(r=>r.id),topN=Math.min(10,n-1),k=2;
  await sim.locator('#region').selectOption(selected);
  await sim.waitForFunction(()=>!document.querySelector('#robustContent').hidden&&document.querySelector('#robustStatus').textContent.includes('fasta kommuner'),{},{timeout:180000});
  await sim.locator('#robustK').selectOption(String(k));
  for(const mode of ['absolute','relative']){
   await sim.locator('#themeMode').selectOption(mode);
   assert.match(await sim.locator('#robustStatus').textContent(),new RegExp(n+' fasta kommuner'));
   const matrices=specs.map(([id,omit])=>independentD(p,mode,id.startsWith('M5')?'M5':id,omit));
   const partitions=matrices.map(D=>core.hierarchy(D)[k]),labels=partitions.map(g=>labelsOf(g,n)),base=labels[0];
   const near=matrices.map(D=>ids.map((id,j)=>({id,j,d:D[index][j]})).filter(x=>x.j!==index).sort((a,b)=>a.d-b.d||a.id.localeCompare(b.id)));
   const top=near.map(a=>new Set(a.slice(0,topN).map(z=>z.j)));
   const groups=labels.map(a=>new Set(a.map((v,j)=>v===a[index]&&j!==index?j:-1).filter(j=>j>=0)));
   const expected=specs.map(([id],i)=>{const intersection=[...groups[0]].filter(j=>groups[i].has(j)).length,union=new Set([...groups[0],...groups[i]]).size;return {id,ari:ariIndependent(base,labels[i]),sil:core.silhouette(matrices[i],partitions[i]),baseSil:core.silhouette(matrices[0],partitions[i]),overlap:[...top[0]].filter(j=>top[i].has(j)).length/topN,jaccard:union?intersection/union:1}});
   const rows=await sim.locator('#robustModels tr, #robustLeaveOne tr').evaluateAll(es=>es.map(e=>({id:e.dataset.model,...Object.fromEntries([...e.querySelectorAll('[data-metric]')].map(c=>[c.dataset.metric,Number(c.dataset.value)]))})));
   assert.equal(rows.length,15);
   for(const z of rows){const e=z.id==='M5'?Object.fromEntries(['ari','sil','baseSil','overlap','jaccard'].map(key=>[key,rmean(expected.slice(4).map(x=>x[key]))])):expected.find(x=>x.id===z.id);for(const key of ['ari','sil','baseSil','overlap','jaccard'])assert(Math.abs(z[key]-e[key])<1e-8,z.id+' '+key)}
   const weights=[0,1,1,1,...tt.map(()=>.1)],score=(sets,j)=>sets.reduce((s,v,i)=>s+weights[i]*Number(v.has(j)),0)/weights.reduce((s,v)=>s+v,0);
   const consensus=ids.map((id,j)=>({id,j})).filter(z=>z.j!==index).map(z=>({...z,top:score(top,z.j),group:score(groups,z.j),rank:near[0].findIndex(x=>x.j===z.j)+1})).sort((a,b)=>b.top-a.top||b.group-a.group||a.rank-b.rank||a.id.localeCompare(b.id));
   const actual=await sim.locator('#robustConsensus tr[data-region]').evaluateAll(es=>es.map(e=>({id:e.dataset.region,top:Number(e.dataset.top),group:Number(e.dataset.group),rank:Number(e.dataset.rank)})));
   assert.equal(actual.length,topN);for(const z of actual){const e=consensus.find(x=>x.id===z.id);assert(Math.abs(z.top-e.top)<1e-8&&Math.abs(z.group-e.group)<1e-8&&z.rank===e.rank)}
   for(const mid of ['M1','M2','M3','M4']){
    await sim.locator('#robustModels tr[data-model="'+mid+'"] button').click();
    const a=await sim.locator('#robustNearest tr[data-region]').evaluateAll(es=>es.map(e=>({id:e.dataset.region,d:Number(e.dataset.distance)}))),e=near[specs.findIndex(s=>s[0]===mid)].slice(0,topN);
    assert.deepEqual(a.map(x=>x.id),e.map(x=>x.id));a.forEach((x,i)=>assert(Math.abs(x.d-e[i].d)<1e-8));
   }
   console.log('Temarobusthet '+ys.join(',')+' '+mode+': '+JSON.stringify({n,k,region:selected,models:expected,consensus:consensus.slice(0,10).map(({j,...z})=>z)}));
  }
 }
 await verifyRobust([latest],annualEligible);
 await sim.locator('#period').selectOption('pooled');
 await sim.waitForFunction(period=>!document.querySelector('#robustContent').hidden&&document.querySelector('#robustStatus').textContent.includes(period),ty.join(', '),{timeout:180000});
 await verifyRobust(ty,pooledEligible);
 await sim.locator('#themeMode').selectOption('absolute');

 // Synthesis on exactly the same longitudinal panel in every scenario.
 const sp=independentPanel(ty,90,pooledEligible),sn=sp.rows.length;
 if(sn>=11){
  const sr=sp.rows.some(r=>r.id==='2580')?'2580':sp.rows[0].id,si=sp.rows.findIndex(r=>r.id===sr);
  const scenarios=[...ty.map((year,y)=>({key:year,p:{...sp,years:[year],rows:sp.rows.map(r=>({...r,raw:r.raw.map(a=>[a[y]])}))}})),{key:'pooled',p:sp}];
  const scores=scenarios.map(({key,p})=>({key,...Object.fromEntries(['absolute','relative'].map(mode=>{
   const counts=Array(sn).fill(0);
   for(const [id,omit] of specs.slice(1)){
    const D=independentD(p,mode,id.startsWith('M5')?'M5':id,omit);
    const top=sp.rows.map((r,j)=>({j,id:r.id,d:D[si][j]})).filter(z=>z.j!==si).sort((a,b)=>a.d-b.d||a.id.localeCompare(b.id)).slice(0,10);
    for(const z of top)counts[z.j]+=id.startsWith('M5')?.1:1;
   }
   return [mode,counts.map(v=>v/4)];
  }))}));
  const annual=scores.slice(0,-1),pooled=scores.at(-1),rankAbs=independentD(sp,'absolute','M1')[si],rankRel=independentD(sp,'relative','M1')[si];
  const ranking=sp.rows.map((r,j)=>({id:r.id,j})).filter(z=>z.j!==si).map(z=>{
   const a=annual.map(s=>s.absolute[z.j]),b=annual.map(s=>s.relative[z.j]),annualAbsolute=rmean(a),annualRelative=rmean(b),pooledAbsolute=pooled.absolute[z.j],pooledRelative=pooled.relative[z.j];
   return {...z,annualAbsolute,annualRelative,pooledAbsolute,pooledRelative,score:rmean([...a,...b]),min:Math.min(annualAbsolute,annualRelative,pooledAbsolute,pooledRelative),stableYears:a.filter((v,i)=>v>=.75-1e-10&&b[i]>=.75-1e-10).length};
  });
  const ra=ranking.slice().sort((a,b)=>rankAbs[a.j]-rankAbs[b.j]||a.id.localeCompare(b.id)),rr=ranking.slice().sort((a,b)=>rankRel[a.j]-rankRel[b.j]||a.id.localeCompare(b.id));
  ranking.forEach(z=>{z.rankAbsolute=ra.findIndex(x=>x.id===z.id)+1;z.rankRelative=rr.findIndex(x=>x.id===z.id)+1});
  await sim.locator('#region').selectOption(sr);
  await sim.locator('#synthesisStart').click();
  await sim.waitForFunction(()=>!document.querySelector('#synthesisContent').hidden&&document.querySelector('#synthesisStatus').textContent.includes('fasta kommuner'),{},{timeout:180000});
  assert.match(await sim.locator('#synthesisStatus').textContent(),new RegExp(sn+' fasta kommuner'));
  for(const sort of ['score','min','pooled']){
   await sim.locator('#synthesisSort').selectOption(sort);
   const v=z=>sort==='min'?z.min:sort==='pooled'?rmean([z.pooledAbsolute,z.pooledRelative]):z.score;
   const expected=ranking.slice().sort((a,b)=>v(b)-v(a)||b.score-a.score||b.min-a.min||a.rankAbsolute-b.rankAbsolute||a.id.localeCompare(b.id)).slice(0,10);
   const actual=await sim.locator('#synthesisRanking tr').evaluateAll(es=>es.map(e=>({id:e.dataset.region,...Object.fromEntries([...e.querySelectorAll('[data-metric]')].map(c=>[c.dataset.metric,Number(c.dataset.value)]))})));
   assert.equal(actual.length,10);
   // Exact ordering unless floating point differences occur between tied scores.
   for(let i=0;i<actual.length;i++){const e=ranking.find(z=>z.id===actual[i].id);assert(Math.abs(v(e)-v(expected[i]))<1e-8);for(const k of ['score','annualAbsolute','annualRelative','pooledAbsolute','pooledRelative','stableYears'])assert(Math.abs(actual[i][k]-e[k])<1e-8)}
  }
  await sim.locator('#synthesisSort').selectOption('score');
  const peerId=await sim.locator('#synthesisRanking tr').first().getAttribute('data-region'),pj=sp.rows.findIndex(r=>r.id===peerId);
  await sim.locator('#synthesisRanking tr').first().locator('button').click();
  const actualYears=await sim.locator('#synthesisYears .syn-year').evaluateAll(es=>es.map(e=>({year:e.dataset.year,a:Number(e.dataset.absolute),b:Number(e.dataset.relative)})));
  assert.equal(actualYears.length,ty.length);
  for(const z of actualYears){const e=annual.find(a=>a.key===z.year);assert(Math.abs(z.a-e.absolute[pj])<1e-8&&Math.abs(z.b-e.relative[pj])<1e-8)}
  for(const mode of ['absolute','relative']){
   await sim.locator('#synthesisMode').selectOption(mode);
   const diff=sp.rows[si].raw[0].map((x,y)=>{const u=sp.rows[pj].raw[0][y],d=u.map((v,j)=>v-x[j]);return mode==='relative'?d.map(v=>v-rmean(d)):d});
   const expected=tt.map((t,i)=>{const a=diff.map(d=>d[i]);return {id:t.id,mean:rmean(a),sq:rmean(a.map(v=>v*v))}});
   const total=expected.reduce((s,t)=>s+t.sq,0);
   const actual=await sim.locator('#synthesisThemes tr').evaluateAll(es=>es.map(e=>({id:e.dataset.theme,mean:Number(e.dataset.mean),rms:Number(e.dataset.rms),share:e.dataset.share===''?null:Number(e.dataset.share)})));
   assert.equal(actual.length,tt.length);
   for(const t of actual){const e=expected.find(z=>z.id===t.id);assert(Math.abs(t.mean-e.mean)<1e-8&&Math.abs(t.rms-Math.sqrt(e.sq))<1e-8);if(total>1e-12)assert(Math.abs(t.share-e.sq/total)<1e-8);else assert.equal(t.share,null)}
   assert(Math.abs(Math.sqrt(total/tt.length)-(mode==='absolute'?rankAbs[pj]:rankRel[pj]))<1e-8);
  }
  await sim.locator('#synthesisMode').selectOption('absolute');
  console.log('Samlad temabedömning: '+JSON.stringify({n:sn,region:sr,years:ty,ranking:ranking.slice().sort((a,b)=>b.score-a.score||b.min-a.min||a.rankAbsolute-b.rankAbsolute||a.id.localeCompare(b.id)).slice(0,10).map(({j,...z})=>z)}));
 }
 await sim.screenshot({path:'audit/screenshots/similarity.html.png',fullPage:true});
 assert.deepEqual(simErrors,[]);await sim.close();
 report.push({page:'similarity.html',status:'pass',annual:annualEligible.length,pooled:pooledEligible.length,complete:completeEligible.length});
 console.log('Kommunlikhet: '+latest+' '+annualEligible.length+' kommuner; alla år 90 % '+pooledEligible.length+'; alla år 100 % '+completeEligible.length);
 }
 const annual=await browser.newPage({viewport:{width:1440,height:1000}});
 const annualErrors=[];
 annual.on('pageerror',e=>annualErrors.push(e.message));
 annual.on('response',r=>{if(r.status()>=400&&r.url().includes('site-data/'))annualErrors.push(r.url())});
 await annual.goto('http://127.0.0.1:8000/report.html?from=2021&year=2099');
 await annual.waitForFunction(()=>document.querySelectorAll('#cards .tile').length===7&&document.querySelectorAll('#peers .peer-row').length>1,{},{timeout:180000});
 assert.equal(await annual.locator('#region').inputValue(),'2580');
 assert.deepEqual(await annual.locator('header nav a[href$=".html"]').evaluateAll(a=>a.map(x=>x.getAttribute('href')).sort()),[...pages,'report.html','similarity.html','time.html'].sort());
 assert.equal(await annual.locator('header nav a[aria-current="page"]').getAttribute('href'),'report.html');
 const calendarYear=Number(new Intl.DateTimeFormat('sv-SE',{year:'numeric',timeZone:'Europe/Stockholm'}).format(new Date()));
 const reportYears=catalog.years.map(String).filter(y=>Number(y)<=calendarYear).sort((a,b)=>Number(a)-Number(b));
 const latest=reportYears.at(-1),first=reportYears[0],previous=String(Number(latest)-1);
 const comparisonYears=[previous,latest];
 const summary=JSON.parse(fs.readFileSync('site-data/summary/'+latest+'.json','utf8'));
 const expected=summary['TAB5878:1240'].values['2580'].toLocaleString('sv-SE',{maximumFractionDigits:1})+' %';
 assert.equal(await annual.locator('#cards .big').first().textContent(),expected);
 const coreKeys=['TAB5878:1240','TAB5870:1100','TAB5879:470','TAB5874:1200','TAB5876:1220','TAB4470:020','TAB4470:040'];
 const fmtAnnual=v=>v==null?'–':v.toLocaleString('sv-SE',{maximumFractionDigits:1});
 const series=Object.fromEntries(reportYears.map(y=>[y,JSON.parse(fs.readFileSync('site-data/summary/'+y+'.json','utf8'))]));
 const coreEvidence=coreKeys.map(k=>({question:k,years:comparisonYears.map(y=>{const x=series[y]?.[k],v=x?.values?.['2580']??null;return {year:y,value:v,median:x?.median??null,rank:v==null?null:1+Object.values(x.values).filter(z=>z>v).length,n:x?.n??0,uncertainty:x?.uncertainty?.['2580']??null}})}));
 assert.equal(await annual.locator('#coreHistory tr').count(),coreKeys.length);
 assert.equal(await annual.locator('#coreHistoryHead th').count(),3);
 // Verify the exact seven questions, all peer values, sorting and highlighted Luleå.
 const peerCodes=['2580','2480','2582','2581','2482','2281','2180','0780','1488','1487'].filter(r=>catalog.regions[r]);
 const overview=await annual.locator('#positionOverview .position-item').evaluateAll(bs=>bs.map(b=>({key:b.dataset.question,value:b.dataset.value,median:b.dataset.median})));
 assert.deepEqual(overview.map(x=>x.key),coreKeys);
 for(const x of overview){
  const cur=summary[x.key],v=cur?.values?.['2580'],m=cur?.median;
  assert.equal(x.value,Number.isFinite(v)?String(v):'');
  assert.equal(x.median,Number.isFinite(m)?String(m):'');
  await annual.locator('#positionQuestion').selectOption(x.key);
  const peerRows=await annual.locator('#peers .peer-row').evaluateAll(rs=>rs.map(r=>({region:r.dataset.region,value:r.dataset.value,selected:r.classList.contains('selected'),width:r.querySelector('i')?.style.width,median:r.querySelector('b')?.style.left})));
  assert.deepEqual(peerRows.map(r=>r.region),[...peerCodes].sort((a,b)=>(cur?.values?.[b]??-Infinity)-(cur?.values?.[a]??-Infinity)||a.localeCompare(b)));
  for(const r of peerRows){const expected=cur?.values?.[r.region];assert.equal(r.value,Number.isFinite(expected)?String(expected):'');assert.equal(r.selected,r.region==='2580');if(Number.isFinite(expected))assert.equal(parseFloat(r.width),expected);if(Number.isFinite(m))assert.equal(parseFloat(r.median),m)}
 }
 await annual.locator('#positionOverview .position-item').first().click();
 assert.equal(await annual.locator('#positionQuestion').inputValue(),coreKeys[0]);
 assert.equal(await annual.locator('#positionOverview .position-item').first().getAttribute('aria-pressed'),'true');

 assert.deepEqual(await annual.locator('#coreHistoryHead th').evaluateAll(hs=>hs.map(h=>h.firstChild.textContent)),['Indikator',previous,latest]);
 for(let i=0;i<coreKeys.length;i++){
   const cells=await annual.locator('#coreHistory tr').nth(i).locator('td').allTextContents();
   assert.deepEqual(cells.slice(1),coreEvidence[i].years.map(x=>x.value==null?'–':fmtAnnual(x.value)+' % · '+x.rank+'/'+x.n));
   const last=coreEvidence[i].years.at(-1);
   assert.equal(await annual.locator('#cards .big').nth(i).textContent(),fmtAnnual(last.value)+(last.value==null?'':' %'));
 }
 const findings=JSON.parse(fs.readFileSync('site-data/lulea-findings.json','utf8'));
 const eligible=q=>q&&!['TAB5864','TAB5872'].includes(q.table)&&!/korruption/i.test(q.label);
 let historic=findings;
 if(findings.years.map(String).join(',')!==reportYears.join(',')){
  const bundles=Object.fromEntries(reportYears.map(y=>[y,JSON.parse(fs.readFileSync('site-data/regions/2580/'+y+'.json','utf8'))]));
  const persistent=[];
  const get=(q,y,b)=>{const cube=bundles[y]?.[q.files[y]],i=cube?.backgrounds?.indexOf(b)??-1,row=cube?.regions?.['2580'];return i>=0?[row?.result?.[i],row?.uncertainty?.[i]]:[null,null]};
  for(const [k,q] of Object.entries(catalog.questions))if(eligible(q))for(const [b,group_label] of Object.entries(catalog.backgrounds))if(b!=='000'){
   const ds=[];let above=0,below=0,assessed=0;
   for(const y of reportYears){const [v,u]=get(q,y,b),[t,tu]=get(q,y,'000');if(!Number.isFinite(v)||!Number.isFinite(t))continue;ds.push(v-t);if(!Number.isFinite(u)||!Number.isFinite(tu))continue;assessed++;if(v-u>t+tu+1e-9)above++;if(v+u<t-tu-1e-9)below++}
   if((above>=3&&ds.every(d=>d>=-1e-9))||(below>=3&&ds.every(d=>d<=1e-9))){ds.sort((a,b)=>a-b);persistent.push({question:k,group:b,group_label,above,below,assessed,median:(ds[Math.floor((ds.length-1)/2)]+ds[Math.floor(ds.length/2)])/2})}
  }
  persistent.sort((a,b)=>Math.max(b.above,b.below)-Math.max(a.above,a.below)||Math.abs(b.median)-Math.abs(a.median));
  historic={years:reportYears,persistent};
 }
 const rural=historic.persistent.filter(x=>x.group==='120'&&x.below>=3&&x.median<0&&coreKeys.includes(x.question)).slice(0,10);
 assert.equal(await annual.locator('#geographyRows tr').count(),Math.max(1,rural.length));
 if(rural.length){for(let i=0;i<rural.length;i++){const cells=await annual.locator('#geographyRows tr').nth(i).locator('td').allTextContents();assert.equal(cells[2],fmtAnnual(rural[i].median));assert.equal(cells[3],rural[i].below+' av '+rural[i].assessed)}}
 const evidence={reportYear:latest,comparisonYear:previous,core:coreEvidence,rural,historicalYears:reportYears};
 fs.writeFileSync('audit/annual-report-evidence.json',JSON.stringify(evidence,null,2));
 console.log('ANNUAL REPORT EVIDENCE',JSON.stringify(evidence));

 // The report uses official public data for its latest year, not a provisional supplement.
 assert.equal(await annual.locator('#early2026').count(),0);
 if(catalog.years.includes('2026'))assert(Number(latest)>=2026);
 console.log('Årsrapport: officiellt undersökningsår '+latest+' jämfört med '+previous);
 assert.equal(await annual.locator('#from').textContent(),previous);
 assert.equal(await annual.locator('#reportYear').textContent(),latest);
 assert.equal(await annual.locator('#from option').count(),0);
 assert.equal(await annual.locator('#latestHeader').evaluate(e=>e.firstChild.textContent),latest+' (%)');
 assert.equal(await annual.evaluate(()=>new URLSearchParams(location.search).has('from')),false);
 assert.equal(await annual.locator('#swot article').count(),4);
 assert.equal(await annual.locator('#coverYear').textContent(),'Årsrapport '+latest+' · jämförelse '+previous);
 const chapters=annual.locator('#themeChapters .theme-chapter');
 assert.equal(await chapters.count(),3);
 const chapterData=await chapters.evaluateAll(nodes=>nodes.map(el=>({id:el.dataset.chapter,n:Number(el.dataset.questionCount),links:[...el.querySelectorAll('details tbody tr td:first-child a')].map(a=>new URL(a.href).searchParams.get('question')),focus:[...el.querySelectorAll('.theme-chart-row')].map(r=>({key:r.dataset.question,values:[...r.querySelectorAll('.paired-label')].map(x=>x.textContent)}))})));
 const eligibleKeys=[...coreKeys].sort();
 assert.deepEqual(chapterData.flatMap(c=>c.links).sort(),eligibleKeys,'Every focus question must belong to exactly one thematic chapter');
 for(const ch of chapterData){
   assert.equal(ch.n,ch.links.length);
   for(const row of ch.focus){const x=summary[row.key];assert(ch.links.includes(row.key));assert.deepEqual(row.values,[x?.values?.['2580'],x?.median].map(v=>Number.isFinite(v)?fmtAnnual(v)+' %':'–'))}
 }
 assert.equal(await annual.locator('#themeChapters .theme-note').count(),3);
 assert.equal(await annual.locator('main > section > h2 .panel-top').count(),await annual.locator('main > section > h2 .panel-controls').count());
 const popData=JSON.parse(fs.readFileSync('site-data/population.json','utf8'));
 const med=v=>{const s=[...v].sort((a,b)=>a-b);return s.length?(s[Math.floor((s.length-1)/2)]+s[Math.floor(s.length/2)])/2:null};
 const structuralSeries={};
 await annual.locator('#structFilter').selectOption('all');
 for(const mode of ['all','pop20','pop25']){
  await annual.locator('#structRef').selectOption(mode);
  const actual=await annual.locator('#structRows tr[data-question]').evaluateAll(rs=>Object.fromEntries(rs.map(r=>[r.dataset.question,[...r.querySelectorAll('td[data-gap]')].map(c=>c.dataset.gap===''?null:Number(c.dataset.gap))])));
  assert.deepEqual(Object.keys(actual).sort(),eligibleKeys);
  structuralSeries[mode]=actual;
  for(const key of eligibleKeys)for(const [i,y] of reportYears.entries()){
   const x=series[y][key],v=x?.values?.['2580'];let ref=x?.median;
   if(mode!=='all'){const vals=popData.years[y]||{},base=vals['2580'];let peers=Object.entries(vals).filter(([r,n])=>Number.isFinite(base)&&base>0&&r!=='2580'&&Number.isFinite(n)).sort((a,b)=>Math.abs(a[1]-base)-Math.abs(b[1]-base)||a[0].localeCompare(b[0]));peers=mode==='pop20'?peers.slice(0,20):peers.filter(([,n])=>Math.abs(n-base)/base<=.25);const vs=peers.map(([r])=>x?.values?.[r]).filter(Number.isFinite);ref=vs.length>=3?med(vs):null}
   const expect=Number.isFinite(v)&&Number.isFinite(ref)?v-ref:null;
   assert.equal(actual[key][i],expect,key+' '+y+' '+mode);
  }
  const points=await annual.locator('#structPlot circle').evaluateAll(cs=>cs.map(c=>({key:c.dataset.question,d:Number(c.dataset.change),m:Number(c.dataset.longgap)})));
  const expectedPoints=eligibleKeys.filter(k=>actual[k].filter(Number.isFinite).length>=3&&Number.isFinite(series[latest][k]?.values?.['2580'])&&Number.isFinite(series[previous]?.[k]?.values?.['2580']));
  assert.deepEqual(points.map(p=>p.key).sort(),expectedPoints.sort());
  for(const p of points){assert.equal(p.m,med(actual[p.key].filter(Number.isFinite)));assert.equal(p.d,series[latest][p.key].values['2580']-series[previous][p.key].values['2580'])}
 }
 await annual.locator('#structRef').selectOption('all');
 await annual.locator('#structFilter').selectOption('persistent');
 const filtered=await annual.locator('#structRows tr[data-question]').evaluateAll(rs=>rs.map(r=>r.dataset.kind));
 assert(filtered.every(k=>k==='positive'||k==='negative'));
 assert.equal(await annual.locator('#structThemes p').count(),3);
 // Independently verify all strategy classifications using audited source values.
 await annual.locator('#strategyFilter').selectOption('all');
 const strategy=await annual.locator('#strategyRows tr[data-question]').evaluateAll(rs=>rs.map(r=>({key:r.dataset.question,priority:r.dataset.priority,stable:r.dataset.stable,groupCount:Number(r.dataset.groupCount),level:r.cells[2].dataset.sortValue,gap:r.cells[3].dataset.sortValue,change:r.cells[4].dataset.sortValue})));
 assert.deepEqual(strategy.map(x=>x.key).sort(),eligibleKeys);
 const modes=['all','pop20','pop25'];
 const classify=vs=>{const a=vs.filter(Number.isFinite);return a.length<3?'missing':a.every(v=>v>1e-9)?'positive':a.every(v=>v< -1e-9)?'negative':'mixed'};
 for(const row of strategy){
  const k=row.key,seqs=modes.map(m=>structuralSeries[m][k]),types=seqs.map(classify);
  const stable=types.every((t,i)=>t==='positive'&&Number.isFinite(seqs[i].at(-1))&&seqs[i].at(-1)>1e-9)?'positive':types.every((t,i)=>t==='negative'&&Number.isFinite(seqs[i].at(-1))&&seqs[i].at(-1)< -1e-9)?'negative':types.some((t,i)=>t==='missing'||!Number.isFinite(seqs[i].at(-1)))?'missing':['positive','negative'].includes(types[0])?'sensitive':'mixed';
  const cur=series[latest]?.[k],old=series[previous]?.[k],v=cur?.values?.['2580'],o=old?.values?.['2580'],u=cur?.uncertainty?.['2580'],ou=old?.uncertainty?.['2580'];
  const gap=Number.isFinite(v)&&Number.isFinite(cur?.median)?v-cur.median:null,d=Number.isFinite(v)&&Number.isFinite(o)?v-o:null,groupCount=historic.persistent.filter(z=>z.question===k&&z.below>=3&&z.median<0).length;
  const concern=gap< -1e-9||v<50||stable==='negative'||groupCount>0,down=Number.isFinite(d)&&d< -1e-9,sep=down&&[v,u,o,ou].every(Number.isFinite)&&v+u<o-ou-1e-9;
  const priority=!Number.isFinite(v)||!Number.isFinite(gap)?'missing':sep&&concern?'1':stable==='negative'||v<50||groupCount>0?'2':gap< -1e-9||down?'3':stable==='positive'?'4':'5';
  assert.equal(row.stable,stable,k+' stability');assert.equal(row.priority,priority,k+' priority');assert.equal(row.groupCount,groupCount,k+' group evidence');
  for(const [name,n] of [['level',v],['gap',gap],['change',d]])assert.equal(row[name],Number.isFinite(n)?String(n):'',k+' '+name);
 }
 assert.equal(await annual.locator('#swotMetrics .strategy-metric').count(),4);
 assert.equal(await annual.locator('#priorityCounts .strategy-metric').count(),6);
 const countText=await annual.locator('#priorityCounts .strategy-metric strong').allTextContents();
 assert.deepEqual(countText.map(Number),['1','2','3','4','5','missing'].map(k=>strategy.filter(x=>x.priority===k).length));
 for(const k of ['1','2','3','4','5','missing']){
   await annual.locator('#strategyFilter').selectOption(k);
   assert.equal(await annual.locator('#strategyRows tr[data-question]').count(),strategy.filter(x=>x.priority===k).length);
 }
 await annual.locator('#strategyFilter').selectOption('all');
 await annual.locator('#strategyTheme').selectOption('place');
 assert.deepEqual((await annual.locator('#strategyRows tr[data-question]').evaluateAll(rs=>rs.map(r=>r.dataset.question))).sort(),chapterData.find(c=>c.id==='place').links.sort());
 await annual.locator('#strategyTheme').selectOption('');
 await annual.locator('#strategyFilter').selectOption('attention');
 fs.writeFileSync('audit/annual-strategy-evidence.json',JSON.stringify({reportYear:latest,comparisonYear:previous,counts:countText.map(Number),rows:strategy},null,2));
 console.log('ANNUAL STRATEGY EVIDENCE',JSON.stringify({reportYear:latest,comparisonYear:previous,counts:countText.map(Number),priority1:strategy.filter(x=>x.priority==='1').map(x=>x.key),priority2:strategy.filter(x=>x.priority==='2').map(x=>x.key)}));



 // All report tables, including collapsed detail tables, are limited to ten data rows.
 const longTables=await annual.locator('main table').evaluateAll(ts=>ts.map(t=>({id:t.tBodies[0]?.id||t.closest('section')?.id,rows:[...t.tBodies].reduce((n,b)=>n+b.rows.length,0)})).filter(t=>t.rows>10));
 assert.deepEqual(longTables,[],'No report table may exceed ten data rows');
 assert.equal(await annual.locator('#fromHeader').evaluate(e=>e.firstChild.textContent),previous+' (%)');
 const annualLinks=await annual.locator('a[href^="trends.html?"]').evaluateAll(as=>as.map(a=>[new URL(a.href).searchParams.get('from'),new URL(a.href).searchParams.get('to')]));
 assert(annualLinks.length>0&&annualLinks.every(([f,t])=>f===previous&&t===latest));
 // Editorial summary must agree with the source and the independently audited strategy matrix.
 assert.equal(await annual.locator('#execPeriod').textContent(),'Årsrapport '+latest+' · jämförelse '+previous+' · Luleå kommun');
 const execCards=await annual.locator('#execCore .exec-tile').evaluateAll(rs=>rs.map(r=>({key:r.dataset.question,value:r.dataset.value,change:r.dataset.change,bar:r.querySelector('.exec-bar i')?.style.width,marker:r.querySelector('.exec-bar b')?.style.left})));
 assert.deepEqual(execCards.map(x=>x.key),coreKeys);
 for(const x of execCards){const cur=series[latest]?.[x.key],v=cur?.values?.['2580'],m=cur?.median,old=series[previous]?.[x.key]?.values?.['2580'];
   assert.equal(x.value,Number.isFinite(v)?String(v):'');
   assert.equal(x.change,Number.isFinite(v)&&Number.isFinite(old)?String(v-old):'');
   if(Number.isFinite(v))assert.equal(parseFloat(x.bar),v);
   if(Number.isFinite(m))assert.equal(parseFloat(x.marker),m);
 }
 assert.equal(await annual.locator('#execFindings .exec-finding').count(),3);
 assert.deepEqual((await annual.locator('#execSignals .exec-signal strong').allTextContents()).map(Number),countText.slice(0,3).map(Number));
 const contents=await annual.locator('main > nav.toc a').evaluateAll(as=>as.map(a=>a.getAttribute('href').slice(1)));
 const panels=await annual.locator('main > section').evaluateAll(rs=>rs.map(r=>r.id));
 assert.deepEqual(contents,panels);
 assert.equal(new Set(contents).size,11);
 assert.equal(await annual.locator('main > section > h2 .panel-top').count(),panels.length);
 // Check narrow-screen presentation without requiring wide tables to fit outside their scroll containers.
 await annual.setViewportSize({width:390,height:844});
 const mobileLayout=await annual.evaluate(()=>{
  const width=window.innerWidth,scrollWidth=document.documentElement.scrollWidth;
  const offenders=[...document.querySelectorAll('body *')].filter(el=>!el.closest('.scroll')&&el.getClientRects().length).map(el=>({tag:el.tagName,id:el.id,cls:typeof el.className==='string'?el.className:'',right:Math.round(el.getBoundingClientRect().right),width:Math.round(el.getBoundingClientRect().width)})).filter(el=>el.right>width+2).sort((a,b)=>b.right-a.right).slice(0,20);
  return {width,scrollWidth,offenders};
 });
 console.log('ANNUAL REPORT MOBILE LAYOUT',JSON.stringify(mobileLayout));
 assert(mobileLayout.scrollWidth<=mobileLayout.width+2,'Report page has horizontal overflow at mobile width: '+JSON.stringify(mobileLayout));
 await annual.screenshot({path:'audit/screenshots/report-mobile.png',fullPage:false});
 await annual.setViewportSize({width:1440,height:1000});
 // Exercise both print actions without opening a native print dialog.
 await annual.evaluate(()=>{window.print=()=>{window.__reportPrintScope=document.body.classList.contains('print-summary')?'summary':'full';window.dispatchEvent(new Event('beforeprint'))}});
 await annual.locator('#printSummary').click();
 assert.equal(await annual.evaluate(()=>window.__reportPrintScope),'summary');
 await annual.emulateMedia({media:'print'});
 assert.equal(await annual.locator('#executive').isVisible(),true);
 assert.equal(await annual.locator('#overview').isVisible(),false);
 const pdf=await annual.pdf({path:'audit/annual-summary-a4.pdf',preferCSSPageSize:true,printBackground:true});
 const pageCount=(pdf.toString('latin1').match(/\/Type\s*\/Page\b/g)||[]).length;
 assert.equal(pageCount,1,'Executive summary must occupy exactly one printed A4 page');
 await annual.evaluate(()=>window.dispatchEvent(new Event('afterprint')));
 await annual.emulateMedia({media:'screen'});
 await annual.locator('#print').click();
 assert.equal(await annual.evaluate(()=>window.__reportPrintScope),'full');
 await annual.emulateMedia({media:'print'});
 assert.equal(await annual.locator('#overview').isVisible(),true);
 assert.equal(await annual.locator('#printStrategyContext').isVisible(),true);
 assert.match(await annual.locator('#printStrategyContext').textContent(),/Utrednings- och uppföljningssignaler/);
 assert.equal(await annual.locator('#thematic details:not([open]) table').first().isVisible(),false);
 await annual.pdf({path:'audit/annual-full-a4.pdf',preferCSSPageSize:true,printBackground:true});
 await annual.evaluate(()=>window.dispatchEvent(new Event('afterprint')));
 await annual.emulateMedia({media:'screen'});
 assert.deepEqual(annualErrors,[]);
 await annual.screenshot({path:'audit/screenshots/report.html.png',fullPage:true});
 report.push({page:'report.html',status:'pass'});
 await annual.close();
 // With an older official catalog, report falls back to its newest published
 // year, without using unpublished or provisional data.
 const fallback=await browser.newPage(),fallbackYears=reportYears.slice(0,-1),fallbackLatest=fallbackYears.at(-1),requests=[];
 fallback.on('request',r=>requests.push(r.url()));
 await fallback.route('**/site-data/catalog.json',route=>route.fulfill({contentType:'application/json',body:JSON.stringify({...catalog,years:fallbackYears})}));
 await fallback.goto('http://127.0.0.1:8000/report.html?from='+first);
 await fallback.waitForFunction(()=>document.querySelector('#structRows tr')&&document.querySelector('#status').textContent.startsWith('Luleå · SCB'),{},{timeout:180000});
 assert.equal(await fallback.locator('#reportYear').textContent(),fallbackLatest);
 assert.equal(await fallback.locator('#from').textContent(),String(Number(fallbackLatest)-1));
 assert.equal(await fallback.locator('#early2026').count(),0);
 assert(!requests.some(u=>u.includes('/summary/'+latest+'.json')||u.includes('/regions/2580/'+latest+'.json')));
 await fallback.close();
 // A missing preceding year must never silently select an older comparison year.
 const gap=await browser.newPage();
 await gap.route('**/site-data/catalog.json',route=>route.fulfill({contentType:'application/json',body:JSON.stringify({...catalog,years:reportYears.filter(y=>y!==previous)})}));
 await gap.goto('http://127.0.0.1:8000/report.html?from='+first);
 await gap.waitForFunction(()=>document.querySelector('#status').textContent.startsWith('Luleå · SCB'),{},{timeout:180000});
 assert.equal(await gap.locator('#from').textContent(),previous);
 assert.match(await gap.locator('#periodNote').textContent(),/Jämförelseåret saknar data/);
 assert.equal(await gap.locator('#changes tr').count(),0);
 assert.equal(await gap.locator('#structPlot circle').count(),0);
 await gap.close();
 const stale=await browser.newPage();
 await stale.route('**/site-data/catalog.json',route=>route.fulfill({contentType:'application/json',body:JSON.stringify({years:catalog.years})}));
 for(const name of pages){
   await stale.goto('http://127.0.0.1:8000/'+name);
   await stale.waitForFunction(()=>document.querySelector('#status')?.textContent.includes('Äldre eller ofullständigt datapaket'));
   assert.equal(await stale.locator('tbody tr').count(),0);
 }
 await stale.close();
 }finally{fs.mkdirSync('audit',{recursive:true});fs.writeFileSync('audit/browser-report.json',JSON.stringify(report,null,2));await browser.close()}
})().catch(e=>{console.error(e);process.exit(1)});
