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
function matches(k,filter){return !filter||k===filter||filter==='grey'&&['missing','unclear'].includes(k)}
// Short, plain-language explanations; numerical details remain available in the method section and audit.
function tooltip(l,n,t,{temporal=false}={}){
 const {key,reason}=evaluate(l,n,t),subject=temporal?'Förändringen':'Skillnaden';
 const messages={
  match:subject+' går åt samma håll och är ungefär lika stor som i riket.',
  size:subject+' går åt samma håll som i riket, men är '+(valid(l[0])&&valid(n[0])&&Math.abs(l[0][0])>Math.abs(n[0][0])?'större':'mindre')+' här.',
  'other-direction':'Mönstret mellan grupperna liknar delvis rikets, men vissa skillnader avviker.',
  opposite:subject+' går åt motsatt håll jämfört med riket.',
  'national-unclear':temporal?'Det är oklart om det har skett en förändring i riket.':'Det är oklart om det finns en skillnad i riket.',
  'local-zero':temporal?'Ingen förändring syns här, även om en förändring syns i riket.':'Ingen skillnad syns här, även om en skillnad syns i riket.',
  missing:'Det finns för lite underlag för att jämföra med riket.'
 };
 const uncertain=['green','yellow','red'].includes(key)&&valid(l[0])&&Math.abs(l[0][0])<=l[0][1]+eps;
 return messages[reason]+(uncertain?' Resultatet här är osäkert.':'');
}
function cell(td,l,n,t,meta={}){
 const {key:k,reason}=evaluate(l,n,t),label=tooltip(l,n,t,meta);
 const s=document.createElement('span');s.tabIndex=0;s.title=label;s.setAttribute('aria-label',label);s.textContent={green:'✓',yellow:'!',red:'×',missing:'–',unclear:'–'}[k];s.style.cssText='display:inline-block;font-weight:bold;font-size:20px;color:'+({green:'#287548',yellow:'#926600',red:'#b13e36',missing:'#69727a',unclear:'#69727a'}[k]);
 Object.assign(td.dataset,{pattern:k,patternReason:reason,localContrasts:JSON.stringify(l),nationalContrasts:JSON.stringify(n),sortValue:String(['green','yellow','red','unclear','missing'].indexOf(k))});td.append(s)
}
root.NationalPattern={contrasts,classify,evaluate,cell,pairLabels,matches,tooltip};
})(globalThis);
