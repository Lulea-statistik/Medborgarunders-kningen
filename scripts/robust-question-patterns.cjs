
const GROUPS=['000','010','020'], MODES=['matched','annual'];
const MIN_N=20, EPS=1e-8;
const municipal=r=>/^(01|03|04|05|06|07|08|09|10|12|13|14|17|18|19|20|21|22|23|24|25)[0-9]{2}$/.test(r)&&!r.endsWith('00');
function quantile(values,p){
 const v=[...values].filter(Number.isFinite).sort((a,b)=>a-b);
 if(!v.length)return null;
 const i=(v.length-1)*p,j=Math.floor(i);return v[j]+(v[Math.min(j+1,v.length-1)]-v[j])*(i-j);
}
function metrics(map,ids){
 const v=(ids?ids.map(r=>map.get(r)):[...map.values()]).sort((a,b)=>a-b);
 if(v.length<MIN_N||!v.every(Number.isFinite))return null;
 const q=p=>{const i=(v.length-1)*p,j=Math.floor(i);return v[j]+(v[Math.min(j+1,v.length-1)]-v[j])*(i-j)};
 const low=q(.2)-q(.05),mid=q(.575)-q(.425),high=q(.95)-q(.8);
 return {n:v.length,median:q(.5),spread:q(.9)-q(.1),concentration:mid>EPS?(low+high)/2/mid:null,asymmetry:high>EPS?low/high:null};
}
function fromCube(cube,b){
 const i=cube.backgrounds.indexOf(b);
 if(i<0)return new Map();
 return new Map(Object.entries(cube.regions).filter(([r,o])=>municipal(r)&&Number.isFinite(o.result?.[i])&&o.result[i]>=0&&o.result[i]<=100).map(([r,o])=>[r,o.result[i]]));
}
function questionSeries(cubes,years){
 const panels={};
 for(const b of GROUPS){
  const maps=years.map(y=>fromCube(cubes[y],b));
  const common=[...maps[0].keys()].filter(r=>maps.every(m=>m.has(r)));
  for(const mode of MODES){
   panels[b+'|'+mode]=maps.map(m=>metrics(m,mode==='matched'?common:null));
  }
 }
 return panels;
}
function thresholds(rows){
 const out={};
 for(const k of ['spread','median','concentration']){
  const v=rows.map(z=>z[k]).filter(Number.isFinite);
  out[k]={n:v.length,p20:quantile(v,.2),p25:quantile(v,.25),p75:quantile(v,.75),p80:quantile(v,.8)};
 }
 return out;
}
const finite=Number.isFinite;
const ge=(a,b)=>finite(a)&&finite(b)&&a>=b-EPS;
const le=(a,b)=>finite(a)&&finite(b)&&a<=b+EPS;
const patterns=[
 {id:'wide_spread',label:'Återkommande stor geografisk spridning',metrics:['spread'],test:(z,t,s)=>ge(z.spread,t.spread[s?'p80':'p75'])&&z.spread>EPS},
 {id:'small_spread',label:'Återkommande liten geografisk spridning',metrics:['spread'],test:(z,t,s)=>le(z.spread,t.spread[s?'p20':'p25'])},
 {id:'concentration',label:'Återkommande hög koncentration kring mitten',metrics:['concentration'],test:(z,t,s)=>ge(z.concentration,t.concentration[s?'p80':'p75'])&&ge(z.concentration,s?2:1.5)},
 {id:'lower_tail',label:'Större variation bland låga resultat',metrics:['asymmetry'],test:(z,t,s)=>finite(z.asymmetry)&&(s?ge(z.asymmetry,1.25):z.asymmetry>1+EPS)},
 {id:'upper_tail',label:'Större variation bland höga resultat',metrics:['asymmetry'],test:(z,t,s)=>finite(z.asymmetry)&&(s?le(z.asymmetry,.8):z.asymmetry<1-EPS)},
 {id:'low_uniform',label:'Låg relativ median och liten spridning',metrics:['median','spread'],test:(z,t,s)=>le(z.median,t.median[s?'p20':'p25'])&&le(z.spread,t.spread[s?'p20':'p25'])}
];
function analyze(questions,years){
 if(years.length<3)throw Error('Minst tre år krävs');
 const keys=GROUPS.flatMap(b=>MODES.map(m=>b+'|'+m));
 const eligible=questions.filter(q=>keys.every(k=>q.panels?.[k]?.length===years.length&&q.panels[k].every(Boolean)));
 const refs=Object.fromEntries(keys.map(k=>[k,years.map((y,i)=>thresholds(eligible.map(q=>q.panels[k][i])))]));
 const required=Math.ceil(.8*years.length);
 const all=[];
 for(const q of eligible)for(const p of patterns){
  const panels=keys.map(k=>{
   const series=q.panels[k],valid=series.filter(z=>p.metrics.every(m=>finite(z[m]))).length;
   const hit=series.map((z,i)=>p.test(z,refs[k][i],false)),strict=series.map((z,i)=>p.test(z,refs[k][i],true));
   return {key:k,valid,hit:hit.filter(Boolean).length,strict:strict.filter(Boolean).length,hit_years:years.filter((y,i)=>hit[i]),strict_years:years.filter((y,i)=>strict[i]),min_n:Math.min(...series.map(z=>z.n)),max_n:Math.max(...series.map(z=>z.n))};
  });
  const min=Math.min(...panels.map(z=>z.hit)),strictMin=Math.min(...panels.map(z=>z.strict)),total=panels.reduce((a,z)=>a+z.hit,0),strictTotal=panels.reduce((a,z)=>a+z.strict,0);
  const complete=panels.every(z=>z.valid===years.length);
  all.push({id:q.id,label:q.label,theme:q.theme,pattern:p.id,pattern_label:p.label,complete,robust:complete&&min>=required,strict_robust:complete&&strictMin>=required,min,total,strictMin,strictTotal,panels});
 }
 const order=(a,b)=>b.strictMin-a.strictMin||b.min-a.min||b.strictTotal-a.strictTotal||b.total-a.total||a.id.localeCompare(b.id)||a.pattern.localeCompare(b.pattern);
 const robust=all.filter(x=>x.robust).sort(order);
 const coverage=Object.fromEntries(keys.map(k=>[k,questions.filter(q=>q.panels?.[k]?.length===years.length&&q.panels[k].every(Boolean)).length]));
 return {required,years,keys,questions:questions.length,eligible:eligible.length,eligible_ids:eligible.map(q=>q.id),coverage,thresholds:refs,patterns:patterns.map(p=>({id:p.id,label:p.label,complete:all.filter(x=>x.pattern===p.id&&x.complete).length,robust:robust.filter(x=>x.pattern===p.id).length,strict:robust.filter(x=>x.pattern===p.id&&x.strict_robust).length})),top10:robust.slice(0,10),all,series:eligible};
}

