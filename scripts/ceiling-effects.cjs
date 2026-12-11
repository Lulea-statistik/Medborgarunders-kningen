
const GROUPS=['000','010','020'], MODES=['matched','annual'], EPS=1e-8;
const CLIPS=[0.1,0.5,1];
const KEYS=GROUPS.flatMap(g=>MODES.map(m=>g+'|'+m));
const municipal=r=>/^(01|03|04|05|06|07|08|09|10|12|13|14|17|18|19|20|21|22|23|24|25)[0-9]{2}$/.test(r)&&!r.endsWith('00');
function q(values,p){
 const v=[...values].filter(Number.isFinite).sort((a,b)=>a-b);
 if(!v.length)return null;
 const i=(v.length-1)*p,j=Math.floor(i);return v[j]+(v[Math.min(j+1,v.length-1)]-v[j])*(i-j);
}
function logit(v,clip){const p=Math.max(clip,Math.min(100-clip,v))/100;return Math.log(p/(1-p))}
function metrics(values,clip=null){
 if(values.length<20||!values.every(v=>Number.isFinite(v)&&v>=0&&v<=100))return null;
 const v=values.map(x=>clip===null?x:logit(x,clip)).sort((a,b)=>a-b);
 const quant=p=>{const i=(v.length-1)*p,j=Math.floor(i);return v[j]+(v[Math.min(j+1,v.length-1)]-v[j])*(i-j)};
 const low=quant(.2)-quant(.05),mid=quant(.575)-quant(.425),high=quant(.95)-quant(.8);
 return {n:v.length,median:quant(.5),spread:quant(.9)-quant(.1),concentration:mid>EPS?(low+high)/2/mid:null,asymmetry:high>EPS?low/high:null,tailContrast:low+high>EPS?(low-high)/(low+high):null,low,mid,high,at0:values.filter(x=>x===0).length,at100:values.filter(x=>x===100).length,clipped:clip===null?0:values.filter(x=>x<clip||x>100-clip).length};
}
function fromCube(cube,b){
 const i=cube.backgrounds.indexOf(b);
 return new Map(i<0?[]:Object.entries(cube.regions).filter(([r,o])=>municipal(r)&&Number.isFinite(o.result?.[i])&&o.result[i]>=0&&o.result[i]<=100).map(([r,o])=>[r,o.result[i]]));
}
function questionSeries(cubes,years){
 const panels={};
 for(const b of GROUPS){
  const maps=years.map(y=>fromCube(cubes[y],b));
  const common=[...maps[0].keys()].filter(r=>maps.every(m=>m.has(r)));
  for(const mode of MODES)panels[b+'|'+mode]=maps.map(m=>{
   const values=mode==='matched'?common.map(r=>m.get(r)):[...m.values()];
   const raw=metrics(values);if(!raw)return null;
   return {raw,transformed:Object.fromEntries(CLIPS.map(c=>[c,metrics(values,c)]))};
  });
 }
 return panels;
}
function pearson(x,y){
 if(x.length<3||x.length!==y.length)return null;
 const mx=x.reduce((s,v)=>s+v,0)/x.length,my=y.reduce((s,v)=>s+v,0)/y.length;
 let xx=0,yy=0,xy=0;
 for(let i=0;i<x.length;i++){const a=x[i]-mx,b=y[i]-my;xx+=a*a;yy+=b*b;xy+=a*b}
 return xx>EPS&&yy>EPS?Math.max(-1,Math.min(1,xy/Math.sqrt(xx*yy))):null;
}
function ranks(x){
 const order=x.map((v,i)=>({v,i})).sort((a,b)=>a.v-b.v),out=[];
 for(let i=0;i<order.length;){let j=i+1;while(j<order.length&&order[j].v===order[i].v)j++;for(let k=i;k<j;k++)out[order[k].i]=(i+1+j)/2;i=j}
 return out;
}
function correlation(rows,metric,clip=null){
 // Pairwise complete on both scales, using the same raw median as predictor.
 const paired=rows.filter(z=>Number.isFinite(z.raw.median)&&Number.isFinite(z.raw[metric])&&(clip===null||Number.isFinite(z.transformed[clip][metric])));
 const x=paired.map(z=>z.raw.median),raw=paired.map(z=>z.raw[metric]),other=paired.map(z=>clip===null?z.raw[metric]:z.transformed[clip][metric]);
 return {n:paired.length,rawPearson:pearson(x,raw),rawSpearman:pearson(ranks(x),ranks(raw)),pearson:pearson(x,other),spearman:pearson(ranks(x),ranks(other))};
}
function rangeStats(v){const a=v.filter(Number.isFinite);return {n:a.length,min:a.length?Math.min(...a):null,median:q(a,.5),max:a.length?Math.max(...a):null}}
function robust(series,years,clip=null,strict=false,side='lower'){
 const threshold=side==='lower'?(strict?1.25:1):(strict?.8:1);
 const need=Math.ceil(.8*years.length);
 const valid=v=>Number.isFinite(v);
 const hit=v=>valid(v)&&(side==='lower'?(strict?v>=threshold-EPS:v>threshold+EPS):(strict?v<=threshold+EPS:v<threshold-EPS));
 const out=KEYS.map(k=>{const values=series[k].map(z=>(clip===null?z.raw:z.transformed[clip]).asymmetry);return {key:k,valid:values.filter(valid).length,hits:values.filter(hit).length}});
 return {complete:out.every(z=>z.valid===years.length),robust:out.every(z=>z.valid===years.length&&z.hits>=need),panels:out};
}
function analyze(questions,years){
 const eligible=questions.filter(z=>KEYS.every(k=>z.panels?.[k]?.length===years.length&&z.panels[k].every(Boolean)));
 if(!eligible.length)throw Error('Inga jämförbara frågor');
 const byPanel=[];
 const metricNames=['asymmetry','spread','concentration','tailContrast'];
 for(const key of KEYS)for(let i=0;i<years.length;i++){
  const rows=eligible.map(z=>z.panels[key][i]);
  const correlations=Object.fromEntries(metricNames.map(m=>[m,Object.fromEntries(CLIPS.map(c=>[c,correlation(rows,m,c)]))]));
  const bins=[[0,40],[40,60],[60,80],[80,90],[90,100.000001]].map(([lo,hi])=>{
   const r=rows.filter(z=>z.raw.median>=lo&&z.raw.median<hi);
   const ratio=(c)=>{const v=r.map(z=>c===null?z.raw.asymmetry:z.transformed[c].asymmetry).filter(Number.isFinite);return {n:v.length,lower:v.filter(a=>a>1+EPS).length,median:q(v,.5)}};
   return {lo,hi,n:r.length,raw:ratio(null),logit:ratio(.5)};
  });
  byPanel.push({key,year:years[i],correlations,bins,at0:rows.reduce((s,z)=>s+z.raw.at0,0),at100:rows.reduce((s,z)=>s+z.raw.at100,0),n_values:rows.reduce((s,z)=>s+z.raw.n,0),clipped:Object.fromEntries(CLIPS.map(c=>[c,rows.reduce((s,z)=>s+z.transformed[c].clipped,0)]))});
 }
 const correlationSummary=Object.fromEntries(metricNames.map(m=>[m,Object.fromEntries(CLIPS.map(c=>[c,Object.fromEntries(['rawPearson','rawSpearman','pearson','spearman'].map(k=>[k,rangeStats(byPanel.map(p=>p.correlations[m][c][k]))]))]))]));
 const robustDetails=[];
 for(const z of eligible)for(const side of ['lower','upper'])for(const strict of [false,true]){
  const raw=robust(z.panels,years,null,strict,side),transformed=Object.fromEntries(CLIPS.map(c=>[c,robust(z.panels,years,c,strict,side)]));
  robustDetails.push({id:z.id,label:z.label,theme:z.theme,side,strict,raw,transformed});
 }
 const robustness=[];
 for(const side of ['lower','upper'])for(const strict of [false,true])for(const clip of CLIPS){
  const r=robustDetails.filter(z=>z.side===side&&z.strict===strict);
  const comparable=r.filter(z=>z.raw.complete&&z.transformed[clip].complete);
  const both=comparable.filter(z=>z.raw.robust&&z.transformed[clip].robust),lost=comparable.filter(z=>z.raw.robust&&!z.transformed[clip].robust),gained=comparable.filter(z=>!z.raw.robust&&z.transformed[clip].robust);
  const describe=z=>({id:z.id,label:z.label,theme:z.theme});
  robustness.push({side,strict,clip,comparable:comparable.length,raw_all:r.filter(z=>z.raw.robust).length,raw:both.length+lost.length,logit:both.length+gained.length,both:both.map(describe),lost:lost.map(describe),gained:gained.map(describe),notComparable:r.length-comparable.length});
 }
 return {years,eligible:eligible.length,questions:questions.length,byPanel,correlationSummary,robustness,robustDetails};
}

