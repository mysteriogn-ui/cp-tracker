'use strict';
(()=>{
let batch=null, epoch=0, account=null, learned=[], queue=Promise.resolve();
// Local IndexedDB keeps large screenshot batches outside localStorage quotas.
function dbOp(mode,fn){return new Promise((resolve,reject)=>{const req=indexedDB.open('cp-activity-review-v342',1);req.onupgradeneeded=()=>req.result.createObjectStore('records');req.onerror=()=>reject(req.error);req.onsuccess=()=>{const db=req.result;try{const tx=db.transaction('records',mode),result=fn(tx.objectStore('records'));tx.oncomplete=()=>{db.close();resolve(result.result)};tx.onerror=tx.onabort=()=>{db.close();reject(tx.error||Error('Local storage failed'))}}catch(e){db.close();reject(e)}}})}
const get=k=>dbOp('readonly',s=>s.get(k));
const put=(k,v)=>dbOp('readwrite',s=>s.put(v,k));
const del=k=>dbOp('readwrite',s=>s.delete(k));
const storageStatus=s=>$('importStorageStatus').textContent=s;
async function accountKey(){if(demo)return 'demo';const {data:{session}}=await client.auth.getSession();if(!session?.user?.id)throw Error('Sign in to restore local drafts');return session.user.id;}
function enqueue(fn){const job=queue.then(fn);queue=job.catch(()=>{});return job;}
function saveDraft(){if(!batch||!account)return;const k=account, data=structuredClone(batch);enqueue(()=>put(k+':draft',data)).then(()=>{if(account===k&&batch)storageStatus('Draft saved on this browser')},()=>{if(account===k)storageStatus('Draft not saved — local storage unavailable')});}
function identityKey(r){const a=short(r.name).normalize('NFKC').trim(),b=short(r.paddle_name).normalize('NFKC').trim();return a&&b?JSON.stringify([a,b]):'';}
function validMembershipRevision(value){
 return typeof value==='string'&&/^[a-f0-9]{32}$/.test(value);
}
function learnFrom(b,rs,prior){
 if(!validMembershipRevision(b.membership_revision))return prior;
 const list=prior.filter(x=>x.membership_revision===b.membership_revision).map(x=>({...x}));for(const r of rs){if(!r.manual||!validImage(r.image)||!r.identityKey)continue;const key=r.identityKey;const same=list.filter(x=>x.team===b.team&&x.key===key);if(same.some(x=>x.pid!==r.pid)){for(const x of same)x.conflict=true;continue;}if(!same.length)list.push({team:b.team,key,pid:r.pid,avatar:r.avatar,conflict:false,membership_revision:b.membership_revision});}return list.slice(-5000);}
function learnedMatch(r,ps,team,aliases,m,jointIdentities={},revision=null){
 if(!validMembershipRevision(revision))return m;const key=identityKey(r);if(!key)return m;const hits=learned.filter(x=>x.team===team&&x.key===key&&x.membership_revision===revision);if(hits.length!==1||hits[0].conflict)return m;const h=hits[0],p=ps.find(p=>String(p.id)===h.pid);if(!p||m.suggested&&m.pid!==h.pid)return m;
 // A remembered pair is a suggestion only when current registry evidence conflicts or is ambiguous.
 const variants=[r.name,r.paddle_name].flatMap(v=>short(v).split(' / ')).map(clan).filter(Boolean);
 const conflicts=ps.some(q=>String(q.id)!==h.pid&&playerIdentityNames(q,aliases,jointIdentities).some(n=>variants.includes(clan(n))));
 const stale=aliases.some(a=>!ps.some(q=>String(q.id)===String(a.player_id))&&variants.includes(clan(a.alias_key)));
 if(conflicts||stale)return m;
 const avatar=short(r.avatar_hash);const avatarOK=/^[01]{64}$/.test(avatar)&&avatar===h.avatar;
 return {...m,pid:h.pid,suggested:m.suggested||avatarOK,learned:true,suggestions:[{id:h.pid,name:p.name,rating:100},...m.suggestions.filter(x=>x.id!==h.pid)].slice(0,5)};}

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
function playerIdentityNames(p,aliases,jointIdentities={}){
 const id=String(p.id);
 const linked=Object.hasOwn(jointIdentities,id)?jointIdentities[id]:[];
 return [p.name,
  ...aliases.filter(a=>String(a.player_id)===id).map(a=>a.alias_key),
  ...(Array.isArray(linked)?linked.filter(n=>typeof n==='string'&&n.trim()&&n.length<=200):[])
 ];
}
function match(r,ps,aliases,jointIdentities={}){
 const readings=[r.name,r.paddle_name].map(short), variants=readings.flatMap(x=>x.split(' / ')).filter(Boolean);
 const namesFor=p=>playerIdentityNames(p,aliases,jointIdentities);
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
function clear(){epoch++;batch=null;account=null;learned=[];storageStatus('');$('importRestore').disabled=$('importForget').disabled=false;$('importRows').replaceChildren();$('importWarnings').textContent='';$('importFile').value='';$('importOverwrite').checked=false;$('importPartial').checked=false;$('importPendingOnly').checked=false;$('importTeam').disabled=$('importDate').disabled=false;status('');}
window.activityImportClear=clear;
window.activityImportAccess=()=>{$('importTab').hidden=!admin;if(!admin&&batch)clear();if(!admin&&activeTab==='import')$('importPanel').hidden=true;};
let lastImportReport=addDays(reportingKey(),5), importDateManual=false;
$('importDate').value=lastImportReport;
$('importDate').addEventListener('change',()=>{importDateManual=$('importDate').value!==addDays(reportingKey(),5)});
function updateImportClock(){
 const now=Date.now(), parts=ukParts(now), today=`${parts.year}-${parts.month}-${parts.day}`, report=addDays(reportingKey(now),5);
 const open=new Date(today+'T12:00:00Z').getUTCDay()===6&&Number(parts.hour)>=10;
 const next=open?report:addDays(report,7);
 const notice=$('importUploadSchedule');
 if(notice){const message=open?'Normal Discord uploads: OPEN until midnight UK · report '+report:'Normal Discord uploads: CLOSED · next opening '+next+' at 10:00 UK';if(notice.textContent!==message)notice.textContent=message;notice.className=open?'good':'muted';}
 if(!batch&&!busy&&!importDateManual&&!$('importFile').files.length&&$('importDate').value===lastImportReport){$('importDate').value=report;lastImportReport=report;}
}
updateImportClock();
setInterval(updateImportClock,15000);
window.addEventListener('focus',updateImportClock);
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
function summary(){if(!batch)return;$('importRestore').disabled=$('importForget').disabled=true;const live=batch.rows.filter(r=>!r.ignore);status(`${batch.team} · report ${batch.date} · ${live.filter(r=>r.approved).length}/${live.length} approved · ${live.filter(r=>!r.approved).length} pending · ${batch.rows.length-live.length} ignored`);$('importWarnings').textContent=warnings().join('\n');saveDraft();}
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
  if(r.learned)card.append(el('p','Previously confirmed identity — verify if appearance changed','muted'));
  if(r.suggestions.length)card.append(el('p','Suggested: '+r.suggestions.map(p=>`${p.name} (${p.rating})`).join(' · '),'muted'));
  const bar=el('div',undefined,'toolbar');const rank=el('input'),score=el('input'),sel=el('select'),search=el('input'),ok=el('input'),ignore=el('input');rank.type=score.type='number';rank.min='1';rank.max='10000';score.min='0';score.max='999999999999';rank.step=score.step='1';rank.value=r.rank;score.value=r.score;rank.style.width=score.style.width='100px';search.placeholder='Search player';
  const options=()=>{sel.replaceChildren();const blank=el('option','Choose player');blank.value='';sel.append(blank);const order=new Map(r.suggestions.map((s,i)=>[s.id,i]));for(const p of pool().filter(p=>String(p.id)===r.pid||p.name.toLowerCase().includes(search.value.toLowerCase())).sort((a,b)=>(order.get(String(a.id))??100)-(order.get(String(b.id))??100)||a.name.localeCompare(b.name))){const o=el('option',p.name);o.value=String(p.id);sel.append(o)}sel.value=r.pid};options();search.oninput=options;ok.type=ignore.type='checkbox';ok.checked=r.approved;ignore.checked=r.ignore;
  const label=(t,c)=>{const l=el('label',t+' ');l.append(c);return l};
  const changed=()=>{r.rank=rank.value;r.score=score.value;r.pid=sel.value;r.approved=false;r.manual=false;r.suggested=false;ok.checked=false;summary()};rank.oninput=score.oninput=sel.onchange=changed;
  ok.onchange=()=>{r.approved=ok.checked;r.manual=ok.checked;if($('importPendingOnly').checked)render();else summary()};ignore.onchange=()=>{r.ignore=ignore.checked;r.approved=false;r.manual=false;ok.checked=false;card.style.opacity=r.ignore?'.6':'1';if($('importPendingOnly').checked)render();else summary()};
  bar.append(label('Rank',rank),label('Score',score),search,sel,label('Approved',ok),label('Ignore',ignore));card.append(bar);root.append(card);
 }
 summary();
}
$('importClear').onclick=async()=>{if(!admin||busy||!confirm('Discard this local review?'))return;busy=true;const gen=generation;try{const k=await accountKey();await enqueue(()=>del(k+':draft'));if(gen===generation)clear()}catch(e){storageStatus(e.message)}finally{busy=false}};
function assertCurrentMembership(b,review){
 if(!validMembershipRevision(b.membership_revision)||
    b.membership_revision!==review.membership_revision)
  throw Error('Saved review membership is outdated. Start a fresh import.');
 const versions=b.membership_versions;
 if(!versions||typeof versions!=='object'||Array.isArray(versions))
  throw Error('Saved review has no valid membership snapshot. Start a fresh import.');
 const current=review.membership_versions;
 const keys=Object.keys(versions).sort();
 const expected=Object.keys(current).sort();
 if(JSON.stringify(keys)!==JSON.stringify(expected)||
    keys.some(id=>JSON.stringify(versions[id])!==JSON.stringify(current[id])))
  throw Error('Saved review membership differs. Start a fresh import.');
}
$('importRestore').onclick=async()=>{if(!admin||busy||batch)return;const token=++epoch,gen=generation;try{const k=await accountKey();await queue;const b=await get(k+':draft');if(token!==epoch||gen!==generation||!admin)return;if(!b)return storageStatus('No saved draft in this browser');if(!['divinity','wannabe_whales'].includes(b.team)||!Array.isArray(b.rows)||!b.rows.length||b.rows.length>500||b.week!==monday(new Date(b.date+'T12:00:00Z'))||b.date>addDays(reportingKey(),5))throw Error('Invalid saved draft');
 const review=await fetchMembershipReview(b.team);
 if(token!==epoch||gen!==generation||!admin||batch)return;
 assertCurrentMembership(b,review);
 const ps=players.filter(p=>p.team===b.team);for(const r of b.rows){if(!ps.some(p=>String(p.id)===r.pid)||score(r.pid,b.week)!==b.original[r.pid]){r.approved=false;r.manual=false;r.suggested=false;r.blockers.push('Roster or saved score changed — recheck');}}account=k;batch=b;$('importTeam').value=b.team;$('importDate').value=b.date;$('importTeam').disabled=$('importDate').disabled=true;$('importOverwrite').checked=$('importPartial').checked=false;render();storageStatus('Draft restored — original score snapshot retained; changed scores may require a fresh import.')}catch(e){storageStatus(e.message)}};
$('importForget').onclick=async()=>{if(!admin||busy||batch||!confirm('Forget all learned identities on this browser?'))return;try{const k=await accountKey();await enqueue(()=>del(k+':learned'));learned=[];storageStatus('Learned identities cleared')}catch(e){storageStatus(e.message)}};
async function discordImport(team,date,token,gen){
 if(demo)throw Error('Discord synchronisation is unavailable in demo mode.');
 const week=monday(new Date(date+'T12:00:00Z'));
 const listing=await api('import_discord_list',{team,week});
 if(!Array.isArray(listing.items)||!listing.items.length)throw Error('No synchronised screenshots for this organisation and report. Check the Discord bot reply.');
 const rows=[],issues=[];let size=0;
 for(const [i,item] of listing.items.entries()){
  if(token!==epoch||gen!==generation||!admin)throw Error('Import cancelled');
  status(`Loading Discord screenshots ${i+1}/${listing.items.length}…`);
  const part=await api('import_discord_get',{team,week,hash:item.hash});
  if(!Array.isArray(part.rows)||!part.rows.length||!Array.isArray(part.issues))throw Error('Invalid synced screenshot; no review loaded.');
  size+=JSON.stringify(part).length;if(size>25e6||rows.length+part.rows.length>500)throw Error('Discord batch exceeds review limits; use smaller manual batches.');
  rows.push(...part.rows);issues.push(...part.issues);
 }
 return {rows,issues};
}
function validateMembershipReview(data){
 const object=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
 if(!data||!Array.isArray(data.aliases)||
    !validMembershipRevision(data.membership_revision)||
    !object(data.joint_identities)||
    !object(data.membership_versions)){
  throw Error('Membership review unavailable — refresh and try again.');
 }
 const versions=Object.create(null);
 const identities=Object.create(null);
 const seen=new Set();
 for(const [id,raw] of Object.entries(data.membership_versions)){
  if(!/^\d{17,20}$/.test(id)||typeof raw!=='string')
   throw Error('Invalid membership version');
  const members=JSON.parse(raw);
  if(!Array.isArray(members)||!members.length)
   throw Error('Invalid membership list');
  for(const entry of members){
   if(!Array.isArray(entry)||entry.length!==2||
      typeof entry[0]!=='string'||!/^\d{17,20}$/.test(entry[0])||
      entry[0]===id||seen.has(entry[0])||
      Object.hasOwn(data.membership_versions,entry[0])||
      typeof entry[1]!=='string'||!Number.isFinite(Date.parse(entry[1])))
    throw Error('Invalid joint member');
   seen.add(entry[0]);
  }
  versions[id]=members;
 }
 for(const [id,names] of Object.entries(data.joint_identities)){
  if(!Object.hasOwn(versions,id)||!Array.isArray(names)||
     names.some(n=>typeof n!=='string'||!n.trim()||n.length>200))
   throw Error('Invalid joint identities');
  identities[id]=names;
 }
 if(Object.keys(versions).some(id=>!Object.hasOwn(identities,id)))
  throw Error('Incomplete joint identity response');
 return {
  aliases:data.aliases,
  joint_identities:identities,
  membership_revision:data.membership_revision,
  membership_versions:versions
 };
}
async function fetchMembershipReview(team){
 const data=demo?{
  aliases:[],
  joint_identities:{},
  membership_revision:'0'.repeat(32),
  membership_versions:{}
 }:await api('import_aliases',{team});
 return validateMembershipReview(data);
}
async function loadImport(fromDiscord=false){
 if(!admin||busy)return;if(batch&&!confirm('Replace the current review? Unsaved approvals will be lost.'))return;
 const f=$('importFile').files[0],team=$('importTeam').value,date=$('importDate').value;
 if((!fromDiscord&&(!f||f.size>35e6))||!['divinity','wannabe_whales'].includes(team)||!/^\d{4}-\d{2}-\d{2}$/.test(date)||new Date(date+'T12:00:00Z').getUTCDay()!==6||date<'2026-12-05'||date>addDays(reportingKey(),5))return status('Select an import file (max 35 MB) and a completed Saturday report, 5 Dec 2026 or later.');
 if(typeof inactiveWeek==='function'&&inactiveWeek(team,'weekly',monday(new Date(date+'T12:00:00Z'))))return status('Inactive week — imports are disabled.');
 const token=++epoch,gen=generation;
 try{
  const x=fromDiscord?await discordImport(team,date,token,gen):JSON.parse(await f.text());if(!Array.isArray(x.rows)||!x.rows.length||x.rows.length>500||x.rows.some(r=>!r||typeof r!=='object'||Array.isArray(r)))throw Error('Invalid import file');
  const review=await fetchMembershipReview(team);
   const {aliases,joint_identities,membership_revision,membership_versions}=review;
  if(!Array.isArray(aliases))throw Error('Alias lookup unavailable');if(token!==epoch||gen!==generation||!admin)return;
  const k=await accountKey();let history=[];try{await queue;history=await get(k+':learned')||[];if(!batch&&await get(k+':draft')&&!confirm('Replace the saved draft in this browser? Use Restore saved draft to recover it instead.'))return}catch(e){storageStatus('Local storage unavailable — review remains temporary');}if(token!==epoch||gen!==generation||!admin)return;account=k;learned=Array.isArray(history)?history:[];
  const ps=players.filter(p=>p.team===team),week=monday(new Date(date+'T12:00:00Z'));
  const rows=x.rows.map(r=>{
   const m=learnedMatch(r,ps,team,aliases,match(r,ps,aliases,joint_identities),joint_identities,membership_revision),n=numerical(r,x.rows),warn=Array.isArray(r.warnings)?r.warnings.slice(0,20).map(short):['Missing OCR warnings metadata'];if(!validImage(r.image))warn.push('Original row image missing — compare with source manually');
   const blockers=warn.filter(w=>!(w==='Name readings differ'&&m.suggested));
   if(!m.suggested)blockers.push('Identity needs confirmation');
   if(!n.rankOK)blockers.push('Rank needs confirmation'+(n.rank!==r.rank?' — suggested '+n.rank:''));
   if(!n.scoreOK)blockers.push('Score needs confirmation'+(n.score?' — suggested '+n.score:''));
   return {identityKey:identityKey(r),avatar:short(r.avatar_hash),manual:false,file:short(r.file),row:short(r.row),name:short(r.name),paddle_name:short(r.paddle_name),paddle_rank:short(r.paddle_rank),paddle_score:short(r.paddle_score),opencv_score:short(r.opencv_score),image:r.image,ocrRank:short(r.rank),ocrScore:short(r.score),warnings:warn,blockers,...m,rank:n.rank,score:n.score,approved:false,ignore:false,suggested:m.suggested&&n.rankOK&&n.scoreOK&&!blockers.length};
  });
  rows.sort((a,b)=>(digits(a.rank,1,10000)?Number(a.rank):Infinity)-(digits(b.rank,1,10000)?Number(b.rank):Infinity));
  $('importPendingOnly').checked=false;
  batch={team,date,week,rows,membership_revision,membership_versions,issues:Array.isArray(x.issues)?x.issues.slice(0,500).map(short):['Missing scan issues metadata'],original:Object.fromEntries(ps.map(p=>[String(p.id),score(p.id,week)]))};
  $('importTeam').value=team;$('importDate').value=date;$('importTeam').disabled=$('importDate').disabled=true;$('importOverwrite').checked=$('importPartial').checked=false;render();
 }catch(e){if(token===epoch&&gen===generation)status(e.message)}
}
$('importLoad').onclick=()=>loadImport(false);
$('importDiscord').onclick=()=>loadImport(true);
$('importApprove').onclick=()=>{if(!batch||busy||!admin)return;const dupRank=new Set(),dupId=new Set(),ranks=new Set(),ids=new Set();for(const r of batch.rows.filter(r=>!r.ignore)){const n=Number(r.rank);if(ranks.has(n))dupRank.add(n);ranks.add(n);if(r.pid&&ids.has(r.pid))dupId.add(r.pid);if(r.pid)ids.add(r.pid)}for(const r of batch.rows)if(r.suggested&&!r.ignore&&!dupRank.has(Number(r.rank))&&!dupId.has(r.pid))r.approved=true;render()};
function publicationMembership(b,ids){
 if(!validMembershipRevision(b.membership_revision))
  throw Error('Missing membership revision. Start a fresh import.');
 const versions=b.membership_versions;
 if(!versions||typeof versions!=='object'||Array.isArray(versions))
  throw Error('Missing membership snapshot. Start a fresh import.');
 const memberships=Object.create(null);
 for(const id of ids){
  if(typeof id!=='string'||!/^\d{1,20}$/.test(id)||Object.hasOwn(memberships,id))
   throw Error('Invalid publication player');
  const members=Object.hasOwn(versions,id)?versions[id]:[];
  if(!Array.isArray(members)||members.some(entry=>
    !Array.isArray(entry)||entry.length!==2||
    typeof entry[0]!=='string'||!/^\d{17,20}$/.test(entry[0])||
    entry[0]===id||
    typeof entry[1]!=='string'||!Number.isFinite(Date.parse(entry[1]))))
   throw Error('Invalid publication membership. Start a fresh import.');
  memberships[id]=structuredClone(members);
 }
 return {membership_revision:b.membership_revision,memberships};
}
$('importPublish').onclick=async()=>{
 if(!batch||busy||!admin)return;const b=batch,rs=b.rows.filter(r=>!r.ignore),ids=rs.map(r=>r.pid),ranks=rs.map(r=>Number(r.rank)),valid=new Set(pool().map(p=>String(p.id)));
 if(!rs.length||rs.some(r=>!r.approved||!valid.has(r.pid)||!Object.hasOwn(b.original,r.pid)||!digits(r.rank,1,10000)||!digits(r.score,0,999999999999))||new Set(ids).size!==ids.length||new Set(ranks).size!==ranks.length)return status('Approve valid unique ranks and players; resolve duplicates before publishing.');
 if(warnings().length&&!$('importPartial').checked)return status('Review and acknowledge completeness warnings.');
 if(typeof inactiveWeek==='function'&&inactiveWeek(b.team,'weekly',b.week))return status('Inactive week — publication disabled.');
 const writes=rs.map(r=>({player_id:r.pid,week_start:b.week,activity:Number(r.score)})),expected=Object.fromEntries(ids.map(id=>[id,b.original[id]])),overwrite=$('importOverwrite').checked;
 const changes=writes.filter(r=>expected[r.player_id]!==null&&expected[r.player_id]!==r.activity);if(changes.length&&!overwrite)return status('Existing scores differ. Enable overwrite only if intentional.');
 if(!confirm(`Publish ${writes.length} scores for ${b.team}, report ${b.date}? ${changes.length} existing scores change. Confirm the screenshots belong to this organisation and report. Missing players remain unchanged.\n`+writes.map(r=>`${pool().find(p=>String(p.id)===r.player_id).name}: ${expected[r.player_id]??'unrecorded'} → ${r.activity}`).join('\n')))return;
 if(demo)return status('Demo: no database write.');busy=true;const gen=generation,k=account,confirmed=structuredClone(rs);$('importRows').inert=$('importActions').inert=true;
 try{
 const review=await fetchMembershipReview(b.team);
 if(gen!==generation||!admin||batch!==b)return;
 assertCurrentMembership(b,review);
 const membership=publicationMembership(b,ids);
 await api('import_publish',{
  team:b.team,week:b.week,writes,deletes:[],expected,overwrite,
  ...membership
 });let localError=false;try{if(k)await enqueue(async()=>{const prior=await get(k+':learned')||[];await put(k+':learned',learnFrom(b,confirmed,prior));await del(k+':draft')})}catch(e){localError=true}if(gen!==generation)return;clear();await refresh();if(gen===generation)status('Published successfully.'+(localError?' Local draft or identity storage could not be updated.':''));}catch(e){if(gen===generation)status('Publication failed: '+e.message+' — reload and review before retrying.')}finally{busy=false;$('importRows').inert=$('importActions').inert=false}
};
window.activityImportAccess();
})();