function selfTest(){
 const ids=Array.from({length:25},(_,i)=>String(i).padStart(2,'0'));
 const a=new Map(ids.map((id,i)=>[id,i+20])),b=new Map(ids.slice(5).map((id,i)=>[id,i+30]));
 if(metrics(a).n!==25||metrics(a,[...b.keys()]).n!==20||metrics(a,ids.slice(0,19))!==null)throw Error('Kommununderlag');
 const constant=new Map(ids.map(id=>[id,50])),z=metrics(constant);
 if(z.spread!==0||z.concentration!==null||z.asymmetry!==null)throw Error('Plan nämnare');
 const years=['2021','2022','2023','2024','2025'],keys=GROUPS.flatMap(g=>MODES.map(m=>g+'|'+m));
 const make=(id,spread,median,concentration,asymmetry)=>({id,label:id,theme:'syntetiskt',panels:Object.fromEntries(keys.map(k=>[k,years.map(()=>({n:25,spread,median,concentration,asymmetry}))]))});
 const qs=[make('a',10,20,1,2),make('b',20,40,1.5,1.1),make('c',30,60,2,.9),make('d',40,80,3,.5),make('e',50,90,4,null)];
 const r=analyze(qs,years);
 if(r.eligible!==5||r.required!==4||!r.all.find(x=>x.id==='a'&&x.pattern==='lower_tail').strict_robust||r.all.find(x=>x.id==='e'&&x.pattern==='lower_tail').complete||!r.all.find(x=>x.id==='a'&&x.pattern==='low_uniform').robust)throw Error('Mönster');
 const q=make('f',80,70,3,2);q.panels[keys[0]][0]=null;
 if(analyze([...qs,q],years).eligible!==5)throw Error('Gemensam frågepopulation');
 const r2=analyze([...qs].reverse(),years);
 if(JSON.stringify(r.top10.map(z=>[z.id,z.pattern]))!==JSON.stringify(r2.top10.map(z=>[z.id,z.pattern])))throw Error('Determinism');
 return 'Syntetiska kontroller godkända';
}

