(()=>{for(const nav of document.querySelectorAll('header nav'))if(!nav.querySelector('a[href="report.html"]')){const a=document.createElement('a');a.href='report.html';a.textContent='Årsrapport';nav.prepend(a)}})();
(()=>{for(const nav of document.querySelectorAll('header nav'))if(!nav.querySelector('a[href="skr.html"]')){const a=document.createElement('a');a.href='skr.html';a.textContent='SKR:s kommungrupper';nav.append(a)}for(const nav of document.querySelectorAll('header nav'))if(!nav.querySelector('a[href="similarity.html"]')){const a=document.createElement('a');a.href='similarity.html';a.textContent='Kommunlikhet och kluster';nav.append(a)}for(const nav of document.querySelectorAll('header nav'))if(!nav.querySelector('a[href="time.html"]')){const a=document.createElement('a');a.href='time.html';a.textContent='Tidsskillnader';const next=nav.querySelector('a[href="income.html"]');if(next)next.after(a);else nav.append(a)}const active=location.pathname.split('/').pop()||'index.html';for(const a of document.querySelectorAll('nav a'))if(a.getAttribute('href')===active)a.setAttribute('aria-current','page');
let opened=null;function enhance(sel){if(sel.dataset.searchEnhanced)return;sel.dataset.searchEnhanced='1';const wrap=document.createElement('div');wrap.className='search-wrap';sel.before(wrap);wrap.append(sel);const toggle=document.createElement('button');toggle.type='button';toggle.className='search-toggle';toggle.setAttribute('aria-expanded','false');const panel=document.createElement('div');panel.className='search-panel';panel.hidden=true;const input=document.createElement('input');input.type='search';input.placeholder='Sök…';input.setAttribute('aria-label','Sök '+(sel.parentElement.parentElement.textContent.trim()||'alternativ'));const list=document.createElement('div');list.className='search-options';panel.append(input,list);wrap.append(toggle,panel);sel.classList.add('search-native');sel.tabIndex=-1;const update=()=>{toggle.textContent=(sel.selectedOptions[0]?.textContent||'Välj')+' ▾';};const close=()=>{panel.hidden=true;toggle.setAttribute('aria-expanded','false');if(opened===close)opened=null;update()};function draw(){list.replaceChildren();let q=input.value.toLocaleLowerCase('sv-SE');for(const opt of sel.options){if(!opt.textContent.toLocaleLowerCase('sv-SE').includes(q))continue;let btn=document.createElement('button');btn.type='button';btn.textContent=opt.textContent;btn.setAttribute('aria-selected',String(opt.selected));btn.onclick=()=>{sel.value=opt.value;close();toggle.focus();sel.dispatchEvent(new Event('change',{bubbles:true}));};list.append(btn)}if(!list.children.length)list.textContent='Inga träffar';}toggle.onclick=e=>{e.preventDefault();if(!panel.hidden){close();return}if(opened)opened();opened=close;panel.hidden=false;toggle.setAttribute('aria-expanded','true');input.value='';draw();input.focus()};input.oninput=draw;wrap.addEventListener('keydown',e=>{if(e.key==='Escape'){close();toggle.focus()}if(e.key==='ArrowDown'&&e.target===input){e.preventDefault();list.querySelector('button')?.focus()}});sel.addEventListener('change',update);new MutationObserver(()=>{update();if(!panel.hidden)draw()}).observe(sel,{childList:true,subtree:true});document.addEventListener('click',e=>{if(!wrap.contains(e.target))close()});update();}for(const sel of document.querySelectorAll('.filters select'))if(['region','compare','theme','question','background'].includes(sel.id))enhance(sel);
document.addEventListener('click',e=>{if(document.fullscreenElement&&e.target===document.fullscreenElement)document.exitFullscreen()});})();
/* Sort existing DOM rows, preserving links, events and row highlights. */
(()=>{
 const collator=new Intl.Collator('sv-SE',{numeric:true,sensitivity:'base'});
 const states=new WeakMap();
 const clean=s=>s.trim().replace(/\u2212/g,'-');
 function number(s){const m=clean(s).match(/^[+-]?(?:\d{1,3}(?:[\s\u00a0\u202f]\d{3})+|\d+)(?:[,.]\d+)?/);return m?Number(m[0].replace(/[\s\u00a0\u202f]/g,'').replace(',','.')):null}
 function key(row,i,heading){
  let cell=row.cells[i];if(!cell)return null;
  if(cell.dataset.sortValue!==undefined){const v=Number(cell.dataset.sortValue);return cell.dataset.sortValue!==''&&Number.isFinite(v)?v:null}
  const copy=cell.cloneNode(true);for(const n of copy.querySelectorAll('button'))if(!n.closest('#themeMatrix')){if(!cell.dataset.theme||!cell.dataset.background)n.remove()}
  let t=clean(copy.textContent);if(/^(?:Diagram|Illustration|Intervallprofil)$/i.test(heading)){const sibling=heading==='Illustration'?row.cells[i+1]:row.cells[i-1];return sibling?number(sibling.textContent):null}if(!t||/^(?:[-–—…]|saknas|underlag saknas|ej bedömbart)$/i.test(t))return null;
  if(cell.dataset.interval&&/^[↑↓≈–]$/.test(t))return {above:2,overlap:1,below:0,missing:null}[cell.dataset.interval]??null;
  if(/^(?:[+-]?\d)/.test(t))return number(t);
  return t;
 }
 function sort(table,index,dir){
  const headers=[...table.tHead.rows[table.tHead.rows.length-1].cells],heading=headers[index]?.textContent.trim().replace(/\s*[↕▲▼]$/,'')||'';
  for(const body of table.tBodies){
   const rows=[...body.rows];if(rows.length<2)continue;
   const decorated=rows.map((row,pos)=>({row,pos,v:key(row,index,heading)}));
   decorated.sort((a,b)=>{if(a.v===null||b.v===null)return a.v===null?(b.v===null?a.pos-b.pos:1):-1;let c=typeof a.v==='number'&&typeof b.v==='number'?a.v-b.v:collator.compare(String(a.v),String(b.v));return dir*c||a.pos-b.pos});
   if(decorated.some((x,i)=>x.row!==rows[i]))body.append(...decorated.map(x=>x.row));
  }
  headers.forEach((h,i)=>{h.setAttribute('aria-sort',i===index?(dir===1?'ascending':'descending'):'none');h.dataset.sortDirection=i===index?(dir===1?'asc':'desc'):'none';const indicator=h.querySelector('.sort-indicator');if(indicator)indicator.textContent=i===index?(dir===1?'▲':'▼'):'↕'});
 }
 function enhance(table){
  const header=table.tHead?.rows[table.tHead.rows.length-1];if(!header)return;
  for(const [i,h] of [...header.cells].entries()){
   if(h.tagName!=='TH'||h.dataset.sortReady)continue;
   h.dataset.sortReady='1';h.dataset.sortDirection='none';h.setAttribute('aria-sort','none');h.tabIndex=0;
   h.title='Klicka för att sortera stigande eller fallande';
   const indicator=document.createElement('span');indicator.className='sort-indicator';indicator.setAttribute('aria-hidden','true');indicator.textContent='↕';h.append(indicator);
   const activate=()=>{const old=states.get(table),dir=old?.header===h?-old.dir:1;states.set(table,{header:h,index:i,dir});sort(table,i,dir)};
   h.addEventListener('click',activate);h.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();activate()}});
  }
 }
 // Rebuilt tables receive new headers. New rows retain the page's default ordering
 // until the user next clicks, so page-level filters and ranking direction still work.
 function scan(){for(const table of document.querySelectorAll('table'))enhance(table)}
 scan();
 new MutationObserver(records=>{
  for(const rec of records){const table=rec.target.closest?.('table');if(!table)continue;const state=states.get(table);
   if(state&&(!table.contains(state.header)||[...rec.addedNodes,...rec.removedNodes].some(n=>n.nodeType===1&&(n.matches('tr,tbody,thead')||n.querySelector('tr'))))){
    // Ignore row moves performed by sorting itself; reset only when row membership changes.
    const changed=[...rec.addedNodes,...rec.removedNodes].some(n=>n.nodeType===1&&!table.contains(n));
    if(changed||!table.contains(state.header)){states.delete(table);for(const h of table.querySelectorAll('thead th[data-sort-ready]')){h.dataset.sortDirection='none';h.setAttribute('aria-sort','none');const indicator=h.querySelector('.sort-indicator');if(indicator)indicator.textContent='↕'}}
   }
  }
  scan();
 }).observe(document.body,{childList:true,subtree:true});
 document.documentElement.dataset.tableSortVersion='44';
})();