function selfTest(){
 const close=(a,b)=>Math.abs(a-b)<1e-8;
 if(!close(pearson([1,2,3],[2,4,6]),1)||!close(pearson([1,2,3],[6,4,2]),-1)||pearson([1,1,1],[1,2,3])!==null)throw Error('Pearson');
 if(JSON.stringify(ranks([4,1,1,9]))!=='[3,1.5,1.5,4]')throw Error('Bundna rangtal');
 const v=Array.from({length:101},(_,i)=>100/(1+Math.exp(-(2+(i-50)/25))));
 const a=metrics(v),b=metrics(v,.1);
 if(!(a.asymmetry>1.5)||!close(b.asymmetry,1)||!close(b.concentration,1))throw Error('Syntetisk takeffekt');
 const c=metrics(Array(20).fill(100),.5);if(c.asymmetry!==null||c.clipped!==20||c.at100!==20||c.spread!==0)throw Error('Randvärden');
 const s=metrics(Array.from({length:25},(_,i)=>i),null);
 if(!close(s.spread,19.2)||!close(s.median,12)||!close(s.asymmetry,1))throw Error('Percentiler');
 return {synthetic_raw_asymmetry:a.asymmetry,synthetic_logit_asymmetry:b.asymmetry};
}

const fs=require('node:fs'),path=require('node:path');
const read=p=>JSON.parse(fs.readFileSync(p,'utf8'));
const fmt=v=>Number.isFinite(v)?v.toLocaleString('sv-SE',{maximumFractionDigits:2}):'–';
const md=s=>String(s).replace(/\|/g,'\\|').replace(/[\r\n]+/g,' ');
function main(){
 const synthetic=selfTest();console.log('Syntetiska kontroller godkända',synthetic);
 const root='site-data',cat=read(path.join(root,'catalog.json')),years=[...cat.years].sort(),baseline=read('audit/robust-question-patterns.json');
 if(cat.result_policy!=='direct_scb_only_v1')throw Error('Fel resultatpolicy');
 const questions=[];
 for(const [id,z] of Object.entries(cat.questions)){
  if(!years.some(y=>z.files[y]))continue;
  const item={id,label:z.label,theme:cat.tables[z.table]||z.table,panels:null};
  if(years.every(y=>z.files[y]))item.panels=questionSeries(Object.fromEntries(years.map(y=>[y,read(path.join(root,z.files[y]))])),years);
  questions.push(item);
 }
 const eligible=questions.filter(z=>KEYS.every(k=>z.panels?.[k]?.length===years.length&&z.panels[k].every(Boolean)));
 if(JSON.stringify(eligible.map(z=>z.id).sort())!==JSON.stringify([...baseline.eligible_ids].sort()))throw Error('Avvikande frågepopulation mot PR 76');
 const prev=new Map(baseline.series.map(z=>[z.id,z]));
 for(const z of eligible)for(const k of KEYS)for(let i=0;i<years.length;i++){
  const a=z.panels[k][i].raw,b=prev.get(z.id).panels[k][i];
  for(const m of ['n','median','spread','concentration','asymmetry'])if(a[m]!==b[m]&&(!Number.isFinite(a[m])||!Number.isFinite(b[m])||Math.abs(a[m]-b[m])>EPS))throw Error('Baslinje avviker: '+z.id+' '+k+' '+years[i]+' '+m);
 }
 const r=analyze(questions,years);
 for(const p of r.robustness){const pattern=p.side==='lower'?'lower_tail':'upper_tail',expected=baseline.patterns.find(x=>x.id===pattern)[p.strict?'strict':'robust'];if(p.raw_all!==expected)throw Error('Robusthetsbaslinje avviker')}
 r.synthetic=synthetic;r.baseline_verified=true;r.series=eligible;
 const lines=['# Resultatnivå, takeffekt och fördelningsform','',years[0]+'–'+years.at(-1)+' · '+r.eligible+' av '+r.questions+' frågor. Baslinjen från robusthetsanalysen verifierad numeriskt.','',
 'Logit = ln(p/(1−p)), där p är andel i intervallet 0–1. Randvärden begränsas till 0,1 / 0,5 / 1 procent från 0 respektive 100. Kommunvärden transformeras före percentilberäkning; resultatnivån (x) är alltid ursprunglig kommunmedian i procent. Spridning i logit har annan enhet än procentenheter. Logit är en känslighetsanalys, inte en korrigering av sanna resultat.','',
 'Korrelationer beräknas mellan frågor separat för varje år och panel (30 jämförelser). Nedan median och min–max av Spearmans rangkorrelationer över panelerna, på exakt samma kompletta fråga-par för respektive transformering. Inga p-värden; paneler och frågor är inte oberoende. Pearson och samtliga enskilda resultat finns i JSON.','',
 '## Korrelation med kommunmedian (huvudval 0,5 procent)','',
 '| Mått | Ursprunglig skala: median (min–max) | Logit: median (min–max) |','|---|---:|---:|'];
 const labels={asymmetry:'Asymmetri',spread:'Spridning',concentration:'Koncentration',tailContrast:'Signerad svanskontrast'};
 const show=s=>fmt(s.median)+' ('+fmt(s.min)+' till '+fmt(s.max)+')';
 for(const [m,label] of Object.entries(labels)){const c=r.correlationSummary[m][.5];lines.push('| '+label+' | '+show(c.rawSpearman)+' | '+show(c.spearman)+' |')}
 lines.push('','Signerad svanskontrast = (nedre − övre)/(nedre + övre), från −1 till +1; odefinierad endast när båda svansintervallen är plana.','',
 '## Robust asymmetri före och efter logit','',
 '| Riktning | Kriterium | Klippning (%) | Jämförbara | Ursprungligt | Logit | Kvarstår | Försvinner | Tillkommer |','|---|---|---:|---:|---:|---:|---:|---:|---:|');
 for(const p of r.robustness)lines.push('| '+(p.side==='lower'?'Låga':'Höga')+' | '+(p.strict?'Strikt':'Ordinarie')+' | '+fmt(p.clip)+' | '+p.comparable+' | '+p.raw+' | '+p.logit+' | '+p.both.length+' | '+p.lost.length+' | '+p.gained.length+' |');
 lines.push('','Huvudval: 0,5 procent. Kvarstår/försvinner/tillkommer avser om det tidigare kriteriet (minst 4/5 år i varje panel vid fem år) uppfylls på båda skalorna, endast för kompletta par.','');
 for(const p of r.robustness.filter(p=>p.clip===.5&&!p.strict)){
  lines.push('### '+(p.side==='lower'?'Större spridning bland låga resultat':'Större spridning bland höga resultat'),'');
  for(const [label,rows] of [['Kvarstår',p.both],['Försvinner',p.lost],['Tillkommer',p.gained]])lines.push(label+' ('+rows.length+'): '+(rows.slice(0,10).map(z=>md(z.label+' ['+z.id+']')).join('; ')||'inga')+(rows.length>10?'; …':''),'');
 }
 const total=r.byPanel.reduce((s,p)=>s+p.n_values,0),at0=r.byPanel.reduce((s,p)=>s+p.at0,0),at100=r.byPanel.reduce((s,p)=>s+p.at100,0);
 lines.push('## Randvärden och medianintervall','', 'Antal kommunvärden över överlappande paneler: '+total+'; exakt 0: '+at0+'; exakt 100: '+at100+'. Detta är inte unika observationer. Klippta värden vid huvudval: '+r.byPanel.reduce((s,p)=>s+p.clipped[.5],0)+'.','',
 '| Medianintervall (%) | Fråge-år-paneler | Ursprunglig asymmetri >1 | Logit-asymmetri >1 |','|---|---:|---:|---:|');
 for(let i=0;i<5;i++){const bins=r.byPanel.map(p=>p.bins[i]),sum=f=>bins.reduce((s,b)=>s+f(b),0);lines.push('| '+bins[0].lo+'–'+Math.min(100,bins[0].hi)+' | '+sum(b=>b.n)+' | '+sum(b=>b.raw.lower)+'/'+sum(b=>b.raw.n)+' | '+sum(b=>b.logit.lower)+'/'+sum(b=>b.logit.n)+' |')}
 lines.push('','Observerade samband kan bero på skalans gränser, respondenturval, frågeformulering och verkliga geografiska skillnader. Logit kan också förändra verkliga skillnader, särskilt nära 0 och 100. Samband eller försvunna mönster visar skalberoende, inte kausal förklaring.','',
 'Fullständiga resultat, samtliga 30 korrelationer per mått och klippning, paneler, fråge-ID:n och numeriska mått finns i audit/ceiling-effects.json.');
 const report=lines.join('\n')+'\n';
 fs.writeFileSync('audit/ceiling-effects.json',JSON.stringify(r,null,2));fs.writeFileSync('audit/ceiling-effects.md',report);
 if(process.env.GITHUB_STEP_SUMMARY)fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,report);
 console.log(report);
}
if(require.main===module)main();
module.exports={metrics,questionSeries,analyze,selfTest};
