'use strict';
(function(root){
const W=893,H=830,DX=14.86,DY=17.15,R=9.91,OX=448.6,OY=391.3;
const cells=[], byKey=new Map(), key=(q,r)=>q+','+r;
for(let q=-31;q<=31;q++)for(let r=-26;r<=26;r++){const x=OX+q*DX,y=OY+(r+q/2)*DY;if(x<8||x>W-8||y<8||y>H-8)continue;const c={q,r,x,y,id:cells.length,type:'tile',points:0};cells.push(c);byKey.set(key(q,r),c);}
const dirs=[[1,0],[1,-1],[0,-1],[-1,0],[-1,1],[0,1]];
for(const c of cells)c.neighbors=dirs.map(([q,r])=>byKey.get(key(c.q+q,c.r+r))).filter(Boolean).map(n=>n.id);
function nearest(x,y){let best=null,d=Infinity;for(const c of cells){const v=(c.x-x)**2+(c.y-y)**2;if(v<d){best=c;d=v}}return best;}
// Coordinates hand-transcribed from the supplied map, in the enlarged reference view.
const reference={base:[[449,33],[576,33],[830,33],[300,119],[978,119],[152,204],[1126,204],[1189,485],[89,656],[152,766],[1126,766],[1063,876],[279,986],[999,986],[851,1072],[702,1158]],t1:[[512,190],[766,190],[385,264],[893,264],[258,337],[1020,337],[258,484],[1020,484],[258,630],[1020,630],[385,850],[893,850],[512,924],[766,924],[639,997]],t2:[[639,385],[491,495],[787,495],[555,679],[724,679]],t3:[[639,557]],heal:[[491,203],[872,252],[385,412],[893,412],[639,362],[597,534],[258,656],[745,693],[915,839],[639,852],[491,913],[406,424],[872,424],[639,828]]};
for(const [type,locations] of Object.entries(reference))for(const [x,y] of locations){const c=nearest(x*W/1273,y*H/1183);c.type=type;c.points=({t1:1000,t2:2000,t3:3000})[type]||0;}
// The grey no-entry markers form a radius-11 hex ring around the centre.
for(const c of cells)if(Math.max(Math.abs(c.q),Math.abs(c.r),Math.abs(c.q+c.r))===11&&c.type!=='heal'){c.type='blocked';c.points=0;}
const radius=c=>Math.max(Math.abs(c.q),Math.abs(c.r),Math.abs(c.q+c.r));
const gateways=cells.filter(c=>radius(c)===11&&c.type!=='blocked');
const gatewayIds=new Set(gateways.map(c=>c.id));
const bases=cells.filter(c=>c.type==='base'), towers=cells.filter(c=>c.points), colors=['#ff526b','#36baff','#70ef85','#ffd044','#ba83ff','#ff9a45','#40e5d4','#f58ed2'];

let orgs=[],pins=new Map(),deadline=Infinity,searchSteps=0;
const modes=['territory','balanced','tier','short'];
const expired=()=>Date.now()>=deadline;
function normalise(input, assignments=[]){
 if(!Array.isArray(input)||input.length<1||input.length>16)throw Error('Select 1–16 starting bases.');
 const seen=new Set();const clean=input.map(o=>{if(!o||!bases.some(b=>b.id===o.base)||seen.has(o.base)||!Number.isSafeInteger(o.target)||o.target<0||o.target%1000!==0)throw Error('Invalid or duplicate base / diamond target.');seen.add(o.base);return {base:o.base,target:o.target,name:String(o.name??'Organisation').slice(0,40),color:/^#[0-9a-f]{6}$/i.test(o.color)?o.color:'#ff526b'};}).sort((a,b)=>a.base-b.base);
 if(clean.reduce((s,o)=>s+o.target,0)>28000)throw Error('Combined targets cannot exceed 28,000 diamonds.');
 const m=new Map();if(!Array.isArray(assignments)||assignments.length>towers.length)throw Error('Invalid tower assignments.');
 for(const pair of assignments){if(!Array.isArray(pair)||pair.length!==2)throw Error('Invalid tower assignment.');const [id,base]=pair;if(!towers.some(t=>t.id===id)||!seen.has(base)||m.has(id))throw Error('Invalid or duplicate tower assignment.');m.set(id,base);}
 for(const o of clean){if([...m].filter(([id,b])=>b===o.base).reduce((s,[id])=>s+cells[id].points,0)>o.target)throw Error('Pinned towers exceed '+o.name+'’s target.');}
 return {orgs:clean,pins:m};
}
// Independent route validation. Reconstruct connectivity from the actual drawn edges.
function validate(plans, input, assignments=new Map()){
 const errors=[], occupied=new Set(),owners=new Map(),expected=new Map(input.map(o=>[o.base,o]));
 if(!Array.isArray(plans)||plans.length!==input.length)return ['Missing or extra organisation routes'];
 for(const p of plans){if(!p||!expected.has(p.base)){errors.push('Unexpected or duplicate base');continue;}const o=expected.get(p.base);expected.delete(p.base);
 if(!Array.isArray(p.path)||!Array.isArray(p.captures)||!p.path.length){errors.push('Missing path/captures');continue;}
 const path=new Set(p.path),captures=new Set(p.captures);if(!path.has(p.base)||p.path[0]!==p.base)errors.push('Missing starting base');if(captures.size!==p.captures.length)errors.push('Duplicate tower');
 for(const id of path){const c=cells[id];if(!c||!Number.isInteger(id)){errors.push('Invalid cell');continue;}if(c.type==='blocked'||(c.type==='base'&&id!==p.base))errors.push('Forbidden cell');if(occupied.has(id))errors.push('Overlapping routes');occupied.add(id);if(c.points&&!captures.has(id))errors.push('Uncounted tower on route');}
 let points=0;for(const id of captures){if(!path.has(id)||!cells[id]?.points){errors.push('Invalid capture');continue;}points+=cells[id].points;owners.set(id,p.base);}
 if(points!==p.points||p.target!==o.target)errors.push('Incorrect diamond accounting');
 const adj=new Map([...path].map(id=>[id,[]]));const edges=p.edges??p.path.slice(1).map((id,i)=>[p.path[i],id]);
 if(!Array.isArray(edges)){errors.push('Invalid edges');continue;}
 for(const e of edges){if(!Array.isArray(e)||e.length!==2){errors.push('Invalid edge');continue;}const [a,b]=e;if(!path.has(a)||!path.has(b)||!cells[a]?.neighbors.includes(b)){errors.push('Non-adjacent edge');continue;}adj.get(a).push(b);adj.get(b).push(a);}
 const reached=new Set([p.base]),q=[p.base];for(let i=0;i<q.length;i++)for(const n of adj.get(q[i])||[])if(!reached.has(n)){reached.add(n);q.push(n);}if([...path].some(id=>!reached.has(id)))errors.push('Disconnected route');
 }
 for(const [id,base] of assignments)if(owners.get(id)!==base)errors.push('Pinned tower not assigned');
 return [...new Set(errors)];
}
// BFS finds a shortest legal route to each first uncaptured tower. No transit through other bases or reserved routes.
function options(state,reserved){const prev=new Int32Array(cells.length).fill(-2),queue=[state.end],found=[];prev[state.end]=-1;for(let i=0;i<queue.length;i++){const id=queue[i],c=cells[id];if(id!==state.end&&c.points&&!state.captured.has(id)){let path=[],k=id;while(prev[k]!==-1){path.push(k);k=prev[k]}found.push({id,path:path.reverse(),points:c.points});continue;}for(const n of c.neighbors){if(prev[n]!==-2||reserved.has(n))continue;prev[n]=id;queue.push(n)}}return found;}
// Static legal distance from each selected base, ignoring temporary route claims.
let baseDistances=new Map(), gatewayCosts=new Map();
function prepareDistances(){baseDistances=new Map();for(const o of orgs){const d=new Int32Array(cells.length).fill(-1),q=[o.base];d[o.base]=0;for(let i=0;i<q.length;i++){for(const n of cells[q[i]].neighbors){if(d[n]>=0||cells[n].type==='blocked'||cells[n].type==='base')continue;d[n]=d[q[i]]+1;q.push(n)}}baseDistances.set(o.base,d)}
 gatewayCosts=new Map();
 for(const o of orgs){const d=new Int32Array(cells.length).fill(-1),q=[o.base];d[o.base]=0;for(let i=0;i<q.length;i++){const id=q[i];if(gatewayIds.has(id))continue;for(const n of cells[id].neighbors){if(d[n]>=0||radius(cells[n])<11||cells[n].type==='blocked'||cells[n].type==='base')continue;d[n]=d[id]+1;q.push(n)}}const available=gateways.map(g=>d[g.id]).filter(v=>v>=0),min=Math.min(...available);gatewayCosts.set(o.base,new Map(gateways.map(g=>[g.id,d[g.id]<0||!Number.isFinite(min)?0:Math.round((d[g.id]-min)*.8)])));}
}
function gatewayCost(o,id){return (mode==='short'||mode==='territory')?0:(gatewayCosts.get(o.base)?.get(id)??0);}
function gatewayBurden(p){return [...new Set(p.path)].reduce((sum,id)=>sum+gatewayCost(p,id),0);}
function nextConnection(o,tree,remaining,reserved){const prev=new Int32Array(cells.length).fill(-2),dist=new Int32Array(cells.length).fill(2147483647),buckets=[];let pending=0;function push(id,cost){(buckets[cost]??=[]).push(id);pending++;}for(const id of tree){prev[id]=-1;dist[id]=0;push(id,0)}for(let cost=0;pending;cost++){const bucket=buckets[cost];if(!bucket)continue;while(bucket.length){const id=bucket.pop();pending--;if(dist[id]!==cost)continue;if(remaining.has(id))return {prev,hit:id};for(const n of cells[id].neighbors){if(reserved.has(n)||tree.has(n))continue;const nd=cost+(mode==='territory'?10+Math.min(5,Math.floor(territoryIntrusions.get(o.base)[n]/4)):1)+(gatewayIds.has(n)?gatewayCost(o,n):0);if(nd>=dist[n])continue;dist[n]=nd;prev[n]=id;push(n,nd)}}}return null;}

function tierValue(id){return (cells[id].points/1000-1)**2;}
function priority(o){const targets=[...new Set(orgs.filter(x=>x.target>0).map(x=>x.target))].sort((a,b)=>a-b);return targets.length<2||o.target===0?0:2*targets.indexOf(o.target)/(targets.length-1)-1;}
function distance(base,id){const n=baseDistances.get(base)?.[id]??-1;return n<0?10000:n;}
function intrusion(o,id){const own=distance(o.base,id);let nearest=own;for(const other of orgs){if(other.base!==o.base&&other.target>0)nearest=Math.min(nearest,distance(other.base,id));}return Math.max(0,own-nearest);}
function comfort(o,s,weights){const ids=[...s.captured], tiles=new Set(s.path).size;const tier=ids.reduce((v,id)=>v+tierValue(id),0);const far=ids.reduce((v,id)=>Math.max(v,distance(o.base,id)),0);const trespass=ids.reduce((v,id)=>v+intrusion(o,id),0);return tiles+0.12*s.path.length+weights.local*(0.65*trespass+0.8*far)-weights.tier*priority(o)*tier;}
// Reserve at least one T2 for the second-highest target when feasible.
function tierPolicy(){const active=orgs.filter(o=>o.target>0).sort((a,b)=>b.target-a.target||a.base-b.base);const count=towers.filter(t=>t.points===2000).length;return active.length>=2&&active[1].target>=2000&&count>=2?{top:active[0].base,second:active[1].base,cap:count-1}:null;}
function t2Count(s){return [...(s.captured??s.captures)].filter(id=>cells[id].points===2000).length;}
function tierPenalty(o,s){const rule=tierPolicy();if(!rule)return 0;const n=t2Count(s);const t3=[...(s.captured??s.captures)].filter(id=>cells[id].points===3000).length;return o.base===rule.top?Math.max(0,n-rule.cap)+(o.target>=3000?Math.max(0,1-t3):0):o.base===rule.second?Math.max(0,1-n)+Math.max(0,n-rule.cap)+t3: t3;}
function route(org,reserved,weights){let beam=[{end:org.base,path:[org.base],captured:new Set(),points:0}],best=beam[0];const target=org.target;const compare=(a,b)=>Math.abs(target-a.points)-Math.abs(target-b.points)||(a.points>target)-(b.points>target)||(mode==='territory'?0:tierPenalty(org,a)-tierPenalty(org,b))||comfort(org,a,weights)-comfort(org,b,weights);for(let depth=0;depth<towers.length&&beam.length;depth++){const next=[];for(const s of beam){if(compare(s,best)<0)best=s;if(s.points>=target)continue;for(const o of options(s,reserved)){const p={end:o.id,path:s.path.concat(o.path),captured:new Set([...s.captured,o.id]),points:s.points+o.points};if(compare(p,best)<0)best=p;if(p.points<target)next.push(p)}}next.sort(compare);const seen=new Set();beam=next.filter(s=>{const k=s.end+':'+[...s.captured].sort((a,b)=>a-b).join(',');if(seen.has(k))return false;seen.add(k);return true}).slice(0,18);}return {...org,path:best.path,captures:[...best.captured],points:best.points};}
function solve(order,weights){const reserved=new Set(cells.filter(c=>c.type==='base'||c.type==='blocked').map(c=>c.id)),out=[];for(const o of order){reserved.delete(o.base);const blocked=new Set(reserved);for(const [id,base] of pins)if(base!==o.base)blocked.add(id);const p=route(o,blocked,weights);out.push(p);for(const id of p.path)reserved.add(id);}return out;}
// Allocate complete tower sets first, then connect them. No other team's towers can be used as transit.
let mode='territory';
// Legal distances between towers approximate the cost of a shared route tree.
let towerDistances=new Map(), territoryCache=new Map(), territoryIntrusions=new Map(), territoryQuality=new WeakMap();
function prepareTerritory(){towerDistances=new Map();territoryCache=new Map();territoryIntrusions=new Map();territoryQuality=new WeakMap();for(const o of orgs)territoryIntrusions.set(o.base,Int32Array.from(cells,c=>intrusion(o,c.id)));for(const t of towers){const d=new Int32Array(cells.length).fill(-1),q=[t.id];d[t.id]=0;for(let i=0;i<q.length;i++)for(const n of cells[q[i]].neighbors){if(d[n]>=0||cells[n].type==='blocked'||cells[n].type==='base')continue;d[n]=d[q[i]]+1;q.push(n)}towerDistances.set(t.id,d);}}
function territorySetCost(o,ids){if(!ids.length)return 0;const k=o.base+':'+ids.slice().sort((a,b)=>a-b).join(',');if(territoryCache.has(k))return territoryCache.get(k);const best=ids.map(id=>distance(o.base,id));let mst=0;for(let i=0;i<ids.length;i++){let j=-1;for(let a=0;a<ids.length;a++)if(best[a]>=0&&(j<0||best[a]<best[j]))j=a;mst+=best[j];best[j]=-1;const d=towerDistances.get(ids[j]);for(let a=0;a<ids.length;a++)if(best[a]>=0&&d[ids[a]]>=0)best[a]=Math.min(best[a],d[ids[a]]);}const local=ids.reduce((v,id)=>v+territoryIntrusions.get(o.base)[id],0),far=Math.max(...ids.map(id=>distance(o.base,id)));const cost=mode==='short'?mst:mst+local*.65+far*.18;territoryCache.set(k,cost);return cost;}

function setCost(o,ids){if(mode==='territory'||mode==='short')return territorySetCost(o,ids);if(!ids.length)return 0;const ds=ids.map(id=>distance(o.base,id)), far=Math.max(...ds), avg=ds.reduce((a,b)=>a+b,0)/ds.length;const near=ids.reduce((a,id)=>a+intrusion(o,id),0)/ids.length;const tier=ids.reduce((a,id)=>a+tierValue(id),0);return mode==='tier'?avg+far*.4+near*.3-8*priority(o)*tier:mode==='short'?avg+far*.5:(far+avg*.6+near*.8)/Math.sqrt(Math.max(1,o.target/1000))-1.2*priority(o)*tier;}
function allocationCost(sets){const cs=sets.map((ids,i)=>setCost(orgs[i],ids));let pen=sets.reduce((a,ids,i)=>a+tierPenalty(orgs[i],{captures:ids}),0);return cs.reduce((a,b)=>a+b,0)+(mode==='balanced'?3*Math.max(0,...cs):0)+(mode==='tier'?35:mode==='balanced'?4:0)*pen;}
function allocations(){// Enumerate exact-point subsets per organisation using the 21 tower bitmask.
 const n=towers.length, lists=orgs.map(o=>{const out=[];function rec(i,remaining,mask,ids){if((++searchSteps&1023)===0&&expired())return;if(!remaining){if([...pins].some(([id,base])=>base===o.base&&!ids.includes(id)))return;out.push({mask,ids:ids.slice(),cost:setCost(o,ids)+(mode==='tier'?25:mode==='balanced'?3:0)*tierPenalty(o,{captures:ids})});return}if(i===n||remaining<0)return;for(let j=i;j<n;j++){const t=towers[j];if(t.points<=remaining&&(!pins.has(t.id)||pins.get(t.id)===o.base)){ids.push(t.id);rec(j+1,remaining-t.points,mask|(1<<j),ids);ids.pop()}}}rec(0,o.target,0,[]);return out.sort((a,b)=>a.cost-b.cost)});
 if(lists.some(l=>!l.length))return [];
 const orders=[orgs.map((_,i)=>i).sort((a,b)=>orgs[a].target-orgs[b].target),orgs.map((_,i)=>i).sort((a,b)=>lists[a].length-lists[b].length)];if(mode==='territory')orders.push(orders[0].slice().reverse(),orders[1].slice().reverse());const complete=new Map();
 for(const order of orders){if(expired())break;let beam=[{mask:0,sets:[],cost:0,max:0}];for(const i of order){const next=[];for(const st of beam){if(expired())break;let taken=0;for(const cand of lists[i]){if(st.mask&cand.mask)continue;const sets=st.sets.slice();sets[i]=cand.ids;next.push({mask:st.mask|cand.mask,sets,cost:st.cost+cand.cost,max:Math.max(st.max,cand.cost)});if(++taken>=(mode==='territory'?65:45))break;}}next.sort((a,b)=>a.cost+(mode==='balanced'?3*a.max:0)-b.cost-(mode==='balanced'?3*b.max:0));beam=next.slice(0,mode==='territory'?160:100);if(!beam.length)break;}for(const st of beam){if(st.sets.filter(Boolean).length!==orgs.length)continue;const k=st.sets.map(x=>x.join(',')).join('|');complete.set(k,st.sets)}}return [...complete.values()].sort((a,b)=>allocationCost(a)-allocationCost(b)).slice(0,mode==='territory'?100:65);}
function connect(o,ids,reserved){const tree=new Set([o.base]), remaining=new Set(ids),edges=[];while(remaining.size){const connection=nextConnection(o,tree,remaining,reserved);if(!connection)return null;const {prev,hit}=connection;let k=hit;while(prev[k]!==-1){const par=prev[k];edges.push([par,k]);tree.add(k);tree.add(par);remaining.delete(k);k=par;}}return {...o,path:[...tree],edges,captures:ids,points:ids.reduce((s,id)=>s+cells[id].points,0)};}
function connectAll(sets,order){const blocked=new Set(cells.filter(c=>c.type==='base'||c.type==='blocked'||c.points).map(c=>c.id)),out=[];for(const i of order){const o=orgs[i],res=new Set(blocked);res.delete(o.base);for(const id of sets[i])res.delete(id);const p=connect(o,sets[i],res);if(!p)return null;out.push(p);for(const id of p.path)blocked.add(id);}return out;}
function quality(ps){if(mode==='territory'&&territoryQuality.has(ps))return territoryQuality.get(ps);const diff=ps.reduce((s,p)=>s+Math.abs(p.target-p.points),0),pen=ps.reduce((s,p)=>s+tierPenalty(p,p),0);const tiles=ps.map(p=>new Set(p.path).size-1),far=ps.map(p=>Math.max(0,...p.captures.map(id=>distance(p.base,id)))),burden=ps.map((p,i)=>tiles[i]/Math.sqrt(Math.max(1,p.target/1000))+far[i]*.65);const local=ps.reduce((s,p)=>s+p.captures.reduce((a,id)=>a+intrusion(p,id),0),0);const total=tiles.reduce((a,b)=>a+b,0);if(mode==='territory'){const routeIntrusion=ps.reduce((s,p)=>s+p.path.reduce((v,id)=>v+Math.min(12,territoryIntrusions.get(p.base)[id]),0),0);const result=[diff,ps.filter(p=>p.points!==p.target).length,total+local*.65+routeIntrusion*.035,total,Math.max(0,...burden),pen];territoryQuality.set(ps,result);return result;}return [diff,ps.filter(p=>p.points!==p.target).length,mode==='tier'?pen:0,mode==='balanced'?8*Math.max(0,...burden)+total*.55+local*.65+pen*4+2*ps.reduce((s,p)=>s+gatewayBurden(p),0)+5*Math.max(0,...ps.map((p,i)=>far[i]/Math.sqrt(Math.max(1,p.target/1000)))):mode==='short'?total:total+local*.2+ps.reduce((s,p)=>s+gatewayBurden(p),0), total];}
function better(a,b){const x=quality(a),y=quality(b);for(let i=0;i<x.length;i++){if(x[i]!==y[i])return x[i]<y[i];}return false;}
// Local improvement: exchange equal-point subsets (one or two towers per side).
// Reconnect every organisation before accepting a swap; all point totals stay unchanged.
function improveSwaps(initial,orders){
 let best=initial;
 if(pins.size||!best||!['balanced','territory','short'].includes(mode)||best.some(p=>p.points!==p.target))return best;
 const subsets=ids=>{const out=ids.map(id=>[id]);for(let i=0;i<ids.length;i++)for(let j=i+1;j<ids.length;j++)out.push([ids[i],ids[j]]);return out;};
 const value=ids=>ids.reduce((v,id)=>v+cells[id].points,0);
 for(let round=0;round<5&&!expired();round++){
  const sets=orgs.map(o=>best.find(p=>p.base===o.base).captures.slice()), candidates=[];
  for(let i=0;i<sets.length;i++)for(let j=i+1;j<sets.length;j++){
   for(const a of subsets(sets[i]))for(const b of subsets(sets[j])){if(value(a)!==value(b))continue;
    const next=sets.slice();next[i]=sets[i].filter(id=>!a.includes(id)).concat(b);next[j]=sets[j].filter(id=>!b.includes(id)).concat(a);
    candidates.push({sets:next,cost:allocationCost(next)});
   }
  }
  // Three-way equal-value cycles can move whole clusters between territories.
  if(mode==='territory')for(let i=0;i<sets.length;i++)for(let j=i+1;j<sets.length;j++)for(let k=j+1;k<sets.length;k++)for(const a of sets[i])for(const b of sets[j])for(const c of sets[k]){if(cells[a].points!==cells[b].points||cells[b].points!==cells[c].points)continue;for(const reverse of [false,true]){const next=sets.slice();next[i]=sets[i].map(x=>x===a?(reverse?b:c):x);next[j]=sets[j].map(x=>x===b?(reverse?c:a):x);next[k]=sets[k].map(x=>x===c?(reverse?a:b):x);candidates.push({sets:next,cost:allocationCost(next)});}}
  candidates.sort((a,b)=>a.cost-b.cost);
  let improved=best;
  // Bounded search keeps the browser responsive enough for ordinary four-org maps.
  for(const candidate of candidates.slice(0,mode==='territory'?35:80))for(const order of orders.slice(0,mode==='territory'?6:12)){
   if(expired())return improved;const p=connectAll(candidate.sets,order);if(p&&better(p,improved))improved=p;
  }
  if(improved===best)break;best=improved;
 }
 return best;
}
function generate(){prepareDistances();if(mode==='territory'||mode==='short')prepareTerritory();const ix=orgs.map((_,i)=>i),small=ix.slice().sort((a,b)=>orgs[a].target-orgs[b].target||orgs[a].base-orgs[b].base),large=small.slice().reverse(),orders=[small,large,ix,ix.slice().reverse()];if(ix.length<=4){function perm(a,b=[]){if(!a.length){orders.push(b);return}for(const i of a)perm(a.filter(j=>j!==i),[...b,i]);}perm(ix)}else{for(let i=1;i<ix.length;i++)orders.push(small.slice(i).concat(small.slice(0,i)));}let best=null;const seen=new Set(),unique=orders.filter(o=>{const k=o.join(',');if(seen.has(k))return false;seen.add(k);return true});
function consider(p){if(p&&!validate(p,orgs,pins).length&&(!best||better(p,best)))best=p;}
// A legal baseline ensures the bounded search can return a valid partial result.
if(!pins.size){consider(orgs.map(o=>({...o,path:[o.base],edges:[],captures:[],points:0})));}
// Evaluate exact allocations before fallback; no invalid plan is ever presented.
if(orgs.length<=16){const setsList=allocations();outer:for(const sets of setsList){for(const order of unique){if(expired())break outer;consider(connectAll(sets,order));}}}
if(!best||best.some(p=>p.points!==p.target)){for(const order of [small,large,ix,ix.slice().reverse()])for(const weights of [{local:4,tier:1},{local:2,tier:3}]){if(expired()&&best&&best.some(p=>p.points>0))break;consider(solve(order.map(i=>orgs[i]),weights));}}
if(!best)return null;const improved=improveSwaps(best,unique);consider(improved);return best;}

function run(input,selected='territory',assignments=[],budget=20000){const n=normalise(input,assignments);orgs=n.orgs;pins=n.pins;if(!modes.includes(selected))throw Error('Unknown optimisation mode');mode=selected;deadline=Date.now()+Math.max(100,Math.min(60000,budget));searchSteps=0;const start=Date.now();const plans=generate();if(!plans)throw Error('No valid route found with these pinned towers. Try removing a pin or increasing the search budget.');const errors=validate(plans,orgs,pins);if(errors.length)throw Error('Route validation failed: '+errors.join(', '));return {mode,plans,ms:Date.now()-start,limited:expired(),exact:plans.every(p=>p.target===p.points),tiles:plans.reduce((s,p)=>s+new Set(p.path).size,0),difference:plans.reduce((s,p)=>s+Math.abs(p.target-p.points),0),tierWarning:mode!=='territory'&&plans.some(p=>tierPenalty(p,p)),furthest:Object.fromEntries(plans.map(p=>[p.base,Math.max(0,...p.captures.map(id=>distance(p.base,id)))]))};}
root.GVG={cells,bases,towers,colors,W,H,R,modes,normalise,validate,run};
})(typeof self!=='undefined'?self:globalThis);
