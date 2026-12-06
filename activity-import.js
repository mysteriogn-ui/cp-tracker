'use strict';
(()=>{
let batch=null, epoch=0;
const norm=s=>String(s??'').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
const clan=s=>norm(s).replace(/^(神聖的|神圣的)|(神聖的|神圣的)$/g,'');
const confusable=s=>clan(s).replace(/[i1]/g,'l').replace(/[0q]/g,'o');
const digits=(v,min,max)=>/^\d+$/.test(String(v))&&Number.isSafeInteger(Number(v))&&Number(v)>=min&&Number(v)<=max;
const status=s=>$('importStatus').textContent=s;
const pool=()=>players.filter(p=>p.team===batch?.team);
const short=s=>String(s??'').slice(0,200);
const validImage=s=>typeof s==='string'&&s.length<2000000&&/^iVBORw0KGgo[A-Za-z0-9+/]*={0,2}$/.test(s);
function similarity(a,b){
 a=Array.from(confusable(a));b=Array.from(confusable(b));if(!a.length||!b.length)return 0;
 let prev=Array.from({length:b.length+1},(_,i)=>i);
 for(let i=1;i<=a.length;i++){const next=[i];for(let j=1;j<=b.length;j++)next[j]=Math.min(next[j-1]+1,prev[j]+1,prev[j-1]+(a[i-1]!==b[j-1]?1:0));prev=next;}
 return 1-prev[b.length]/Math.max(a.length,b.length);
}
function match(r,ps,aliases){
 const readings=[r.name,r.paddle_name].map(short), variants=readings.flatMap(x=>x.split(' / ')).filter(Boolean);
 const namesFor=p=>[p.name,...aliases.filter(a=>String(a.player_id)===String(p.id)).map(a=>a.alias_key)];
 const exact=s=>{const k=norm(s),c=clan(s);return new Set(ps.filter(p=>k&&namesFor(p).some(n=>norm(n)===k||(c.length>=3&&clan(n)===c))).map(p=>String(p.id)))};
 const a=new Set(readings[0].split(' / ').flatMap(v=>[...exact(v)])),b=exact(readings[1]);const common=[...a].filter(x=>b.has(x));
 const stale=aliases.some(x=>!ps.some(p=>String(p.id)===String(x.player_id))&&variants.some(s=>norm(s)&& (norm(s)===norm(x.alias_key)||(clan(s).length>=3&&clan(s)===clan(x.alias_key)))));
 const good=!stale&&a.size===1&&b.size===1&&common.length===1&&readings[0].split(' / ').some(v=>clan(v)===clan(readings[1]))&&Number(r.paddle_name_confidence)>=.85&&!readings.some(s=>/^[o0q]{5,}$/.test(clan(s)));
 const exactIds=new Set(variants.flatMap(s=>[...exact(s)]));
 const suggestions=ps.map(p=>({id:String(p.id),name:p.name,rating:exactIds.has(String(p.id))?100:Math.round(95*Math.max(0,...variants.flatMap(s=>namesFor(p).map(n=>similarity(s,n)))))})).filter(p=>p.rating>=35).sort((a,b)=>b.rating-a.rating||a.name.localeCompare(b.name)).slice(0,5);
 return {pid:good?common[0]:'',suggested:good,suggestions};
}
// Corrections are suggestions, never eligible for bulk approval.
function numerical(r,all){
 const rank=short(r.rank),p=short(r.paddle_rank),score=short(r.verified_score);
 const rankOK=digits(rank,1,10000)&&rank===p&&Number(r.paddle_rank_confidence)>=.9;
 const scoreOK=digits(score,0,999999999999)&&score===r.score&&score===r.paddle_score&&Number(r.paddle_confidence)>=.9;
 let proposedRank=rank,proposedScore=score;
 const neighbours=all.filter(x=>x!==r&&x.file===r.file&&Math.abs(Number(x.row)-Number(r.row))===1&&digits(x.rank,1,10000)&&x.rank===x.paddle_rank&&Number(x.paddle_rank_confidence)>=.9);
 const expected=new Set(neighbours.map(x=>Number(x.rank)+Number(r.row)-Number(x.row)));
 if(!rankOK&&expected.size===1){const n=String([...expected][0]);if(digits(n,1,10000)&&(p===n||(p==='K'+n&&n==='1')))proposedRank=n;}
 if(!scoreOK&&digits(r.paddle_score,0,999999999999)&&r.paddle_score===r.opencv_score&&Number(r.paddle_confidence)>=.9)proposedScore=r.paddle_score;
 return {rank:proposedRank,score:proposedScore,rankOK,scoreOK};
}
function clear(){epoch++;batch=null;$('importRows').replaceChildren();$('importWarnings').textContent='';$('importFile').value='';$('importOverwrite').checked=false;$('importPartial').checked=false;$('importPendingOnly').checked=false;$('importTeam').disabled=$('importDate').disabled=false;status('');}
window.activityImportClear=clear;
window.activityImportAccess=()=>{$('importTab').hidden=!admin;if(!admin&&batch)clear();if(!admin&&activeTab==='import')$('importPanel').hidden=true;};
$('importDate').value=addDays(reportingKey(),5);
function warnings(){
 if(!batch)return [];const out=[...batch.issues],rows=batch.rows.filter(r=>!r.ignore),ranks=new Map(),ids=new Map();
 for(const r of rows){if(!digits(r.rank,1,10000))out.push('Invalid rank');else{const n=Number(r.rank);ranks.set(n,(ranks.get(n)||0)+1)}if(r.pid)ids.set(r.pid,(ids.get(r.pid)||0)+1)}
 const max=Math.max(0,...ranks.keys());const gaps=Array.from({length:max},(_,i)=>i+1).filter(i=>!ranks.has(i));
 if(gaps.length)out.push('Missing ranks: '+gaps.slice(0,50).join(', ')+(gaps.length>50?' …':''));
 if([...ranks.values()].some(n=>n>1))out.push('Duplicate ranks — resolve overlaps');if([...ids.values()].some(n=>n>1))out.push('Duplicate players — resolve overlaps');
 const sorted=rows.slice().sort((a,b)=>Number(a.rank)-Number(b.rank));if(sorted.some((r,i)=>i&&digits(r.score,0,999999999999)&&digits(sorted[i-1].score,0,999999999999)&&Number(r.score)>Number(sorted[i-1].score)))out.push('Scores increase with rank — verify');
 const missing=pool().filter(p=>!ids.has(String(p.id)));if(missing.length)out.push('Missing roster players (unchanged): '+missing.map(p=>p.name).join(', '));
 return out;
}
function summary(){if(!batch)return;const live=batch.rows.filter(r=>!r.ignore);status(`${batch.team} · report ${batch.date} · ${live.filter(r=>r.approved).length}/${live.length} approved · ${live.filter(r=>!r.approved).length} pending · ${batch.rows.length-live.length} ignored`);$('importWarnings').textContent=warnings().join('\n');}
function stickyOffset(){const bar=document.querySelector('.weekbar');$('importActions').style.setProperty('--import-sticky-top',bar?`${bar.offsetHeight}px`:'0px');}
window.addEventListener('resize',stickyOffset);
$('importPendingOnly').onchange=()=>render();
function render(){stickyOffset();
 const root=$('importRows');root.replaceChildren();if(!batch)return;
 for(const r of batch.rows){
  if($('importPendingOnly').checked&&(r.approved||r.ignore))continue;
  const card=el('div',undefined,'groupcard');card.style.margin='10px 0';if(r.ignore)card.style.opacity='.6';
  const img=el('img');if(validImage(r.image)){img.src='data:image/png;base64,'+r.image;img.style.cssText='display:block;width:100%;max-width:1000px';img.alt='Original OCR row';card.append(img)}
  card.append(el('p',`${r.file} · row ${r.row} · Tesseract: ${r.name} · Paddle: ${r.paddle_name||'?'}`),el('small',`Rank readings: ${r.ocrRank||'?'} / ${r.paddle_rank||'?'} · Score readings: ${r.ocrScore||'?'} / ${r.paddle_score||'?'} · OpenCV: ${r.opencv_score||'?'} · ${r.warnings.join(' · ')}`,'muted'));
  if(r.blockers.length)card.append(el('p',r.blockers.join(' · '),'warn'));
  if(r.suggestions.length)card.append(el('p','Suggested: '+r.suggestions.map(p=>`${p.name} (${p.rating})`).join(' · '),'muted'));
  const bar=el('div',undefined,'toolbar');const rank=el('input'),score=el('input'),sel=el('select'),search=el('input'),ok=el('input'),ignore=el('input');rank.type=score.type='number';rank.min='1';rank.max='10000';score.min='0';score.max='999999999999';rank.step=score.step='1';rank.value=r.rank;score.value=r.score;rank.style.width=score.style.width='100px';search.placeholder='Search player';
  const options=()=>{sel.replaceChildren();const blank=el('option','Choose player');blank.value='';sel.append(blank);const order=new Map(r.suggestions.map((s,i)=>[s.id,i]));for(const p of pool().filter(p=>String(p.id)===r.pid||p.name.toLowerCase().includes(search.value.toLowerCase())).sort((a,b)=>(order.get(String(a.id))??100)-(order.get(String(b.id))??100)||a.name.localeCompare(b.name))){const o=el('option',p.name);o.value=String(p.id);sel.append(o)}sel.value=r.pid};options();search.oninput=options;ok.type=ignore.type='checkbox';ok.checked=r.approved;ignore.checked=r.ignore;
  const label=(t,c)=>{const l=el('label',t+' ');l.append(c);return l};
  const changed=()=>{r.rank=rank.value;r.score=score.value;r.pid=sel.value;r.approved=false;r.suggested=false;ok.checked=false;summary()};rank.oninput=score.oninput=sel.onchange=changed;
  ok.onchange=()=>{r.approved=ok.checked;if($('importPendingOnly').checked)render();else summary()};ignore.onchange=()=>{r.ignore=ignore.checked;r.approved=false;ok.checked=false;card.style.opacity=r.ignore?'.6':'1';if($('importPendingOnly').checked)render();else summary()};
  bar.append(label('Rank',rank),label('Score',score),search,sel,label('Approved',ok),label('Ignore',ignore));card.append(bar);root.append(card);
 }
 summary();
}
$('importClear').onclick=()=>{if(!busy&&confirm('Discard this local review?'))clear()};
$('importLoad').onclick=async()=>{
 if(!admin||busy)return;if(batch&&!confirm('Replace the current review? Unsaved approvals will be lost.'))return;
 const f=$('importFile').files[0],team=$('importTeam').value,date=$('importDate').value;
 if(!f||f.size>35e6||!['divinity','wannabe_whales'].includes(team)||!/^\d{4}-\d{2}-\d{2}$/.test(date)||new Date(date+'T12:00:00Z').getUTCDay()!==6||date<'2026-12-05'||date>addDays(reportingKey(),5))return status('Select an import file (max 35 MB) and a completed Saturday report, 5 Dec 2026 or later.');
 const token=++epoch,gen=generation;
 try{
  const x=JSON.parse(await f.text());if(!Array.isArray(x.rows)||!x.rows.length||x.rows.length>500||x.rows.some(r=>!r||typeof r!=='object'||Array.isArray(r)))throw Error('Invalid import file');
  const aliases=demo?[]:(await api('import_aliases',{team})).aliases;
  if(!Array.isArray(aliases))throw Error('Alias lookup unavailable');if(token!==epoch||gen!==generation||!admin)return;
  const ps=players.filter(p=>p.team===team),week=monday(new Date(date+'T12:00:00Z'));
  const rows=x.rows.map(r=>{
   const m=match(r,ps,aliases),n=numerical(r,x.rows),warn=Array.isArray(r.warnings)?r.warnings.slice(0,20).map(short):['Missing OCR warnings metadata'];if(!validImage(r.image))warn.push('Original row image missing — compare with source manually');
   const blockers=warn.filter(w=>!(w==='Name readings differ'&&m.suggested));
   if(!m.suggested)blockers.push('Identity needs confirmation');
   if(!n.rankOK)blockers.push('Rank needs confirmation'+(n.rank!==r.rank?' — suggested '+n.rank:''));
   if(!n.scoreOK)blockers.push('Score needs confirmation'+(n.score?' — suggested '+n.score:''));
   return {file:short(r.file),row:short(r.row),name:short(r.name),paddle_name:short(r.paddle_name),paddle_rank:short(r.paddle_rank),paddle_score:short(r.paddle_score),opencv_score:short(r.opencv_score),image:r.image,ocrRank:short(r.rank),ocrScore:short(r.score),warnings:warn,blockers,...m,rank:n.rank,score:n.score,approved:false,ignore:false,suggested:m.suggested&&n.rankOK&&n.scoreOK&&!blockers.length};
  });
  rows.sort((a,b)=>(digits(a.rank,1,10000)?Number(a.rank):Infinity)-(digits(b.rank,1,10000)?Number(b.rank):Infinity));
  $('importPendingOnly').checked=false;
  batch={team,date,week,rows,issues:Array.isArray(x.issues)?x.issues.slice(0,500).map(short):['Missing scan issues metadata'],original:Object.fromEntries(ps.map(p=>[String(p.id),score(p.id,week)]))};
  $('importTeam').value=team;$('importDate').value=date;$('importTeam').disabled=$('importDate').disabled=true;$('importOverwrite').checked=$('importPartial').checked=false;render();
 }catch(e){status(e.message)}
};
$('importApprove').onclick=()=>{if(!batch||busy||!admin)return;const dupRank=new Set(),dupId=new Set(),ranks=new Set(),ids=new Set();for(const r of batch.rows.filter(r=>!r.ignore)){const n=Number(r.rank);if(ranks.has(n))dupRank.add(n);ranks.add(n);if(r.pid&&ids.has(r.pid))dupId.add(r.pid);if(r.pid)ids.add(r.pid)}for(const r of batch.rows)if(r.suggested&&!r.ignore&&!dupRank.has(Number(r.rank))&&!dupId.has(r.pid))r.approved=true;render()};
$('importPublish').onclick=async()=>{
 if(!batch||busy||!admin)return;const b=batch,rs=b.rows.filter(r=>!r.ignore),ids=rs.map(r=>r.pid),ranks=rs.map(r=>Number(r.rank)),valid=new Set(pool().map(p=>String(p.id)));
 if(!rs.length||rs.some(r=>!r.approved||!valid.has(r.pid)||!Object.hasOwn(b.original,r.pid)||!digits(r.rank,1,10000)||!digits(r.score,0,999999999999))||new Set(ids).size!==ids.length||new Set(ranks).size!==ranks.length)return status('Approve valid unique ranks and players; resolve duplicates before publishing.');
 if(warnings().length&&!$('importPartial').checked)return status('Review and acknowledge completeness warnings.');
 const writes=rs.map(r=>({player_id:r.pid,week_start:b.week,activity:Number(r.score)})),expected=Object.fromEntries(ids.map(id=>[id,b.original[id]])),overwrite=$('importOverwrite').checked;
 const changes=writes.filter(r=>expected[r.player_id]!==null&&expected[r.player_id]!==r.activity);if(changes.length&&!overwrite)return status('Existing scores differ. Enable overwrite only if intentional.');
 if(!confirm(`Publish ${writes.length} scores for ${b.team}, report ${b.date}? ${changes.length} existing scores change. Confirm the screenshots belong to this organisation and report. Missing players remain unchanged.\n`+writes.map(r=>`${pool().find(p=>String(p.id)===r.player_id).name}: ${expected[r.player_id]??'unrecorded'} → ${r.activity}`).join('\n')))return;
 if(demo)return status('Demo: no database write.');busy=true;const gen=generation;
 try{await api('import_publish',{team:b.team,week:b.week,writes,deletes:[],expected,overwrite});if(gen!==generation)return;clear();await refresh();if(gen===generation)status('Published successfully.');}catch(e){if(gen===generation)status('Publication failed: '+e.message+' — reload and review before retrying.')}finally{busy=false}
};
window.activityImportAccess();
})();
