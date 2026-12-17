const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const syntheticOnly=process.argv.includes('--synthetic');
const base='http://127.0.0.1:8000/';
const read=p=>JSON.parse(fs.readFileSync('site-data/'+p,'utf8'));
const valid=Number.isFinite;
const fixture={
 years:['2021','2022','2023','2024','2025'],
 regions:{'00':'Riket','25':'Norrbottens län','2580':'Luleå','2582':'Boden'},
 tables:{test:'Test'},region_bundles:true,uncertainty_available:true,summary_available:true,result_policy:'direct_scb_only_v1',
 questions:Object.fromEntries(['gap','opposite','size','unclear','no-margin','national-gap','corruption'].map(k=>[k,{label:k==='corruption'?'Korruption':k,table:'test',files:Object.fromEntries(['2021','2022','2023','2024','2025'].map(y=>[y,k+'/'+y]))}]))
};
// Synthetic disconnected years and all five classes; values are not real SCB data.
const data={
 '00':{gap:[30,31,37,48,50],opposite:[20,25,30,35,40],size:[20,25,30,35,40],unclear:[50,50,51,51,52],'no-margin':[20,25,30,35,40],'national-gap':[null,20,25,30,35],corruption:[20,25,30,35,40]},
 '2580':{gap:[30,null,40,null,50],opposite:[50,45,40,35,30],size:[20,25,30,35,47],unclear:[40,45,50,55,60],'no-margin':[20,25,30,35,40],'national-gap':[20,25,30,35,40],corruption:[20,25,30,35,40]},
};
function mockBundle(region,year){
 const rows=data[region==='00'?'00':'2580'],i=fixture.years.indexOf(year);
 return Object.fromEntries(Object.entries(rows).map(([k,arr])=>{
  const v=arr[i],u=v===null||region!=='00'&&k==='no-margin'&&i===4?null:1;
  return [fixture.questions[k].files[year],{backgrounds:['000'],regions:{[region]:{result:[v],uncertainty:[u],provenance:[v===null?null:'SCB']}}}];
 }));
}
function expected(catalog,bundle,region,end,period,mode,tolerance,filter){
 const years=catalog.years.map(String).filter(y=>y<=end).sort();
 const readSeries=r=>Object.fromEntries(Object.entries(catalog.questions).map(([k,q])=>[k,years.map(year=>{
  const cube=bundle(r,year)?.[q.files[year]],i=cube?.backgrounds.indexOf('000')??-1,row=cube?.regions?.[r];
  return {year,v:row?.provenance?.[i]==='SCB'?row.result[i]:null,u:row?.uncertainty?.[i]??null};
 })]));
 const l=readSeries(region),n=readSeries('00'),participating=years.filter((y,i)=>Object.values(l).some(s=>valid(s[i].v)));
 const result={};
 for(const [k,s] of Object.entries(l)){
  const observed=s.filter(x=>valid(x.v)),eligible=period==='question'?observed:s.filter(x=>participating.includes(x.year));
  const b=eligible.at(-1),a=mode==='long'?eligible[0]:mode==='previous'?eligible.at(-2):s.find(x=>b&&Number(x.year)===Number(b.year)-1);
  const from=a?.year||'',to=b?.year||'';
  const difference=(x,y)=>!/korruption/i.test(catalog.questions[k].scb_label??catalog.questions[k].label)&&x&&y&&x.year!==y.year&&[x.v,x.u,y.v,y.u].every(valid)&&x.u>=0&&y.u>=0?{d:y.v-x.v,u:x.u+y.u}:null;
  const local=difference(a,b),national=difference(n[k].find(x=>x.year===from),n[k].find(x=>x.year===to));
  let cls='missing';
  if(local&&national){
   if(Math.abs(national.d)<=national.u+1e-9||Math.abs(local.d)<=1e-9)cls='unclear';
   else if(Math.sign(local.d)!==Math.sign(national.d))cls='red';
   else cls=Math.abs(local.d-national.d)<=tolerance+1e-9?'green':'yellow';
  }
  if(!filter||cls===filter||filter==='grey'&&['missing','unclear'].includes(cls))result[k]={from,to,local:local?.d??null,national:national?.d??null,cls};
 }
 return result;
}
async function check(page,catalog,bundle,params){
 await page.goto(base+'time.html?'+new URLSearchParams(params),{waitUntil:'domcontentloaded'});
 await page.waitForFunction(()=>document.querySelector('#status')?.textContent.includes('jämförbara frågor'),{},{timeout:180000});
 const national=params.region==='00';
 for(const id of ['nationalHead','nationalNote','nationalToleranceLabel','nationalFilterLabel'])assert.equal(await page.locator('#'+id).isVisible(),!national,id);
 const expectedRows=expected(catalog,bundle,params.region,params.year,params.periodMode,params.difference,Number(params.tolerance),params.nationalFilter);
 if(national){
  assert.equal(await page.locator('#rows td[data-pattern]').count(),0);
  assert.equal(await page.locator('#rows tr').count(),Object.keys(catalog.questions).length);
  return;
 }
 const actual=await page.locator('#rows tr').evaluateAll(rows=>Object.fromEntries(rows.map(row=>{
  const td=row.querySelector('td[data-pattern]'),d=td.dataset,f=x=>x===''?null:Number(x);
  const icon=td.querySelector('span'),label=icon.getAttribute('aria-label');
  if(d.patternFrom&&d.patternTo&&d.patternFrom!==d.patternTo&&!label.startsWith(d.patternFrom+' → '+d.patternTo+': '))throw Error('Missing matching years in icon');
  if(icon.title!==label||label.length>200||(label.match(/\./g)||[]).length>2)throw Error('Long or inconsistent icon explanation');
  return [row.dataset.question,{from:d.patternFrom,to:d.patternTo,local:f(d.patternLocal),national:f(d.patternNational),cls:d.pattern}];
 })));
 assert.deepEqual(actual,expectedRows,JSON.stringify(params));
}
// Run the actual production time endpoint selector and the shared classifier in Node as well.
function unit(){
 require('../national-pattern.js');
 const source=fs.readFileSync('time.html','utf8');
 const vm=require('node:vm');
 const core=vm.runInNewContext('const finite=Number.isFinite;'+source.slice(source.indexOf('function interval(a,b)'),source.indexOf('const names={above:'))+';({compare,timePattern})');
 for(const region of ['2580','25'])for(const period of ['question','municipality'])for(const mode of ['long','previous','calendar'])for(const tolerance of [2,5,10]){
  const exp=expected(fixture,mockBundle,region,'2025',period,mode,tolerance,'');
  for(const [k,q] of Object.entries(fixture.questions)){
   const series=r=>fixture.years.map(year=>{const row=mockBundle(r,year)[q.files[year]].regions[r];return {year,v:row.result[0],u:row.uncertainty[0]}});
   const excluded=/korruption/i.test(q.scb_label??q.label),comp=core.compare(series(region),fixture.years,period,excluded),p=core.timePattern({...comp,excluded},mode,series('00'));
   assert.deepEqual({from:p.from,to:p.to,local:p.l[0]?.[0]??null,national:p.n[0]?.[0]??null,cls:NationalPattern.classify(p.l,p.n,tolerance)},exp[k]);
  }
 }
 console.log('Production time endpoint and classification unit tests: 252 synthetic cases PASS');
}
unit();
if(process.argv.includes('--unit-only'))process.exit(0);
(async()=>{
 const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{})});
 try{
  const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  // Control changes and no-substitution rules explicitly tested against synthetic bundles.
  await page.route('**/site-data/**',route=>{
   const path=new URL(route.request().url()).pathname.split('/site-data/')[1];
   const m=path.match(/^regions\/(\d+)\/(\d+)\.json$/);
   const payload=path==='catalog.json'?fixture:m?mockBundle(m[1],m[2]):null;
   return route.fulfill({status:payload?200:404,contentType:'application/json',body:JSON.stringify(payload)});
  });
  const params={region:'2580',year:'2025',periodMode:'question',difference:'long',tolerance:'5',nationalFilter:''};
  await check(page,fixture,mockBundle,params);
  const cls=k=>page.locator('#rows tr[data-question="'+k+'"] td[data-pattern]').getAttribute('data-pattern');
  assert.equal(await cls('gap'),'green');assert.equal(await cls('opposite'),'red');assert.equal(await cls('size'),'yellow');assert.equal(await cls('unclear'),'unclear');assert.equal(await cls('no-margin'),'missing');assert.equal(await cls('national-gap'),'missing');assert.equal(await cls('corruption'),'missing');
  const select=async(id,value)=>{await page.locator('#'+id).selectOption(value);await page.waitForFunction(([k,v])=>new URLSearchParams(location.search).get(k)===v,[id,value]);};
  await select('tolerance','10');assert.equal(await cls('size'),'green');
  await select('nationalFilter','red');assert.deepEqual(await page.locator('#rows tr').evaluateAll(r=>r.map(x=>x.dataset.question)),['opposite']);
  await select('nationalFilter','grey');assert.equal(await page.locator('#rows tr').count(),4);
  await select('nationalFilter','');
  await select('difference','previous');
  const gap=page.locator('#rows tr[data-question="gap"] td[data-pattern]');
  assert.equal(await gap.getAttribute('data-pattern-from'),'2023');assert.equal(await gap.getAttribute('data-pattern-to'),'2025');assert.equal(await gap.getAttribute('data-pattern-national'),'13');
  await select('difference','calendar');assert.equal(await cls('gap'),'missing');assert.equal(await gap.getAttribute('data-pattern-from'),'2024');
  await select('periodMode','municipality');await select('difference','previous');assert.equal(await cls('gap'),'missing');
  await select('region','25');assert(await page.locator('#nationalHead').isVisible());
  await select('nationalFilter','red');await select('region','00');assert(await page.locator('#nationalHead').isHidden());assert.equal(await page.locator('#rows tr').count(),7);
  assert.deepEqual(errors,[]);
  await page.close();
  console.log('Synthetic time national pattern: all classes, exact years, gap, filters and regions PASS');
  if(!syntheticOnly){
   const catalog=read('catalog.json'),bundles=new Map();
   const bundle=(r,y)=>{const k=r+'/'+y;if(!bundles.has(k))bundles.set(k,read('regions/'+k+'.json'));return bundles.get(k)};
   const real=await browser.newPage({viewport:{width:1440,height:1000}}),realErrors=[];
   real.on('pageerror',e=>realErrors.push(e.message));
   const year=String(catalog.years.at(-1)),opts={year,periodMode:'question',difference:'long',tolerance:'5',nationalFilter:''};
   for(const region of ['2580','2582','25'])for(const periodMode of ['question','municipality'])for(const difference of ['long','previous','calendar'])await check(real,catalog,bundle,{...opts,region,periodMode,difference});
   for(const tolerance of ['2','10'])for(const nationalFilter of ['green','yellow','red','grey'])await check(real,catalog,bundle,{...opts,region:'2580',tolerance,nationalFilter});
   await check(real,catalog,bundle,{...opts,region:'00',nationalFilter:'green'});
   assert.deepEqual(realErrors,[]);
   console.log('Real regional bundles: 18 period/region combinations, tolerance/filter and national hiding PASS');
   await real.close();
  }
 }finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1});