/* Shared panel controls; retain existing DOM and event handlers. */
(()=>{
 const page=location.pathname.split('/').pop()||'index.html';
 const panels=[];
 for(const [index,section] of [...document.querySelectorAll('main > section')].entries()){
  const heading=section.querySelector(':scope > h2');if(!heading)continue;
  const title=heading.textContent.trim();
  const id=section.dataset.collapse||section.id||'panel-'+index;
  const key=page==='summary.html'&&section.dataset.collapse?'summary-collapse-'+id:'panel-collapse-'+page+'-'+id;
  const body=document.createElement('div');body.className='collapse-content';body.id='collapse-'+id;
  for(const node of [...section.childNodes])if(node!==heading)body.append(node);
  const controls=document.createElement('span');controls.className='panel-controls';
  const collapse=document.createElement('button');collapse.type='button';collapse.className='collapse-toggle';collapse.setAttribute('aria-controls',body.id);
  const focus=document.createElement('button');focus.type='button';focus.className='panel-focus';focus.textContent='⛶ Fokusläge';focus.setAttribute('aria-label','Fokusläge: '+title);
  const legacy=[...body.querySelectorAll('button')].filter(b=>b.textContent.trim()==='Fokusläge');
  for(const button of legacy)button.hidden=true;
  const top=document.createElement('button');top.type='button';top.className='panel-top';top.textContent='↑';top.title='Till toppen av sidan';top.setAttribute('aria-label','Till toppen av sidan');
  top.addEventListener('click',async()=>{
   if(section.classList.contains('panel-focus-fallback')){exitFallback();sync()}
   if(document.fullscreenElement){try{await document.exitFullscreen()}catch{return}}
   const heading=document.querySelector('body > header h1');
   if(heading){if(!heading.hasAttribute('tabindex'))heading.tabIndex=-1;heading.focus({preventScroll:true})}
   window.scrollTo({top:0,left:0,behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
  });
  if(page==='report.html'){
   const links=[...document.querySelectorAll('.toc a[href^="#"]')],i=links.findIndex(a=>a.hash==='#'+section.id);
   if(i>=0)for(const [offset,icon,label] of [[-1,'‹','Föregående avsnitt'],[1,'›','Nästa avsnitt']]){
    const target=links[i+offset],button=document.createElement('button');button.type='button';button.className=offset<0?'panel-prev':'panel-next';button.textContent=icon;button.style.cssText='font-size:20px;line-height:1;padding:5px 10px';button.disabled=!target;button.title=target?label+': '+target.textContent.trim():label;button.setAttribute('aria-label',button.title);
    button.addEventListener('click',async()=>{if(!target)return;if(section.classList.contains('panel-focus-fallback')){exitFallback();sync()}if(document.fullscreenElement){try{await document.exitFullscreen()}catch{return}}target.click();const destination=document.getElementById(target.hash.slice(1));destination?.querySelector(':scope > h2')?.scrollIntoView({block:'start'});});controls.append(button);
   }
  }
  if(page==='index.html'&&section.id==='results'){const button=body.querySelector('#export');if(button)controls.append(button)}
  controls.append(top,focus,collapse);heading.append(controls);section.append(body);section.classList.add('managed-panel');
  let collapsed=false;try{collapsed=localStorage.getItem(key)==='1'}catch{}
  function apply(){body.hidden=collapsed;section.classList.toggle('is-collapsed',collapsed);collapse.textContent=collapsed?'+':'−';collapse.setAttribute('aria-expanded',String(!collapsed));collapse.setAttribute('aria-label',(collapsed?'Visa ':'Minimera ')+title)}
  function setCollapsed(value){collapsed=value;apply();try{localStorage.setItem(key,collapsed?'1':'0')}catch{}}
  collapse.addEventListener('click',()=>setCollapsed(!collapsed));
  function exitFallback(){section.classList.remove('panel-focus-fallback');document.body.classList.remove('panel-focus-active')}
  focus.addEventListener('click',async()=>{
   if(section.classList.contains('panel-focus-fallback')){exitFallback();sync();return}
   if(document.fullscreenElement){await document.exitFullscreen();return}
   if(collapsed)setCollapsed(false);
   try{if(!section.requestFullscreen)throw Error('fullscreen unavailable');await section.requestFullscreen()}
   catch{section.classList.add('panel-focus-fallback');document.body.classList.add('panel-focus-active');sync()}
  });
  function sync(){const active=document.fullscreenElement===section||section.classList.contains('panel-focus-fallback');focus.textContent=active?'Avsluta fokusläge':'⛶ Fokusläge';focus.setAttribute('aria-pressed',String(active));collapse.disabled=active}
  panels.push({section,sync,exitFallback});apply();sync();
 }
 document.addEventListener('fullscreenchange',()=>panels.forEach(p=>p.sync()));
 document.addEventListener('keydown',e=>{if(e.key==='Escape')for(const p of panels)if(p.section.classList.contains('panel-focus-fallback')){p.exitFallback();p.sync()}});
 document.documentElement.dataset.panelControlsVersion='64';
})();

(()=>{const main=document.querySelector('main');if(!main)return;const note=document.createElement('p');note.className='muted';note.style.fontSize='.85rem';note.id='questionLabelSource';note.textContent='Resultat: SCB. Frågebenämningar: Kolada där en verifierad motsvarighet finns, annars SCB.';main.prepend(note)})();
