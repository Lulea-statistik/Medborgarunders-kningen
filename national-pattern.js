(function(root){
const eps=1e-9,sign=x=>x>eps?1:x< -eps?-1:0;
function pairs(length){if(length<2)return [];const out=[[0,length-1]];for(let i=0;i<length;i++)for(let j=i+1;j<length;j++)if(i!==0||j!==length-1)out.push([i,j]);return out}
function pairLabels(labels){return pairs(labels.length).map(([i,j])=>labels[j]+' − '+labels[i])}
function contrasts(ds,r,codes){const row=ds?.regions?.[r],g=codes.map(b=>{const i=ds?.backgrounds?.indexOf(b)??-1;return row?.provenance?.[i]==='SCB'?[row.result?.[i],row.uncertainty?.[i]]:[]});return pairs(codes.length).map(([i,j])=>{const a=g[i],b=g[j];return a.length===2&&b.length===2&&[...a,...b].every(Number.isFinite)&&a[1]>=0&&b[1]>=0?[b[0]-a[0],a[1]+b[1]]:null})}
const valid=x=>Array.isArray(x)&&x.length===2&&x.every(Number.isFinite)&&x[1]>=0;
function evaluate(l,n,t){
 if(!l.length||l.length!==n.length||![...l,...n].every(valid)||!Number.isFinite(t)||t<0)return {key:'missing',reason:'missing'};
 const [d]=l[0],[e,v]=n[0];
 if(Math.abs(e)<=v+eps)return {key:'unclear',reason:'national-unclear'};
 if(!sign(d))return {key:'unclear',reason:'local-zero'};
 if(sign(d)!==sign(e))return {key:'red',reason:'opposite'};
 const conflicts=n.map(([b,w],i)=>Math.abs(b)>w+eps&&sign(l[i][0])!==sign(b)?i:-1).filter(i=>i>=0);
 if(conflicts.length)return {key:'yellow',reason:'other-direction',conflicts};
 if(Math.abs(d-e)>t+eps)return {key:'yellow',reason:'size'};
 return {key:'green',reason:'match'};
}
function classify(l,n,t){return evaluate(l,n,t).key}
const names={green:'Överensstämmer',yellow:'Delvis överensstämmande',red:'Motstridig punktskattning',missing:'Underlag saknas',unclear:'Otydlig riktning'};
const reasons={missing:'Minst en direkt andel eller marginal saknas','national-unclear':'Rikets huvudkontrast har ett spann som innehåller noll','local-zero':'Lokal huvudkontrast är noll',opposite:'Huvudkontrasterna har motsatt punktriktning','other-direction':'Minst en annan nationellt tydlig gruppkontrast har avvikande lokal punktriktning',size:'Huvudkontrasternas storlek skiljer sig mer än toleransen',match:'Samma huvudriktning och storlek inom toleransen; ingen avvikande nationellt tydlig gruppkontrast'};
function matches(k,filter){return !filter||k===filter||filter==='grey'&&['missing','unclear'].includes(k)}
function cell(td,l,n,t,meta={}){
 const {key:k,reason,conflicts}=evaluate(l,n,t),f=x=>valid(x)?x[0].toFixed(2)+' ± '+x[1].toFixed(2)+' pe':'saknas';
 const label=[meta.context,names[k],reasons[reason]+(conflicts&&meta.labels?' ('+conflicts.map(i=>meta.labels[i]).join(', ')+')':''),meta.labels?.[0],'Lokal: '+f(l[0]),'Riket: '+f(n[0]),'Tolerans: '+t+' pe','Lokal riktning: '+(!valid(l[0])?'underlag saknas':Math.abs(l[0][0])>l[0][1]+eps?'tydlig':'osäker'),'± är konservativt spann, inte KI för differensen.'].filter(Boolean).join(' | ');
 const s=document.createElement('span');s.tabIndex=0;s.title=label;s.setAttribute('aria-label',label);s.textContent={green:'✓',yellow:'!',red:'×',missing:'–',unclear:'–'}[k];s.style.cssText='display:inline-block;font-weight:bold;font-size:20px;color:'+({green:'#287548',yellow:'#926600',red:'#b13e36',missing:'#69727a',unclear:'#69727a'}[k]);
 Object.assign(td.dataset,{pattern:k,patternReason:reason,localContrasts:JSON.stringify(l),nationalContrasts:JSON.stringify(n),sortValue:String(['green','yellow','red','unclear','missing'].indexOf(k))});td.append(s)
}
root.NationalPattern={contrasts,classify,evaluate,cell,pairLabels,matches};
})(globalThis);
