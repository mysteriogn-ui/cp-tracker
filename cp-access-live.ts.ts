import { createClient } from 'npm:@supabase/supabase-js@2';
const guild='1493189486962544730', role='1493267225656688781', owner='1171077518174978074';
const cors={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'authorization, apikey, content-type, x-client-info','Access-Control-Allow-Methods':'POST, OPTIONS','Cache-Control':'no-store'};
const reply=(status:number,body:unknown)=>new Response(JSON.stringify(body),{status,headers:{...cors,'Content-Type':'application/json'}});
const db=createClient(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,{auth:{persistSession:false,autoRefreshToken:false}});
Deno.serve(async req=>{
 if(req.method==='OPTIONS')return new Response(null,{headers:cors});
 if(req.method!=='POST')return reply(405,{error:'POST required'});
 try{
 const jwt=req.headers.get('Authorization')?.match(/^Bearer (.+)$/i)?.[1];
 if(!jwt)return reply(401,{error:'Sign in with Discord.'});
 const {data:{user},error}=await db.auth.getUser(jwt);
 if(error||!user)return reply(401,{error:'Session expired. Sign in again.'});
 const b=await req.json();
 const identities=user.identities?.filter(i=>i.provider==='discord')??[];
 if(identities.length!==1)return reply(403,{error:'Sign in using your Discord account.'});
 const identity=identities[0];
 const discordId=String(identity.identity_data?.sub??identity.identity_data?.provider_id??identity.id);
 if(!/^\d{17,20}$/.test(discordId))return reply(403,{error:'Cannot verify Discord identity.'});
 const {data:permissions,error:permissionError}=await db.from('cp_role_snapshot').select('member_ids,editor_ids,checked_at').eq('id',1).maybeSingle();
 if(permissionError)throw permissionError;
 const age=Date.now()-Date.parse(permissions?.checked_at??'');
 if(!permissions||!Number.isFinite(age)||age< -5000||age>3600000)return reply(503,{error:'Website permissions are temporarily unavailable. The Discord bot must be online.'});
 if(!Array.isArray(permissions.member_ids)||!permissions.member_ids.includes(discordId))return reply(403,{error:'You need the required Discord viewer role.'});
 const admin=discordId===owner || (Array.isArray(permissions.editor_ids) && permissions.editor_ids.includes(discordId));
 if(b.action==='calendar_save'){
  if(!admin)return reply(403,{error:'Activity Admin permission required.'});
  if(age>300000)return reply(503,{error:'Admin permissions must be refreshed by the online CP bot.'});
  if(!['divinity','wannabe_whales','combined'].includes(b.team)||!['weekly','annihilation'].includes(b.kind)||!validWeek(b.week)||typeof b.inactive!=='boolean'||typeof b.reason!=='string'||b.reason.length>500)return reply(400,{error:'Invalid activity calendar request.'});
  const {error}=await db.rpc('cp_set_activity_calendar',{p_teams:b.team==='combined'?['divinity','wannabe_whales']:[b.team],p_kind:b.kind,p_week:b.week,p_inactive:b.inactive,p_reason:b.reason,p_actor:discordId});if(error)throw error;
  return reply(200,{ok:true});
 }
 if(b.action==='leadership_save'){
  if(!admin)return reply(403,{error:'Activity Admin permission required.'});
  if(age>300000)return reply(503,{error:'Admin permissions must be refreshed by the online CP bot.'});
  if(typeof b.player_id!=='string'||!/^\d{1,20}$/.test(b.player_id)||!['member','leader','vice_leader'].includes(b.position))return reply(400,{error:'Invalid player or position.'});
  const {data:dash,error:de}=await db.from('cp_dashboard').select('payload').eq('id',1).maybeSingle();if(de)throw de;
  const {data:reg,error:re}=await db.from('cp_player_registry').select('team').eq('player_id',b.player_id).maybeSingle();if(re)throw re;
  const team=(dash?.payload?.players??[]).find((x:any)=>String(x.id)===b.player_id)?.team??reg?.team;
  if(!['divinity','wannabe_whales'].includes(team))return reply(400,{error:'Player is not in either organisation.'});
  const {error}=await db.rpc('cp_set_leadership',{p_id:b.player_id,p_team:team,p_position:b.position,p_admin:discordId});if(error)throw error;
  return reply(200,{ok:true});
 }
 if(b.action==='absence_save'||b.action==='absence_cancel'){
  if(!admin)return reply(403,{error:'Activity Admin permission required.'});
  if(age>300000)return reply(503,{error:'Admin permissions must be refreshed by the online CP bot before editing absences.'});
  const validUuid=(v:unknown)=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
  if(b.id!=null&&!validUuid(b.id))return reply(400,{error:'Invalid absence ID.'});
  if(b.action==='absence_cancel'){
   if(!validUuid(b.id))return reply(400,{error:'Invalid absence ID.'});
   const {data,error}=await db.from('cp_absences').update({cancelled:true,updated_by:discordId,updated_at:new Date().toISOString()}).eq('id',b.id).eq('cancelled',false).select('id').maybeSingle();
   if(error)throw error;if(!data)return reply(409,{error:'Absence already cancelled or not found.'});return reply(200,{ok:true});
  }
  if(!validDate(b.start_date)||!validDate(b.end_date)||b.end_date<b.start_date||Date.parse(b.end_date)-Date.parse(b.start_date)>365*86400000)return reply(400,{error:'Select valid dates, up to 366 calendar days inclusive.'});
  const changes={start_date:b.start_date,end_date:b.end_date,updated_by:discordId,updated_at:new Date().toISOString()};
  if(b.id){
   const {data,error}=await db.from('cp_absences').update(changes).eq('id',b.id).eq('cancelled',false).select('id').maybeSingle();if(error)throw error;if(!data)return reply(409,{error:'Absence cancelled or not found.'});return reply(200,{ok:true});
  }
  if(typeof b.player_id!=='string'||!/^\d{1,20}$/.test(b.player_id))return reply(400,{error:'Select a registered player.'});
  const {data:dash,error:de}=await db.from('cp_dashboard').select('payload').eq('id',1).maybeSingle();if(de)throw de;
  const {data:reg,error:re}=await db.from('cp_player_registry').select('team').eq('player_id',b.player_id).maybeSingle();if(re)throw re;
  const p=(dash?.payload?.players??[]).find((x:any)=>String(x.id)===b.player_id);const team=p?.team??reg?.team;
  if(!['divinity','wannabe_whales'].includes(team))return reply(400,{error:'Player is not in either organisation.'});
  const {error}=await db.from('cp_absences').insert({...changes,player_id:b.player_id,team,source:'admin',created_by:discordId});if(error)throw error;return reply(200,{ok:true});
 }
 if(b.action==='import_discord_list'||b.action==='import_discord_get'){
  if(!admin||age>300000)return reply(403,{error:'Fresh activity administrator permission required.'});
  if(!['divinity','wannabe_whales'].includes(b.team)||!validWeek(b.week)||b.week<'2026-11-30')return reply(400,{error:'Invalid organisation or reporting week.'});
  const {data:closed,error:ce}=await db.from('cp_activity_calendar').select('inactive').eq('team',b.team).eq('kind','weekly').eq('week_start',b.week).eq('inactive',true).maybeSingle();if(ce)throw ce;if(closed)return reply(409,{error:'Inactive week: screenshot import unavailable.'});
  if(b.action==='import_discord_list'){
   const {data,error}=await db.from('cp_activity_ocr_uploads').select('hash,attachment_id,created_at').eq('team',b.team).eq('week_start',b.week).order('created_at').order('hash').limit(201);if(error)throw error;
   if(data.length>200)return reply(400,{error:'Too many screenshots for one review.'});return reply(200,{items:data});
  }
  if(typeof b.hash!=='string'||! /^[a-f0-9]{64}$/.test(b.hash))return reply(400,{error:'Invalid screenshot hash.'});
  const {data,error}=await db.from('cp_activity_ocr_uploads').select('payload').eq('team',b.team).eq('week_start',b.week).eq('hash',b.hash).maybeSingle();if(error)throw error;
  if(!data)return reply(404,{error:'Screenshot not found.'});return reply(200,data.payload);
 }
 if(b.action==='import_aliases'){
  if(!admin||age>300000)return reply(403,{error:'Fresh activity administrator permission required.'});
  if(!['divinity','wannabe_whales'].includes(b.team))return reply(400,{error:'Invalid organisation.'});
  const aliases:any[]=[];for(let n=0;;n+=500){const {data,error}=await db.from('cp_player_aliases').select('alias_key,player_id').eq('team',b.team).order('alias_key').range(n,n+499);if(error)throw error;aliases.push(...data);if(data.length<500)break;}
  return reply(200,{aliases});
 }
 if(b.action==='save'||b.action==='save_annihilation'||b.action==='import_publish'){
  const kind=b.action==='save_annihilation'?'annihilation':'weekly';
  if(!admin)return reply(403,{error:'Only authorised activity admins can edit activity.'});
  if(age>300000)return reply(503,{error:'Admin permissions must be refreshed by the online CP bot before editing activity.'});
  if(!Array.isArray(b.writes)||!Array.isArray(b.deletes)||b.writes.length>1000||b.deletes.length>1000||!validWeek(b.week))return reply(400,{error:'Invalid activity request.'});
  const validId=(id:unknown)=>typeof id==='string'&&/^\d{1,20}$/.test(id);
  if(!b.writes.every((x:any)=>x&&validId(x.player_id)&&x.week_start===b.week&&Number.isSafeInteger(x.activity)&&x.activity>=0)||!b.deletes.every(validId))return reply(400,{error:'Invalid activity entry.'});
  const ids=[...b.writes.map((x:any)=>x.player_id),...b.deletes];
  if(new Set(ids).size!==ids.length||!b.expected||typeof b.expected!=='object'||Array.isArray(b.expected)||Object.keys(b.expected).length!==ids.length||!ids.every((id:string)=>Object.hasOwn(b.expected,id)&&(b.expected[id]===null||(Number.isSafeInteger(b.expected[id])&&b.expected[id]>=0))))return reply(400,{error:'Missing or invalid original scores. Reload the website before saving.'});
  if(b.action==='import_publish'&&(!['divinity','wannabe_whales'].includes(b.team)||b.deletes.length||!b.writes.length||(b.overwrite!==true&&b.writes.some((x:any)=>b.expected[x.player_id]!==null&&b.expected[x.player_id]!==x.activity))))return reply(400,{error:'Invalid import or overwrite not authorised.'});
  const {error}=await db.rpc('cp_apply_activity',{p_kind:kind,p_week:b.week,p_writes:b.writes,p_deletes:b.deletes,p_expected:b.expected,p_actor:discordId,p_source:b.action==='import_publish'?'bot':'website',p_team:b.action==='import_publish'?b.team:null});
  if(error){if(error.code==='40001')return reply(409,{error:'Scores changed since you opened the editor. Cancel, refresh and review again.'});if(error.code==='P0001')return reply(400,{error:error.message});throw error;}
  return reply(200,{ok:true});
 }
 if(b.action!=='read')return reply(400,{error:'Unknown action'});
 const {data,error:readError}=await db.from('cp_dashboard').select('payload').eq('id',1).maybeSingle();if(readError)throw readError;
 const activity=[];for(let n=0;;n+=500){const {data:part,error}=await db.from('cp_weekly_activity').select('player_id,week_start,activity').order('week_start').order('player_id').range(n,n+499);if(error)throw error;activity.push(...part);if(part.length<500)break;}
 const annihilation=[];for(let n=0;;n+=500){const {data:part,error}=await db.from('cp_annihilation_activity').select('player_id,week_start,activity').order('week_start').order('player_id').range(n,n+499);if(error)throw error;annihilation.push(...part);if(part.length<500)break;}
 const roster:any[]=[];
 for(let n=0;;n+=500){const {data:part,error}=await db.from('cp_player_registry').select('player_id,name,team,not_on_discord').order('player_id').range(n,n+499);if(error)throw error;roster.push(...part);if(part.length<500)break;}
 const original=data?.payload??{};
 const merged=new Map<string,any>();
 for(const p of roster)merged.set(String(p.player_id),{id:String(p.player_id),name:p.name,team:p.team,cp:null,last:null,history:[],not_on_discord:p.not_on_discord===true});
 for(const p of (original.players??[]))merged.set(String(p.id),{...p,id:String(p.id),not_on_discord:merged.get(String(p.id))?.not_on_discord===true});
 const absences:any[]=[];for(let n=0;;n+=500){const {data:part,error}=await db.from('cp_absences').select('id,player_id,team,start_date,end_date,source,cancelled').order('id').range(n,n+499);if(error)throw error;absences.push(...part);if(part.length<500)break;}
 const leadership:any[]=[];for(let n=0;;n+=500){const {data:part,error}=await db.from('cp_leadership').select('player_id,team,position').order('player_id').range(n,n+499);if(error)throw error;leadership.push(...part);if(part.length<500)break;}
 const calendar:any[]=[];for(let n=0;;n+=500){const {data:part,error}=await db.from('cp_activity_calendar').select('team,kind,week_start,inactive,reason').eq('inactive',true).order('week_start').order('team').order('kind').range(n,n+499);if(error)throw error;calendar.push(...part);if(part.length<500)break;}
 return reply(200,{admin,absences,leadership,calendar,payload:{...original,players:Array.from(merged.values())},activity,annihilation});
 }catch(e){console.error('Dashboard request failed',e instanceof Error?e.name:'database error');return reply(500,{error:'Dashboard request failed. Refresh before retrying.'});}
});
function validWeek(s:unknown){if(typeof s!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(s))return false;const d=new Date(s+'T00:00:00Z');return !isNaN(+d)&&d.toISOString().slice(0,10)===s&&d.getUTCDay()===1;}

function validDate(s:unknown){if(typeof s!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(s))return false;const d=new Date(s+'T00:00:00Z');return !isNaN(+d)&&d.toISOString().slice(0,10)===s;}
