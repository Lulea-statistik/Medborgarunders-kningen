/* Independent numerical and browser checks for the production M2 classifier.
   No SCB calls; runs against the currently built direct-only data. */
const fs=require('node:fs'),assert=require('node:assert/strict'),vm=require('node:vm');
require('../national-pattern.js');
const NP=globalThis.NationalPattern,eps=1e-9,finite=Number.isFinite;
const groups={gender:['010','020'],income:['170','180','190'],age:['030','040','050','060'],locality:['100','110','120']};
const tolerances=[2,5,10],classes=['green','yellow','red','unclear','missing'];
const read=p=>JSON.parse(fs.readFileSync('site-data/'+p,'utf8'));
const county=/^(01|03|04|05|06|07|08|09|10|12|13|14|17|18|19|20|21|22|23|24|25)$/;
const geo=r=>county.test(r)?'county':r.length===4&&county.test(r.slice(0,2))&&!r.endsWith('00')?'municipality':null;
const code=fs.readFileSync('time.html','utf8');
const core=vm.runInThisContext('(function(){const finite=Number.isFinite;'+code.slice(code.indexOf('function interval(a,b)'),code.indexOf('const names={above:'))+';return {compare,timePattern}})()');
function get(cube,r,b){
 const row=cube?.regions?.[r],i=cube?.backgrounds?.indexOf(b)??-1;
 return row?.provenance?.[i]==='SCB'?[row.result?.[i]??null,row.uncertainty?.[i]??null]:[null,null];
}
function diff(a,b){
 return [...a,...b].every(finite)&&a[1]>=0&&b[1]>=0?[b[0]-a[0],a[1]+b[1]]:null;
}
function cross(cube,r,codes){
 const vals=codes.map(b=>get(cube,r,b)),other=[];
 for(let i=0;i<vals.length;i++)for(let j=i+1;j<vals.length;j++)if(i!==0||j!==vals.length-1)other.push(diff(vals[i],vals[j]));
 return [diff(vals[0],vals.at(-1)),...other];
}
function expected(l,n,t){
 if(l.includes(null)||n.includes(null))return 'missing';
 const d=l[0][0],e=n[0][0];
 if(Math.abs(e)<=n[0][1]+eps||Math.abs(d)<=eps)return 'unclear';
 if(Math.sign(d)!==Math.sign(e))return 'red';
 if(n.slice(1).some(([b,u],i)=>Math.abs(b)>u+eps&&(Math.abs(l[i+1][0])<=eps||Math.sign(l[i+1][0])!==Math.sign(b))))return 'yellow';
 return Math.abs(d-e)>t+eps?'yellow':'green';
}
function timeExpected(series,national,participation,period,mode,excluded){
 const eligible=period==='question'?series.filter(x=>finite(x.v)):series.filter(x=>participation.includes(x.year));
 const last=eligible.at(-1),first=mode==='long'?eligible[0]:mode==='previous'?eligible.at(-2):series.find(x=>last&&+x.year===+last.year-1);
 const from=first?.year||'',to=last?.year||'';
 const calc=(a,b)=>excluded||!a||!b||a.year===b.year?null:diff([a.v,a.u],[b.v,b.u]);
 return {from,to,l:[calc(first,last)],n:[calc(national.find(x=>x.year===from),national.find(x=>x.year===to))]};
}
function unit(){
 const cases=[
  [[[4,9]],[[4,1]],2,'green','match'],
  [[[4,1]],[[7,1]],2,'yellow','size'],
  [[[4,1]],[[6,1]],2,'green','match'],
  [[[-4,9]],[[4,1]],2,'red','opposite'],
  [[[0,1]],[[4,1]],2,'unclear','local-zero'],
  [[[4,1]],[[4,4]],2,'unclear','national-unclear'],
  [[null],[[4,1]],2,'missing','missing'],
  [[[4,-1]],[[4,1]],2,'missing','missing'],
  [[[4,1]],[[4,1],[2,1]],2,'missing','missing'],
  [[],[],2,'missing','missing'],
  [[[10,2],[-2,1],[12,1]],[[10,2],[4,1],[6,1]],5,'yellow','other-direction'],
  [[[10,2],[-2,1],[12,1]],[[10,2],[1,1],[9,1]],5,'green','match']
 ];
 for(const [l,n,t,k,reason] of cases){
  assert.equal(NP.classify(l,n,t),k);assert.equal(NP.evaluate(l,n,t).reason,reason);
  for(const temporal of [false,true]){
   const label=NP.tooltip(l,n,t,{temporal});
   assert(label.length<=180&&label.endsWith('.')&&(label.match(/\./g)||[]).length<=2,label);
   assert(!/kontrast|punktskattning|marginal|tolerans|\bKI\b|\bpe\b|±/i.test(label),label);
  }
 }
 assert.equal(NP.tooltip([[4,9]],[[4,1]],5),'Skillnaden går åt samma håll och är ungefär lika stor som i riket. Resultatet här är osäkert.');
 assert.equal(NP.tooltip([[9,1]],[[4,1]],2),'Skillnaden går åt samma håll som i riket, men är större här.');
 assert.equal(NP.tooltip([[4,1]],[[9,1]],2,{temporal:true}),'Förändringen går åt samma håll som i riket, men är mindre här.');
 for(const codes of Object.values(groups)){
  const cube={backgrounds:codes,regions:{r:{result:codes.map((_,i)=>10+i*5),uncertainty:codes.map(()=>1),provenance:codes.map(()=> 'SCB')}}};
  assert.deepEqual(NP.contrasts(cube,'r',codes),cross(cube,'r',codes));
  cube.regions.r.provenance[0]='derived';assert.equal(NP.classify(NP.contrasts(cube,'r',codes),cross(cube,'r',codes),5),'missing');
  assert.equal(NP.classify(NP.contrasts(null,'r',codes),cross(cube,'r',codes),5),'missing');
 }
 for(const k of classes)for(const f of ['',...classes.slice(0,3),'grey'])assert.equal(NP.matches(k,f),!f||k===f||f==='grey'&&(k==='missing'||k==='unclear'));
 console.log('Shared M2: boundary, uncertainty, source, multi-group and filter unit tests PASS');
}
function numeric(){
 const cat=read('catalog.json');assert.equal(cat.result_policy,'direct_scb_only_v1');assert(cat.region_bundles&&cat.uncertainty_available);assert('00' in cat.regions);
 for(const b of Object.values(groups).flat().concat('000'))assert(b in cat.backgrounds,'Missing background metadata: '+b);
 const years=cat.years.map(String).sort(),qs=Object.entries(cat.questions),load=(r,y)=>read('regions/'+r+'/'+y+'.json'),national=years.map(y=>load('00',y));
 const cubes=(bundles,q)=>years.map((y,i)=>bundles[i][q.files[y]]);
 const series=(cs,r)=>cs.map((c,i)=>{const [v,u]=get(c,r,'000');return {year:years[i],v,u}});
 const refs=new Map(qs.map(([k,q])=>{const cs=cubes(national,q);return [k,{cs,series:series(cs,'00')}]}));
 const counts=new Map();let tested=0;
 function record(page,r,y,l,n){
  const checks=tolerances.map(t=>{const k=NP.classify(l,n,t);assert.equal(k,expected(l,n,t));return k});
  assert(checks[0]!=='green'||checks[1]==='green');assert(checks[1]!=='green'||checks[2]==='green');
  for(const scope of [geo(r),...(r==='2580'?['Lulea']:[])]){
   const key=[page,scope,y].join('|');
   if(!counts.has(key))counts.set(key,{page,region_type:scope,year:y,total:0,local_complete:0,national_complete:0,both_complete:0,local_main_clear:0,national_main_clear:0,change_2_5:0,change_5_10:0,...Object.fromEntries(tolerances.flatMap(t=>classes.map(k=>[t+'pe_'+k,0])))});
   const c=counts.get(key),lc=l.every(Boolean),nc=n.every(Boolean);
   c.total++;c.local_complete+=lc;c.national_complete+=nc;c.both_complete+=lc&&nc;c.local_main_clear+=!!(l[0]&&Math.abs(l[0][0])>l[0][1]+eps);c.national_main_clear+=!!(n[0]&&Math.abs(n[0][0])>n[0][1]+eps);
   checks.forEach((k,i)=>c[tolerances[i]+'pe_'+k]++);c.change_2_5+=checks[0]!==checks[1];c.change_5_10+=checks[1]!==checks[2];
  }
  tested+=3;
 }
 for(const r of Object.keys(cat.regions).filter(geo)){
  const bundles=years.map(y=>load(r,y)),local=new Map(qs.map(([k,q])=>{const cs=cubes(bundles,q);return [k,{cs,series:series(cs,r)}]}));
  const participation=years.filter((y,i)=>[...local.values()].some(x=>finite(x.series[i].v)));
  for(const [k,q] of qs){
   const L=local.get(k),N=refs.get(k),excluded=/korruption/i.test(q.scb_label??q.label);
   for(let i=0;i<years.length;i++){
    const y=years[i],lc=L.cs[i],nc=N.cs[i];
    for(const [name,codes] of Object.entries(groups)){
     const l=NP.contrasts(lc,r,codes),n=NP.contrasts(nc,'00',codes);
     assert.deepEqual(l,cross(lc,r,codes));assert.deepEqual(n,cross(nc,'00',codes));record(name,r,y,l,n);
    }
    const ls=L.series.slice(0,i+1),ns=N.series.slice(0,i+1),p=participation.filter(a=>a<=y);
    for(const period of ['question','municipality']){
     const comp=core.compare(ls,p,period,excluded);
     for(const mode of ['long','previous','calendar']){
      const actual=core.timePattern({...comp,excluded},mode,ns),exp=timeExpected(ls,ns,p,period,mode,excluded);
      assert.deepEqual(actual,exp,JSON.stringify({r,k,y,period,mode}));record('time_'+period+'_'+mode,r,y,actual.l,actual.n);
     }
    }
   }
  }
 }
 const rows=[...counts.values()].sort((a,b)=>(a.page+'|'+a.region_type+'|'+a.year).localeCompare(b.page+'|'+b.region_type+'|'+b.year));
 for(const row of rows)for(const t of tolerances){assert.equal(classes.reduce((s,k)=>s+row[t+'pe_'+k],0),row.total);assert.equal(row[t+'pe_missing'],row.total-row.both_complete)}
 assert(rows.length>0&&tested>0);
 fs.mkdirSync('audit',{recursive:true});fs.writeFileSync('audit/national-pattern-final.json',JSON.stringify({method:'M2',denominator:'All catalogue questions, eligible regions and selected end years; missing and excluded retained',tested,rows},null,2));
 for(const row of rows.filter(x=>x.year===years.at(-1)))console.log(JSON.stringify(row));
 console.log('National numeric classification checks PASS: '+tested);
}
async function browser(){
 const {chromium}=require('playwright'),cat=read('catalog.json'),cache=new Map(),latest=String(cat.years.at(-1)),first=String(cat.years[0]);
 const cube=(q,y)=>{const file=q.files[y];if(!file)return null;if(!cache.has(file))cache.set(file,read(file));return cache.get(file)};
 const b=await chromium.launch({headless:true});
 try{
  for(const [name,codes] of Object.entries(groups)){
   const page=await b.newPage({viewport:{width:1440,height:1000}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
   const state={region:'2580',year:latest,tolerance:'5',nationalFilter:''};
   await page.goto('http://127.0.0.1:8000/'+name+'.html?'+new URLSearchParams(state),{waitUntil:'domcontentloaded'});
   await page.waitForFunction(()=>document.querySelector('#status')?.textContent.includes('frågor med jämförbara värden'),{},{timeout:180000});
   const verify=async()=>{
    const active=state.region!=='00';
    for(const id of ['nationalHead','nationalNote','nationalToleranceLabel','nationalFilterLabel'])assert.equal(await page.locator('#'+id).isVisible(),active);
    const exp={};
    for(const [k,q] of Object.entries(cat.questions)){
     const c=cube(q,state.year),l=cross(c,state.region,codes),n=cross(c,'00',codes),cls=expected(l,n,+state.tolerance);
     if(!active||!state.nationalFilter||cls===state.nationalFilter||state.nationalFilter==='grey'&&['missing','unclear'].includes(cls))exp[k]=active?{l,n,cls}:null;
    }
    const actual=await page.locator('#rows tr').evaluateAll(rows=>Object.fromEntries(rows.map(row=>{
     const td=row.querySelector('td[data-pattern]');
     if(!td)return [row.dataset.question,null];
     const icon=td.querySelector('span');if(!icon?.getAttribute('aria-label')||icon.title!==icon.getAttribute('aria-label')||icon.tabIndex!==0||!td.dataset.patternReason||icon.title.length>180||(icon.title.match(/\./g)||[]).length>2)throw Error('Missing or too long accessible explanation');
     return [row.dataset.question,{l:JSON.parse(td.dataset.localContrasts),n:JSON.parse(td.dataset.nationalContrasts),cls:td.dataset.pattern}];
    })));
    assert.deepEqual(actual,exp,name+' '+JSON.stringify(state));
    const headCount=await page.locator('#detail thead tr').first().locator('th').count();
    for(const count of await page.locator('#rows tr').evaluateAll(rows=>rows.map(r=>r.cells.length)))assert.equal(count,headCount,'Hidden column alignment');
   };
   const select=async(id,value)=>{if(state[id]===value)return;state[id]=value;await page.locator('#'+id).selectOption(value);await page.waitForFunction(([k,v])=>new URLSearchParams(location.search).get(k)===v,[id,value],{timeout:180000});await verify()};
   await verify();
   await select('tolerance','2');await select('tolerance','10');
   for(const f of ['green','yellow','red','grey',''])await select('nationalFilter',f);
   await select('region','2582');await select('region','25');await select('year',first);
   await select('nationalFilter','red');await select('region','00');await select('region','2580');await select('nationalFilter','');
   assert.deepEqual(errors,[]);await page.close();console.log(name+' browser numeric/filter/region checks PASS');
  }
 }finally{await b.close()}
}
unit();
if(process.argv.includes('--numeric'))numeric();
if(process.argv.includes('--browser'))browser().catch(e=>{console.error(e);process.exitCode=1});
