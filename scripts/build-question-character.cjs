const fs=require('node:fs');
const read=p=>JSON.parse(fs.readFileSync(p,'utf8'));
function build(base,scale,cat){
 const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
 if(!scale.baseline_verified||!same(base.years,scale.years)||!same(base.years,[...cat.years].sort())||base.eligible!==scale.eligible||base.questions!==scale.questions)throw Error('Analysunderlagen stämmer inte överens');
 const ids=[...base.eligible_ids].sort();
 if(!same(ids,scale.series.map(x=>x.id).sort()))throw Error('Frågepopulation avviker');
 const byId=new Map(scale.series.map(x=>[x.id,x]));
 const questions={};
 for(const id of ids){
  const q=cat.questions[id],s=byId.get(id);
  if(!q||!s)throw Error('Saknad fråga '+id);
  const patterns=base.all.filter(x=>x.id===id).map(({pattern,pattern_label,complete,robust,strict_robust,min,total,strictMin,strictTotal,panels})=>({pattern,pattern_label,complete,robust,strict_robust,min,total,strictMin,strictTotal,panels}));
  const asymmetry=scale.robustDetails.filter(x=>x.id===id).map(({side,strict,raw,transformed})=>({side,strict,raw,transformed}));
  if(patterns.length!==6||asymmetry.length!==4)throw Error('Ofullständig frågeanalys '+id);
  const series=Object.fromEntries(base.keys.map(k=>[k,s.panels[k].map(z=>({
   n:z.raw.n,median:z.raw.median,raw:{spread:z.raw.spread,concentration:z.raw.concentration,asymmetry:z.raw.asymmetry},
   logit:Object.fromEntries([.1,.5,1].map(c=>[c,{spread:z.transformed[c].spread,concentration:z.transformed[c].concentration,asymmetry:z.transformed[c].asymmetry}]))
  }))]));
  questions[id]={patterns,asymmetry,series};
 }
 const compact={schema:1,source_policy:cat.result_policy,years:base.years,keys:base.keys,required:base.required,total:base.questions,eligible:base.eligible,patterns:base.patterns,robustness:scale.robustness,correlations:scale.correlationSummary,questions};
 for(const p of compact.robustness){
  const a=Object.entries(questions).map(([id,q])=>({id,x:q.asymmetry.find(x=>x.side===p.side&&x.strict===p.strict)}));
  const complete=a.filter(({x})=>x.raw.complete&&x.transformed[p.clip].complete);
  const both=complete.filter(({x})=>x.raw.robust&&x.transformed[p.clip].robust).map(z=>z.id).sort();
  if(complete.length!==p.comparable||!same(both,p.both.map(z=>z.id).sort())||complete.filter(({x})=>x.raw.robust).length!==p.raw||complete.filter(({x})=>x.transformed[p.clip].robust).length!==p.logit)throw Error('Sammanställning av robusthet avviker');
 }
 return compact;
}
if(require.main===module){
 const out=build(read('audit/robust-question-patterns.json'),read('audit/ceiling-effects.json'),read('site-data/catalog.json'));
 const json=JSON.stringify(out);fs.writeFileSync('site-data/question-character.json',json);
 console.log('Frågekaraktär: '+out.eligible+'/'+out.total+' frågor, '+Buffer.byteLength(json)+' byte, verifierad mot båda analyserna');
}
module.exports={build};