const fs=require('node:fs'),path=require('node:path');
function read(p){return JSON.parse(fs.readFileSync(p,'utf8'))}
function md(s){return String(s).replace(/\|/g,'\\|').replace(/[\r\n]+/g,' ')}
function fmt(v){return v.toLocaleString('sv-SE',{maximumFractionDigits:2})}
function main(){
 console.log(selfTest());
 const root='site-data',catalog=read(path.join(root,'catalog.json')),years=[...catalog.years].sort();
 if(catalog.result_policy!=='direct_scb_only_v1')throw Error('Fel resultatpolicy');
 const questions=[];
 let missingFiles=0;
 for(const [id,q] of Object.entries(catalog.questions)){
  if(!years.some(y=>q.files[y]))continue;
  const item={id,label:q.label,theme:catalog.tables[q.table]||q.table,panels:null};
  if(years.every(y=>q.files[y])){
   const cubes=Object.fromEntries(years.map(y=>[y,read(path.join(root,q.files[y]))]));
   item.panels=questionSeries(cubes,years);
  }else missingFiles++;
  questions.push(item);
 }
 const r=analyze(questions,years);if(!r.eligible)throw Error('Inga frågor jämförbara i alla sex paneler');
 r.missing_question_years=missingFiles;r.source='Publicerade SCB-resultat, direktmått enligt katalogens resultatpolicy';
 const lines=['# Återkommande fördelningsmönster i medborgarundersökningen', '',years[0]+'–'+years.at(-1)+' · '+r.eligible+' av '+r.questions+' frågor jämförbara i alla sex paneler · minst '+MIN_N+' kommuner per år.', '',
 'Samtliga, män och kvinnor × matchat respektive årligt kommununderlag. Samma frågepopulation används som referens inom varje panel och år. Matchningen gäller per fråga och bakgrund, inte samma kommuner för samtliga frågor. Grupper och kommununderlag överlappar; 30 observationer är inte oberoende replikationer.', '',
 'Robust = kriteriet uppfylls minst '+r.required+' av '+years.length+' år i var och en av de sex panelerna, med definierade mått samtliga år. Strikt känslighetskontroll använder P20/P80 i stället för P25/P75, koncentration minst 2 i stället för 1,5, och asymmetri ≥1,25 eller ≤0,8 i stället för >1 eller <1. Kvoter med plan nämnare saknas. Inga signifikans- eller kausalitetsanspråk.', '',
 '## Datatäckning','', '| Panel | Jämförbara frågor före gemensam avgränsning |','|---|---:|',
 ...r.keys.map(k=>'| '+md((catalog.backgrounds[k.split('|')[0]]||k.split('|')[0])+' / '+(k.endsWith('matched')?'matchat':'årligt'))+' | '+r.coverage[k]+' |'),'',
 '## Mönster per kategori','', '| Mönster | Komplett mått | Robust | Även strikt robust |','|---|---:|---:|---:|',
 ...r.patterns.map(p=>'| '+md(p.label)+' | '+p.complete+' | '+p.robust+' | '+p.strict+' |'),'',
 '## Tio tydligaste återkommande mönster','',
 'Rangordning: först strikt återkomst i den svagaste panelen, därefter ordinarie återkomst i den svagaste panelen, strikt totalt och ordinarie totalt. Vid lika värden används stabil ID-sortering, inte påstådd statistisk skillnad. En fråga kan förekomma i flera mönster. Färre än tio visas om kriterierna inte uppfylls.', '',
 '| Fråga · ämne | Mönster | Min år/panel | Totalt | Strikt min år/panel | Strikt totalt | Min kommuner |','|---|---|---:|---:|---:|---:|---:|',
 ...r.top10.map(x=>'| '+md(x.label+' · '+x.theme.replace(/ efter region och bakgrund.*$/i,''))+' | '+md(x.pattern_label)+' | '+x.min+'/'+years.length+' | '+x.total+'/'+(years.length*6)+' | '+x.strictMin+'/'+years.length+' | '+x.strictTotal+'/'+(years.length*6)+' | '+Math.min(...x.panels.map(p=>p.min_n))+' |'),'',
 'Fullständiga årsresultat, tröskelvärden, kommunantal och mönster per panel finns i audit/robust-question-patterns.json. Relativa kvartiler är inte absoluta kvalitetsgränser. Bortfall, urvalsosäkerhet, resultatens tak/golv och skillnader i frågeformulering kan påverka mönstren.'];
 if(!r.top10.length)lines.push('Inga mönster uppfyller robusthetskriteriet.');
 fs.mkdirSync('audit',{recursive:true});
 fs.writeFileSync('audit/robust-question-patterns.json',JSON.stringify(r,null,2));
 const report=lines.join('\n')+'\n';
 fs.writeFileSync('audit/robust-question-patterns.md',report);
 if(process.env.GITHUB_STEP_SUMMARY)fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,report);
 console.log(report);
}
if(require.main===module)main();
module.exports={analyze,metrics,questionSeries,selfTest};
