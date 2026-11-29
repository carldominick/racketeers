import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
const dir=await mkdtemp(path.join(tmpdir(),'registration-access-'));
await build({entryPoints:['app/api/state/route.ts'],outfile:path.join(dir,'api.mjs'),bundle:true,platform:'node',format:'esm',plugins:[{name:'test-database',setup(build){build.onResolve({filter:/^cloudflare:workers$/},()=>({path:'mock',namespace:'mock'}));build.onLoad({filter:/.*/,namespace:'mock'},()=>({contents:'export const env = globalThis.__rackTestEnv;',loader:'js'}));}}]});
await build({entryPoints:['lib/tournament.ts'],outfile:path.join(dir,'logic.mjs'),bundle:true,platform:'node',format:'esm'});
const logic=await import(pathToFileURL(path.join(dir,'logic.mjs')));
let saved;
let rejectNextWrite=false;
let beforeNextWrite;
const hash=async pin=>Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(pin))).toString('hex');
globalThis.__rackTestEnv={DB:{prepare(sql){return {run:async()=>({}),bind(...values){return {first:async()=>saved,run:async()=>{if(sql.startsWith('UPDATE')){if(beforeNextWrite){const change=beforeNextWrite;beforeNextWrite=undefined;change();}if(rejectNextWrite){rejectNextWrite=false;return {meta:{changes:0}};}if(values[4]!==saved.revision)return {meta:{changes:0}};saved={revision:values[0],payload:values[1],updated_at:values[2]};}return {meta:{changes:1}};}};}};}}};
const api=await import(pathToFileURL(path.join(dir,'api.mjs')));
async function reset(){const state=logic.initialTournament();Object.assign(state,{status:'registration',organizerPinHash:await hash('12345678')});saved={revision:1,payload:JSON.stringify(state),updated_at:new Date().toISOString()};return state;}
const request=(body,headers={},method='POST')=>new Request('https://test/api/state',{method,headers:{'content-type':'application/json',...headers},body:JSON.stringify(body)});
const post=(body,headers)=>api.POST(request(body,headers));
const org={'x-organizer-pin':'12345678'};

test('organizers can save division order in Registration without replacing players or games',async()=>{
 const initial=await reset();
 let state=logic.addDivision(logic.addDivision(initial,'Second division'),'Third division');
 state.registrations=[{...logic.makeRegistration(state.divisions[0].id),name:'Practice player'}];
 state=logic.hydrateTournament(state);
 const match={id:'scheduled-game',divisionId:state.divisions[0].id,stage:'regular',round:1,label:'Game',
  entryAId:null,entryBId:null,sets:[{a:0,b:0,complete:false}],status:'ready',court:2,validated:false,pin:'4302',
  format:'single_31',scheduledAt:'2026-11-29T01:30:00Z'};
 saved.payload=JSON.stringify({...state,matches:[match]});
 const before=(await (await api.GET(new Request('https://test/api/state',{headers:org}))).json()).state;
 const [first,second,third]=before.divisions.map(division=>division.id);
 assert.equal(logic.moveDivision(before,first,-1),before);
 assert.equal(logic.moveDivision(before,'missing',1),before);
 const proposed=logic.moveDivision(logic.moveDivision(before,third,-1),first,1);
 const put=(draft,headers=org)=>api.PUT(request({state:draft,expectedRevision:saved.revision},headers,'PUT'));
 assert.equal((await put(proposed,{})).status,401);
 const response=await put(proposed);
 assert.equal(response.status,200);
 const result=(await response.json()).state;
 assert.deepEqual(result.divisions.map(division=>division.id),[third,first,second]);
 assert.deepEqual(result.matches,before.matches);
 assert.deepEqual(result.registrations,before.registrations);
 const publicState=(await (await api.GET(new Request('https://test/api/state'))).json()).state;
 assert.deepEqual(publicState.divisions.map(division=>division.id),[third,first,second]);

 assert.equal((await post({action:'changeTournamentPhase',phase:'live',expectedRevision:saved.revision},org)).status,200);
 const live={...result,status:'live'};
 assert.equal(logic.moveDivision(live,first,-1),live);
 assert.equal((await put({...live,divisions:[...live.divisions].reverse()})).status,423);
});

test('an ordinary private or public-shaped draft cannot implicitly delete registrations',async()=>{
 const state=await reset();
 const player={...logic.makeRegistration(state.divisions[0].id),name:'Fixture player'};
 saved.payload=JSON.stringify({...state,registrations:[player]});
 const put=(next,removedRegistrationIds)=>api.PUT(request({state:next,expectedRevision:1,removedRegistrationIds},org,'PUT'));
 const unsafe=await put({...state,tournamentName:'Changed setup'});
 assert.equal(unsafe.status,409);
 assert.match((await unsafe.json()).error,/omitted registrations/);
 assert.equal(JSON.parse(saved.payload).registrations[0].id,player.id);
 assert.equal((await put(state,[player.id])).status,200);
 assert.deepEqual(JSON.parse(saved.payload).registrations,[]);
});

test('public entries keep score and forfeit relationships without sending private roster IDs',async()=>{
 const state=await reset();
 const division={...state.divisions[0],entries:[
  {id:'entry-private-registration',name:'Alpha',players:['Alpha'],registrationIds:['private-registration'],shirtSizes:['XL']},
  {id:'entry-private-partner',name:'Beta',players:['Beta'],registrationIds:['private-partner'],shirtSizes:['M']},
 ]};
 saved.payload=JSON.stringify({...state,status:'live',divisions:[division],matches:[{id:'G1',divisionId:division.id,entryAId:division.entries[0].id,
  entryBId:division.entries[1].id,stage:'regular',round:1,label:'Game',court:null,scheduledAt:null,status:'finished',validated:true,
  sets:[{a:31,b:0,complete:true}],forfeit:{winnerId:division.entries[0].id,reason:'no_show',recordedAt:'2026-11-21'},format:'single_31',pin:'4321'}]});
 const {state:result}=await (await api.GET(new Request('https://test/api/state'))).json();
 const [first,second]=result.divisions[0].entries;
 assert.deepEqual([first.name,second.name],['Alpha','Beta']);
 assert.equal(result.matches[0].entryAId,first.id);
 assert.equal(result.matches[0].entryBId,second.id);
 assert.equal(result.matches[0].forfeit.winnerId,first.id);
 assert.doesNotMatch(JSON.stringify(result),/private-registration|private-partner|shirtSizes|"pin":"4321"/);
});

test('retrying a known reset reports its outcome without clearing later results',async()=>{
 const state=await reset();
 const division=state.divisions[0];
 const match={id:'reset-game',divisionId:division.id,entryAId:division.entries[0]?.id??'a',entryBId:division.entries[1]?.id??'b',
  stage:'regular',round:1,label:'Game',status:'finished',validated:true,court:null,scheduledAt:null,
  sets:[{a:31,b:11,complete:true}],format:'single_31',pin:'4331'};
 saved.payload=JSON.stringify({...state,matches:[match]});
 const backup=await (await api.GET(new Request('https://test/api/state?backup=1',{headers:org}))).json();
 const action={action:'resetGames',resetId:'3c3a502a-a150-40c1-8b10-2a2206040f62',expectedRevision:backup.revision,backupDigest:backup.digest,confirmation:'RESET GAMES'};
 assert.equal((await post(action,org)).status,200);
 saved.payload=JSON.stringify({...JSON.parse(saved.payload),matches:[match]});
 saved.revision++;
 const retry=await post(action,org);
 assert.equal(retry.status,200);
 const result=await retry.json();
 assert.equal(result.revision,3);
 assert.equal(result.state.matches[0].sets[0].a,31);
});

test('a reviewed reset allows a new draw while preserving umpire history in the recovery copy',async()=>{
 const initial=await reset();
 const division={...initial.divisions[0],registrationManaged:false,entries:[logic.makeEntry(0,'doubles'),logic.makeEntry(1,'doubles')]};
 const state=logic.hydrateTournament(logic.regenerateMatches({...initial,divisions:[division],managedUmpires:true}));
 const game=state.matches[0];
 const history=[{phase:'disputed',umpireId:'fictional-umpire',court:1,version:3,assignedAt:'2026-11-28T00:00:00Z',releasedAt:'2026-11-28T00:15:00Z'}];
 // Older resets cleared game state but left history that still blocks regeneration.
 saved.payload=JSON.stringify({...state,matches:state.matches.map(match=>match.id===game.id?{...match,umpireHistory:history}:match)});
 const backup=async()=>(await api.GET(new Request('https://test/api/state?backup=1',{headers:org}))).json();
 const action=(name,copy,confirmation)=>({action:name,expectedRevision:copy.revision,backupDigest:copy.digest,confirmation});
 const regenerate=copy=>post(action('regenerateBrackets',copy,'REGENERATE'),org);
 const parsed=logic.hydrateTournament(JSON.parse(saved.payload));
 const forged={...parsed,matches:parsed.matches.map(match=>match.id===game.id?{...match,resetUmpireHistoryCount:history.length}:match)};
 assert.equal((await api.PUT(request({state:forged,expectedRevision:saved.revision},org,'PUT'))).status,200);
 const before=await backup();
 assert.equal((await regenerate(before)).status,423);

 const resetResponse=await post(action('resetGames',before,'RESET GAMES'),org);
 assert.equal(resetResponse.status,200);
 const resetResult=await resetResponse.json();
 assert.deepEqual(resetResult.state.matches.find(match=>match.id===game.id).umpireHistory,history);
 const afterReset=await backup();
 assert.deepEqual(JSON.parse(afterReset.payload).matches.find(match=>match.id===game.id).umpireHistory,history);
 assert.equal((await regenerate(before)).status,409);
 const result=await regenerate(afterReset);
 assert.equal(result.status,200);
 const rebuilt=await result.json();
 assert.equal(rebuilt.state.matches.length,state.matches.length);
 assert.ok(rebuilt.state.matches.every(match=>!state.matches.some(old=>old.id===match.id)));
});

test('organizer saves protect played competitors and rules while future games adopt new defaults',async()=>{
 const state = await reset();
 const division = {...state.divisions[0], bracketFormat:'custom', stageScoring:{regular:{mode:'first_to_target',target:31,cap:31}}};
 const historical = {id:'past', divisionId:division.id, stage:'regular', round:1, label:'Played game', entryAId:'a', entryBId:'b', sets:[{a:31,b:12,complete:true}], status:'finished', court:null, validated:true, pin:'4321', format:'single_31', scheduledAt:null};
 const future = {...historical,id:'future',status:'ready',validated:false,pin:'4322',sets:[{a:0,b:0,complete:false}]};
 const draft = {...state,status:'setup',divisions:[division],matches:[historical,future]};
 saved.payload = JSON.stringify(draft);
 const put = (next, expectedRevision = 1) => api.PUT(request({state:next,expectedRevision},org,'PUT'));
 const changeSide = await put({...draft,matches:[{...historical,entryAId:'c'},future]});
 assert.equal(changeSide.status,409);
 const overwriteRule = await put({...draft,matches:[{...historical,scoring:{mode:'first_to_target',target:45,cap:45}},future]});
 assert.equal(overwriteRule.status,409);
 assert.equal(saved.revision,1);
 const changeDefault = await put({...draft,divisions:[{...division,stageScoring:{regular:{mode:'first_to_target',target:45,cap:45}}}]});
 assert.equal(changeDefault.status,200);
 const [played, ready] = logic.hydrateTournament(JSON.parse(saved.payload)).matches;
 assert.equal(played.scoring.target,31);
 assert.equal(logic.matchWinner(played),'a');
 assert.equal(ready.scoring.target,45);
});

test('the legacy scorecard waits for a provisional championship matchup to qualify',async()=>{
 const state = await reset();
 const division = {...state.divisions[0], championshipFormat:'direct_medals', manualChampionshipMatchups:false,
  entries:[{id:'a',name:'Alpha',players:['Alpha']},{id:'b',name:'Bravo',players:['Bravo']}]};
 const regular = {id:'group', divisionId:division.id, stage:'regular', round:1, label:'Group game', entryAId:'a', entryBId:'b', sets:[{a:0,b:0,complete:false}], status:'ready', court:null, validated:false, pin:'4321', format:'single_31', scheduledAt:null};
 const gold = {...regular,id:'gold',stage:'gold',label:'Final',pin:'4322'};
 const live = {...state,status:'live',divisions:[division],matches:[regular,gold]};
 saved.payload = JSON.stringify(live);
 const verify = () => post({action:'verifyMatch',pin:gold.pin},org);
 assert.equal((await verify()).status,409);
 assert.equal(saved.revision,1);
 saved.payload = JSON.stringify({...live,matches:[{...regular,validated:true,status:'finished',sets:[{a:31,b:12,complete:true}]},gold]});
 assert.equal((await verify()).status,200);
 assert.equal(saved.revision,2);
});
const create=(divisionId,extra={})=>({action:'registerPlayer',registration:{divisionId,name:'Alex',partnerName:'Sam',club:'Cebu Club',partnerClub:'Rackets',facebookProfile:'https://www.facebook.com/alex.test',phone:'09123456789',partnerFacebookProfile:'https://www.facebook.com/sam.test',partnerPhone:'+639123456780',...extra}});

test('the registration deadline closes new public entries at the Philippine cutoff and leaves existing entries editable',async t=>{
 t.mock.timers.enable({apis:['Date'],now:Date.parse('2026-11-29T00:29:59.999Z')});
 let state=await reset();
 state=logic.addDivision(state,'Second division');
 saved.payload=JSON.stringify(state);
 const put=(changes,headers=org)=>api.PUT(request({state:{...JSON.parse(saved.payload),...changes},expectedRevision:saved.revision},headers,'PUT'));
 assert.equal((await put({registrationClosesAt:'2026-11-29T08:30'},{})).status,401);
 assert.equal((await put({registrationClosesAt:'2026-02-30T08:30'})).status,400);
 assert.equal((await put({registrationClosesAt:'2026-11-29T08:30'})).status,200);
 const publicData=await (await api.GET(new Request('https://test/api/state'))).json();
 assert.equal(publicData.state.registrationClosesAt,'2026-11-29T08:30');
 assert.deepEqual(publicData.state.registrations,[]);
 const response=await post(create(state.divisions[0].id));
 assert.equal(response.status,200);
 const entry=await response.json();

 t.mock.timers.setTime(Date.parse('2026-11-29T00:30:00Z'));
 const before=structuredClone(saved);
 const closed=await post(create(state.divisions[0].id));
 assert.equal(closed.status,423);
 assert.match((await closed.json()).error,/deadline has passed/);
 assert.equal((await post({...create(state.divisions[1].id,{sourceRegistrationId:entry.registration.id,samePartner:true,secondShirt:'tournament',partnerSecondShirt:'tournament'}),pin:entry.editPin})).status,423);
 assert.deepEqual(saved,before);
 assert.equal((await post({action:'updateRegistration',registrationId:entry.registration.id,pin:entry.editPin,registration:{club:'Cebu Open'}})).status,200);
 assert.equal((await post(create(state.divisions[0].id),org)).status,200);

 assert.equal((await put({status:'live'})).status,200);
 assert.equal((await put({registrationClosesAt:''})).status,423);
 assert.equal((await put({status:'registration'})).status,200);
 assert.equal((await put({registrationClosesAt:''})).status,200);
 assert.equal((await post(create(state.divisions[0].id))).status,200);
});

test('registration deadlines validate wall time and hydrate existing tournaments without a cutoff',()=>{
 assert.equal(logic.hydrateTournament(logic.initialTournament()).registrationClosesAt,'');
 assert.equal(logic.registrationDeadlineTime('2028-02-29T23:59'),Date.parse('2028-02-29T15:59:00Z'));
 for(const invalid of ['',null,'2026-02-29T12:00','2026-11-29T24:00','2026-11-29T08:30Z']) {
  assert.equal(logic.registrationDeadlineTime(invalid),null);
 }
});

test('no-shirt second entries survive authorized lookup and edits without changing first-entry shirt records',async()=>{
 let state=await reset();state=logic.addDivision(state,'Second division');saved.payload=JSON.stringify(state);
 const response=await post(create(state.divisions[0].id,{shirtSize:'S',partnerShirtSize:'XL',secondEntry:{owner:'partner',divisionId:state.divisions[1].id,samePartner:true,secondShirt:'none',partnerSecondShirt:'none'}}));
 assert.equal(response.status,200);const result=await response.json();
 const second=result.registrations.find(r=>r.divisionId===state.divisions[1].id);
 let records=JSON.parse(saved.payload).registrations;
 assert.equal(second.secondShirt,'none');assert.equal(records.find(r=>r.id===second.partnerId).secondShirt,'none');
 const first=records.filter(r=>r.divisionId===state.divisions[0].id);assert.ok(first.every(r=>r.secondShirt===undefined));assert.deepEqual(first.map(r=>r.shirtSize),['S','XL']);
 const body={action:'updateRegistration',registrationId:second.id,pin:result.editPin,registration:{secondShirt:'none',partnerSecondShirt:'none'}};
 assert.equal((await post({...body,pin:'00000000'})).status,401);
 assert.equal((await post(body)).status,200);assert.equal((await post({...body,registration:{phone:'09111222333'}})).status,200);
 const lookup=await (await post({action:'lookupRegistration',registrationId:second.id,pin:result.editPin})).json();assert.equal(lookup.registration.secondShirt,'none');assert.equal(lookup.registration.partnerSecondShirt,'none');
 const snapshot=structuredClone(saved);assert.equal((await post({...body,registration:{secondShirt:'invalid'}})).status,400);assert.deepEqual(saved,snapshot);
 records=JSON.parse(saved.payload).registrations;assert.ok(records.filter(r=>r.divisionId===state.divisions[0].id).every(r=>r.secondShirt===undefined));
});

test('state recovery export is organizer-only, complete and digest-bound to one stored revision',async()=>{
 const state=await reset();state.registrations=[{...logic.makeRegistration(state.divisions[0].id),id:'test-registration',name:'Alex',registrationPinRecovery:'fictional-recovery'}];saved.payload=JSON.stringify(state);
 for(const headers of [{},{'x-umpire-pin':'87654321'},{'x-organizer-pin':'wrong'}])assert.equal((await api.GET(new Request('https://test/api/state?backup=1',{headers}))).status,401);
 const response=await api.GET(new Request('https://test/api/state?backup=1',{headers:org}));assert.match(response.headers.get('cache-control'),/private, no-store/);
 const backup=await response.json();assert.equal(backup.payload,saved.payload);assert.equal(backup.digest,await hash(saved.payload));assert.equal(backup.revision,1);
 const publicData=await (await api.GET(new Request('https://test/api/state'))).json();assert.equal(publicData.payload,undefined);assert.deepEqual(publicData.state.registrations,[]);
});
test('bracket replacement requires authorization, current backup, explicit confirmation and unstarted games',async()=>{
 let state=await reset();state.divisions[0].registrationManaged=false;state.divisions[0].entries=[logic.makeEntry(0,'doubles'),logic.makeEntry(1,'doubles')];state=logic.regenerateMatches(state);saved.payload=JSON.stringify(state);
 const digest=await hash(saved.payload),body={action:'regenerateBrackets',expectedRevision:1,backupDigest:digest,confirmation:'REGENERATE'};
 assert.equal((await post(body)).status,401);assert.equal((await post({...body,backupDigest:'bad'},org)).status,400);assert.equal((await post({...body,confirmation:''},org)).status,400);assert.equal((await post({...body,expectedRevision:0},org)).status,409);assert.equal(saved.revision,1);
 const beforeIds=state.matches.map(match=>match.id);assert.equal((await post(body,org)).status,200);assert.equal(saved.revision,2);assert.ok(JSON.parse(saved.payload).matches.every(match=>!beforeIds.includes(match.id)));assert.equal((await post(body,org)).status,409);
 state=JSON.parse(saved.payload);state.matches[0].sets[0].a=1;saved.payload=JSON.stringify(state);
 assert.equal((await post({...body,expectedRevision:2,backupDigest:await hash(saved.payload)},org)).status,423);
 const replaced=logic.regenerateMatches(state);assert.equal((await api.PUT(request({state:replaced,expectedRevision:2},org,'PUT'))).status,409);assert.equal(saved.revision,2);
});
test('concurrent public registration and two organizer drafts cannot overwrite a newer saved snapshot',async()=>{
 const state=await reset();const draft={...state,tournamentName:'Desk A title'};
 assert.equal((await post(create(state.divisions[0].id))).status,200);const registered=structuredClone(saved);
 const stale=await api.PUT(request({state:draft,expectedRevision:1},org,'PUT'));assert.equal(stale.status,409);assert.deepEqual(saved,registered);
 const latest=await stale.json();assert.equal(latest.state.registrations.length,2);
 const a={...latest.state,tournamentName:'Desk A title'},b={...latest.state,venue:'Desk B venue'};
 assert.equal((await api.PUT(request({state:a,expectedRevision:latest.revision},org,'PUT'))).status,200);
 assert.equal((await api.PUT(request({state:b,expectedRevision:latest.revision},org,'PUT'))).status,409);
 const final=JSON.parse(saved.payload);assert.equal(final.tournamentName,'Desk A title');assert.equal(final.registrations.length,2);assert.notEqual(final.venue,'Desk B venue');
});
test('a racing bracket save fails compare-and-swap without replacing the saved tournament',async()=>{
 await reset();const before=structuredClone(saved);rejectNextWrite=true;
 const response=await post({action:'regenerateBrackets',expectedRevision:1,backupDigest:await hash(saved.payload),confirmation:'REGENERATE'},org);
 assert.equal(response.status,409);assert.deepEqual(saved,before);
});

test('projector preferences are organizer-only, revision guarded and do not replace scores or registrations',async()=>{
 const state=await reset();state.status='live';state.umpirePinHash=await hash('87654321');saved.payload=JSON.stringify(state);
 const before=JSON.parse(saved.payload);
 const projector={...state.projector,autoAdvance:false,showScores:false,slides:state.projector.slides.map(s=>({...s,seconds:47}))};
 const body={action:'updateProjectorSettings',projector,expectedRevision:1,state:{...state,matches:[],registrations:[]}};
 assert.equal((await post(body)).status,401);assert.equal((await post(body,{'x-umpire-pin':'87654321'})).status,401);
 assert.equal((await post({...body,expectedRevision:0},org)).status,409);assert.equal(saved.revision,1);
 const result=await post(body,org);assert.equal(result.status,200);assert.equal(saved.revision,2);
 const after=JSON.parse(saved.payload);assert.deepEqual(after.matches,before.matches);assert.deepEqual(after.registrations,before.registrations);assert.deepEqual(after.divisions,before.divisions);assert.equal(after.projector.showScores,false);assert.equal(after.organizerPinHash,before.organizerPinHash);
 const safe=(await (await api.GET(new Request('https://test/api/state'))).json()).state;assert.deepEqual(safe.projector,after.projector);assert.equal(safe.organizerPinHash,undefined);assert.equal(safe.umpirePinHash,undefined);assert.deepEqual(safe.registrations,[]);
 assert.equal((await post(body,org)).status,409);assert.equal(saved.revision,2);
 assert.equal((await post({...body,projector:null,expectedRevision:2},org)).status,400);
 assert.equal((await post({...body,projector:{...projector,slides:projector.slides.map(s=>({...s,enabled:false}))},expectedRevision:2},org)).status,400);
});

test('new and duplicated divisions stay empty through regeneration and hydration',()=>{
 let state=logic.initialTournament();assert.equal(state.registrations.length,0);assert.equal(state.divisions[0].entries.length,0);
 state=logic.addDivision(state);state=logic.duplicateDivision(state,state.divisions[0].id);state=logic.hydrateTournament(logic.regenerateMatches(state));
 assert.equal(state.registrations.length,0);assert.ok(state.divisions.every(d=>d.entries.length===0));
 const stale={...state,divisions:[{...state.divisions[0],entries:[logic.makeEntry(0,'doubles',2,2)]}]};
 assert.equal(logic.hydrateTournament(stale).registrations.length,0);
});
test('clubs are required, persisted separately, and available on PIN lookup',async()=>{
 const state=await reset();const response=await post(create(state.divisions[0].id));assert.equal(response.status,200);
 const result=await response.json();assert.match(result.registration.id,/^[A-Z0-9]+$/);assert.equal(result.registration.club,'Cebu Club');assert.equal(result.registration.partnerClub,'Rackets');
 const lookup=await (await post({action:'lookupRegistration',pin:result.editPin})).json();assert.equal(lookup.registration.club,'Cebu Club');
 assert.equal((await post(create(state.divisions[0].id,{name:'Lee',partnerName:'Pat',club:undefined,partnerClub:undefined}))).status,400);
});
test('linked same-division pair entries remain distinct and require original PIN; a third is rejected',async()=>{
 const state=await reset();const first=await (await post(create(state.divisions[0].id))).json();
 const second=create(state.divisions[0].id,{sourceRegistrationId:first.registration.id,samePartner:true,secondShirt:'black',partnerSecondShirt:'tournament'});
 assert.equal((await post(second)).status,401);
 second.pin=first.editPin;const response=await post(second);assert.equal(response.status,200);
 const data=await response.json();assert.notEqual(data.registration.id,first.registration.id);assert.equal(data.registration.secondShirt,'black');
 const current=JSON.parse(saved.payload);assert.equal(current.registrations.length,4);assert.equal(current.divisions[0].entries.length,2);assert.equal(data.registration.personId,first.registration.id);
 assert.equal((await post(second)).status,409);
});
test('second entry can target another division with a different partner and organizer can use the same endpoint',async()=>{
 let state=await reset();state=logic.addDivision(state,'Another Division');saved.payload=JSON.stringify(state);
 const first=await (await post(create(state.divisions[0].id))).json();
 const second=create(state.divisions[1].id,{sourceRegistrationId:first.registration.id,samePartner:false,partnerName:'Morgan',partnerClub:'Other Club',secondShirt:'tournament'});
 const response=await post(second,org);assert.equal(response.status,200);const result=await response.json();assert.equal(result.registration.partnerName,'Morgan');
 const current=JSON.parse(saved.payload);assert.equal(current.divisions[1].entries.length,1);assert.equal(current.registrations.find(r=>r.id===result.registration.partnerId).personId,undefined);
});
test('public phase lock applies while organizer creation is allowed and invalid pairs cannot be saved',async()=>{
 const state=await reset();state.status='setup';saved.payload=JSON.stringify(state);
 assert.equal((await post(create(state.divisions[0].id))).status,423);
 assert.equal((await post(create(state.divisions[0].id),org)).status,200);
 assert.equal((await post(create(state.divisions[0].id,{partnerName:''}),org)).status,400);
});
test('umpire access is separate, required for match APIs, rotates immediately, and never grants organizer access',async()=>{
 let state=await reset();const d=state.divisions[0];d.registrationManaged=false;d.entries=[logic.makeEntry(0,'doubles'),logic.makeEntry(1,'doubles')];state=logic.regenerateMatches(state);saved.payload=JSON.stringify(state);
 const match=state.matches[0];
 assert.equal((await post({action:'verifyMatch',pin:match.pin})).status,401);
 assert.equal((await post({action:'changeUmpirePin',newPin:'87654321'})).status,401);
 assert.equal((await post({action:'changeUmpirePin',newPin:'12345678'},org)).status,400);
 assert.equal((await post({action:'changeUmpirePin',newPin:'87654321'},org)).status,200);
 assert.equal((await (await post({action:'verifyAccess',pin:'87654321'})).json()).role,'umpire');
 assert.equal((await (await post({action:'verifyAccess',pin:'12345678'})).json()).role,'organizer');
 const ump={'x-umpire-pin':'87654321'};
 const beforeStaff = await (await api.GET(new Request('https://test/api/state'))).json();
 assert.deepEqual(beforeStaff.state.matches, []);
 const staffState = await (await api.GET(new Request('https://test/api/state',{headers:ump}))).json();
 assert.ok(staffState.state.matches.some(item => item.id === match.id));
 const opened = await (await post({action:'verifyMatch',pin:match.pin},ump)).json();
 assert.equal(opened.match.id,match.id);
 assert.equal(opened.match.pin,'');
 assert.ok(Array.isArray(opened.match.sets));
 assert.equal((await api.PATCH(request({matchId:match.id,pin:match.pin,sets:[{a:1,b:0,complete:false}]},{},'PATCH'))).status,401);
 assert.equal((await api.PATCH(request({matchId:match.id,pin:match.pin,sets:[{a:1,b:0,complete:false}]},ump,'PATCH'))).status,200);
 assert.equal((await api.PUT(request({state,expectedRevision:saved.revision},ump,'PUT'))).status,401);
 const publicData=await (await api.GET(new Request('https://test/api/state',{headers:ump}))).json();assert.equal(publicData.state.umpirePinHash,undefined);assert.equal(publicData.state.organizerPinHash,undefined);assert.deepEqual(publicData.state.registrations,[]);
 assert.equal((await post({action:'changeUmpirePin',newPin:'11223344'},org)).status,200);
 assert.equal((await post({action:'verifyMatch',pin:match.pin},ump)).status,401);
 assert.equal((await api.PATCH(request({matchId:match.id,pin:match.pin},ump,'PATCH'))).status,401);
});
test.after(()=>rm(dir,{recursive:true,force:true}));

test('either original partner can take a second entry using the pair PIN',async()=>{
 let state=await reset();state=logic.addDivision(state,'Singles');state.divisions[1].mode='singles';saved.payload=JSON.stringify(state);
 const first=await (await post(create(state.divisions[0].id))).json();
 const response=await post({...create(state.divisions[1].id,{sourceRegistrationId:first.registration.partnerId,name:'Sam',partnerName:'',samePartner:false,secondShirt:'black'}),pin:first.editPin});
 assert.equal(response.status,200);const second=await response.json();assert.equal(second.registration.name,'Sam');assert.equal(second.registration.personId,first.registration.partnerId);assert.equal(second.registration.partnerId,null);
 const changed=await post({action:'updateRegistration',pin:second.editPin,registration:{club:'Updated Club'}});assert.equal(changed.status,200);assert.equal((await changed.json()).registration.secondShirt,'black');
});
test('legacy placeholder entries without registration IDs never become registration records',()=>{
 const state=logic.initialTournament();state.version=4;state.divisions[0].entries=[logic.makeEntry(0,'doubles')];
 assert.equal(logic.hydrateTournament(state).registrations.length,0);
});

test('combined entries save atomically with one PIN, a shared payment group, and selectable edits',async()=>{
 let state=await reset();state=logic.addDivision(state,'Second division');saved.payload=JSON.stringify(state);
 const response=await post(create(state.divisions[0].id,{secondEntry:{divisionId:state.divisions[1].id,samePartner:true,secondShirt:'black',partnerSecondShirt:'tournament'}}));
 assert.equal(response.status,200);const result=await response.json();assert.equal(saved.revision,2);assert.equal(result.registrations.length,2);
 const current=JSON.parse(saved.payload);assert.equal(current.registrations.length,4);assert.equal(new Set(current.registrations.map(r=>r.paymentGroupId)).size,1);
 assert.ok(current.divisions.every(d=>d.entries.length===1));
 const second=result.registrations[1];assert.equal(second.secondShirt,'black');assert.equal(second.personId,result.registration.id);
 const lookup=await (await post({action:'lookupRegistration',pin:result.editPin,registrationId:second.id})).json();assert.equal(lookup.registration.id,second.id);assert.equal(lookup.registrations.length,2);
 const edit=await post({action:'updateRegistration',pin:result.editPin,registrationId:second.id,registration:{club:'Updated'}});assert.equal(edit.status,200);assert.equal((await edit.json()).registration.club,'Updated');
 const foreign=await (await post(create(state.divisions[0].id,{name:'Other'}))).json();
 assert.equal((await post({action:'lookupRegistration',pin:result.editPin,registrationId:foreign.registration.id})).status,401);
 assert.equal((await post({action:'updateRegistration',pin:result.editPin,registrationId:foreign.registration.id,registration:{name:'Wrong'}})).status,401);
 assert.equal((await post({...create(state.divisions[0].id,{sourceRegistrationId:result.registration.id,secondShirt:'black'}),pin:result.editPin})).status,409);
 assert.equal(JSON.stringify(result).includes('registrationPinRecovery'),false);assert.equal(JSON.stringify(lookup).includes('registrationPinHash'),false);
});
test('either player can own a combined second entry and reuse the other player as their partner',async()=>{
 for(const owner of ['primary','partner']){
  let state=await reset();state=logic.addDivision(state,'Second division');saved.payload=JSON.stringify(state);
  const response=await post(create(state.divisions[0].id,{shirtSize:'S',partnerShirtSize:'XL',secondEntry:{owner,divisionId:state.divisions[1].id,samePartner:true,secondShirt:'black',partnerSecondShirt:'tournament',name:'Ignored name',facebookProfile:'https://facebook.com/ignored',phone:'09999999999',partnerName:'Ignored partner'}}));
  assert.equal(response.status,200);const result=await response.json();
  const records=JSON.parse(saved.payload).registrations;
  const primary=records.find(r=>r.id===result.registration.id), firstPartner=records.find(r=>r.id===primary.partnerId);
  const selected=owner==='partner'?firstPartner:primary, counterpart=owner==='partner'?primary:firstPartner;
  const second=result.registrations.find(r=>r.divisionId===state.divisions[1].id), secondPartner=records.find(r=>r.id===second.partnerId);
  assert.equal(saved.revision,2);assert.equal(records.length,4);assert.equal(result.registrations.length,2);
  assert.equal(second.name,selected.name);assert.equal(second.personId,selected.id);assert.equal(second.club,selected.club);assert.equal(second.facebookProfile,selected.facebookProfile);assert.equal(second.phone,selected.phone);assert.equal(second.shirtSize,selected.shirtSize);assert.equal(second.secondShirt,'black');
  assert.equal(secondPartner.name,counterpart.name);assert.equal(secondPartner.personId,counterpart.id);assert.equal(secondPartner.phone,counterpart.phone);assert.equal(secondPartner.shirtSize,counterpart.shirtSize);assert.equal(secondPartner.secondShirt,'tournament');assert.equal(secondPartner.partnerId,second.id);
  assert.equal(new Set(records.map(r=>r.paymentGroupId)).size,1);
  const lookup=await (await post({action:'lookupRegistration',pin:result.editPin,registrationId:second.id})).json();assert.equal(lookup.registration.id,second.id);assert.equal(lookup.registrations.length,2);
  assert.equal((await post({action:'updateRegistration',pin:result.editPin,registrationId:second.id,registration:{phone:'09111222333',partnerPhone:'09111222444'}})).status,200);
  const updated=JSON.parse(saved.payload).registrations;assert.equal(updated.find(r=>r.id===selected.id).phone,'09111222333');assert.equal(updated.find(r=>r.id===counterpart.id).phone,'09111222444');
  assert.equal((await post({...create(state.divisions[1].id,{sourceRegistrationId:selected.id,secondShirt:'black'}),pin:result.editPin})).status,409);
 }
});
test('Player 2 can take a second entry with a different partner without linking Player 1 to that entry',async()=>{
 let state=await reset();state=logic.addDivision(state,'Second division');saved.payload=JSON.stringify(state);
 const response=await post(create(state.divisions[0].id,{partnerShirtSize:'XL',secondEntry:{owner:'partner',divisionId:state.divisions[1].id,samePartner:false,secondShirt:'black',partnerName:'Morgan',partnerClub:'Other Club',partnerFacebookProfile:'https://facebook.com/morgan.test',partnerPhone:'09123456788',partnerShirtSize:'XS'}}));
 assert.equal(response.status,200);const result=await response.json();
 const records=JSON.parse(saved.payload).registrations, second=result.registrations.find(r=>r.divisionId===state.divisions[1].id), newPartner=records.find(r=>r.id===second.partnerId);
 assert.equal(second.name,'Sam');assert.equal(second.personId,result.registration.partnerId);assert.equal(second.shirtSize,'XL');assert.equal(second.partnerName,'Morgan');assert.equal(newPartner.personId,undefined);assert.equal(newPartner.secondShirt,undefined);assert.equal(newPartner.shirtSize,'XS');assert.equal(newPartner.phone,'09123456788');
 assert.equal(records.filter(r=>(r.personId||r.id)===result.registration.id).length,1);assert.equal(records.filter(r=>(r.personId||r.id)===result.registration.partnerId).length,2);
 assert.equal((await post({...create(state.divisions[1].id,{sourceRegistrationId:result.registration.partnerId,secondShirt:'black'}),pin:result.editPin})).status,409);
 const primarySecond=await post({...create(state.divisions[1].id,{sourceRegistrationId:result.registration.id,samePartner:false,partnerName:'Jamie',secondShirt:'black'}),pin:result.editPin});assert.equal(primarySecond.status,200);
});
test('combined second-entry owner validation and failed revision writes never save a partial registration',async()=>{
 let state=await reset();state=logic.addDivision(state,'Singles');state.divisions[1].mode='singles';saved.payload=JSON.stringify(state);
 const doubleId=state.divisions[0].id, singleId=state.divisions[1].id;
 for(const owner of ['unknown','',null,2]){
  assert.equal((await post(create(doubleId,{secondEntry:{owner,divisionId:doubleId,samePartner:true,secondShirt:'black',partnerSecondShirt:'black'}}))).status,400);
  assert.equal(saved.revision,1);assert.equal(JSON.parse(saved.payload).registrations.length,0);
 }
 assert.equal((await post(create(singleId,{secondEntry:{owner:'partner',divisionId:singleId,secondShirt:'black'}}))).status,400);assert.equal(saved.revision,1);
 const body=create(doubleId,{secondEntry:{owner:'partner',divisionId:singleId,secondShirt:'black'}});
 rejectNextWrite=true;assert.equal((await post(body)).status,409);assert.equal(saved.revision,1);assert.equal(JSON.parse(saved.payload).registrations.length,0);
 const response=await post(body);assert.equal(response.status,200);const result=await response.json();
 const second=result.registrations.find(r=>r.divisionId===singleId);assert.equal(second.name,'Sam');assert.equal(second.personId,result.registration.partnerId);assert.equal(second.partnerId,null);assert.equal(JSON.parse(saved.payload).registrations.length,3);
});
test('combined same-division entries support different partners and reject invalid second entries without saving',async()=>{
 const state=await reset(), id=state.divisions[0].id;
 for(const secondEntry of [{divisionId:'missing',secondShirt:'black'},{divisionId:id,secondShirt:'invalid'},{divisionId:id,secondShirt:'black',partnerName:''}]){
  assert.equal((await post(create(id,{secondEntry}))).status,400);assert.equal(saved.revision,1);assert.equal(JSON.parse(saved.payload).registrations.length,0);
 }
 const result=await (await post(create(id,{secondEntry:{divisionId:id,samePartner:false,partnerName:'Morgan',partnerClub:'Other Club',partnerFacebookProfile:'https://facebook.com/morgan.test',partnerPhone:'09123456788',secondShirt:'tournament'}}))).json();
 assert.equal(result.registrations.length,2);assert.equal(result.registrations[1].partnerName,'Morgan');assert.equal(result.registrations[1].partnerClub,'Other Club');assert.equal(JSON.parse(saved.payload).divisions[0].entries.length,2);
});
test('only organizers recover PINs; replacements rotate every linked entry and legacy PINs can be replaced',async()=>{
 const state=await reset(),id=state.divisions[0].id;
 const result=await (await post(create(id,{secondEntry:{divisionId:id,samePartner:true,secondShirt:'black',partnerSecondShirt:'black'}}))).json();
 const registrationId=result.registration.partnerId;
 assert.equal((await post({action:'viewRegistrationPin',registrationId})).status,401);
 assert.equal((await post({action:'replaceRegistrationPin',registrationId})).status,401);
 const shown=await post({action:'viewRegistrationPin',registrationId},org);assert.equal(shown.headers.get('cache-control'),'private, no-store');assert.equal((await shown.json()).pin,result.editPin);
 for(const headers of [{},org]){const data=await (await api.GET(new Request('https://test/api/state',{headers}))).text();assert.equal(data.includes('registrationPinRecovery'),false);assert.equal(data.includes(result.editPin),false);}
 const replacement=await (await post({action:'replaceRegistrationPin',registrationId},org)).json();assert.notEqual(replacement.pin,result.editPin);
 assert.equal((await post({action:'lookupRegistration',pin:result.editPin})).status,401);
 const lookup=await (await post({action:'lookupRegistration',pin:replacement.pin})).json();assert.equal(lookup.registrations.length,2);
 const legacy=JSON.parse(saved.payload);legacy.registrations.forEach(r=>delete r.registrationPinRecovery);saved.payload=JSON.stringify(legacy);
 assert.equal((await (await post({action:'viewRegistrationPin',registrationId},org)).json()).pin,null);
 assert.match((await (await post({action:'replaceRegistrationPin',registrationId},org)).json()).pin,/^\d{8,10}$/);
 const before=JSON.parse(saved.payload);const incoming=structuredClone(before);incoming.registrations.forEach(r=>{r.registrationPinRecovery='forged';r.registrationPinHash='forged';r.paymentGroupId='forged';});
 const savedResponse=await api.PUT(request({state:incoming,expectedRevision:saved.revision},org,'PUT'));assert.equal(savedResponse.status,200);assert.equal((await savedResponse.text()).includes('registrationPinRecovery'),false);
 assert.equal(JSON.parse(saved.payload).registrations[0].registrationPinRecovery,before.registrations[0].registrationPinRecovery);assert.equal(JSON.parse(saved.payload).registrations[0].paymentGroupId,before.registrations[0].paymentGroupId);
});

test('registration reset requires organizer, confirmation and current revision; division reset preserves other entries',async()=>{
 let state=await reset();state=logic.addDivision(state,'Keep');saved.payload=JSON.stringify(state);
 const first=await (await post(create(state.divisions[0].id,{secondEntry:{divisionId:state.divisions[1].id,samePartner:true,secondShirt:'black',partnerSecondShirt:'black'}}))).json();
 let current=JSON.parse(saved.payload);current=logic.regenerateMatches(current);saved.payload=JSON.stringify(current);
 const kept=current.registrations.filter(r=>r.divisionId===state.divisions[1].id);
 const action={action:'resetRegistrations',divisionId:state.divisions[0].id,confirmation:'RESET',expectedRevision:saved.revision};
 assert.equal((await post(action)).status,401);
 assert.equal((await post({...action,confirmation:''},org)).status,400);
 assert.equal((await post({...action,expectedRevision:0},org)).status,409);
 assert.equal((await post({...action,divisionId:'unknown'},org)).status,404);
 assert.equal((await post(action,org)).status,200);
 let next=JSON.parse(saved.payload);assert.deepEqual(next.registrations,kept);assert.equal(next.divisions[0].entries.length,0);assert.equal(next.divisions[0].name,state.divisions[0].name);assert.equal(next.matches.some(m=>m.divisionId===state.divisions[0].id),false);
 assert.deepEqual(next.divisions[1],current.divisions[1]);assert.equal((await post({action:'lookupRegistration',pin:first.editPin,registrationId:kept.find(r=>r.registrationPinHash).id})).status,200);
 assert.equal(logic.hydrateTournament(next).registrations.length,kept.length);
 assert.equal((await post({action:'resetRegistrations',confirmation:'RESET',expectedRevision:saved.revision},org)).status,200);
 next=JSON.parse(saved.payload);assert.equal(next.registrations.length,0);assert.equal(next.matches.length,0);assert.ok(next.divisions.every(d=>d.entries.length===0));assert.equal(next.organizerPinHash,current.organizerPinHash);assert.equal(next.status,current.status);
 assert.equal((await post({action:'lookupRegistration',pin:first.editPin})).status,401);
});


test('each player needs Facebook and phone contacts; old level restrictions no longer apply', async()=>{
 const state=await reset();const id=state.divisions[0].id;
 state.divisions[0].allowedDesiredLevels=['Pro'];saved.payload=JSON.stringify(state);
 for(const patch of [{club:''},{partnerClub:''},{facebookProfile:''},{phone:''},{partnerFacebookProfile:''},{partnerPhone:''},{facebookProfile:'https://facebook.com.evil.test/person'},{phone:'abc'},{facebookProfile:'javascript:alert(1)'}]) {
  assert.equal((await post(create(id,patch))).status,400);
 }
 assert.equal(JSON.parse(saved.payload).registrations.length,0);
 const response=await post(create(id));assert.equal(response.status,200);
 const result=await response.json();assert.equal(result.registration.desiredLevel,'');
 assert.equal(result.registration.partnerFacebookProfile,'https://www.facebook.com/sam.test');
 const publicResult=await (await api.GET(new Request('https://test/api/state'))).json();
 assert.doesNotMatch(JSON.stringify(publicResult),/alex.test|sam.test|09123456789/);
 const organizer=await (await api.GET(new Request('https://test/api/state',{headers:org}))).json();
 assert.equal(organizer.state.registrations[0].phone,'09123456789');
});

test('combined entries reuse same-player contacts and require separate new-partner contacts',async()=>{
 let state=await reset();state=logic.addDivision(state);saved.payload=JSON.stringify(state);
 const id=state.divisions[0].id, secondId=state.divisions[1].id;
 const same={divisionId:secondId,samePartner:true,secondShirt:'black',partnerSecondShirt:'tournament'};
 const result=await (await post(create(id,{secondEntry:same}))).json();
 let records=JSON.parse(saved.payload).registrations;
 assert.equal(records.length,4);
 assert.equal(records[0].facebookProfile,records[2].facebookProfile);
 assert.equal(records[1].phone,records[3].phone);
 const second=result.registrations.find(r=>r.divisionId===secondId);
 assert.equal((await post({action:'updateRegistration',pin:result.editPin,registrationId:second.id,registration:{phone:'+639998887777',partnerFacebookProfile:'https://facebook.com/new.sam'}})).status,200);
 records=JSON.parse(saved.payload).registrations;
 assert.equal(records[0].phone,'+639998887777');assert.equal(records[2].phone,'+639998887777');
 assert.equal(records[1].facebookProfile,'https://facebook.com/new.sam');assert.equal(records[3].facebookProfile,'https://facebook.com/new.sam');
 const different={divisionId:secondId,samePartner:false,partnerName:'Morgan',partnerClub:'Other Club',secondShirt:'tournament'};
 assert.equal((await post(create(id,{secondEntry:different}))).status,400);
 const response=await post(create(id,{secondEntry:{...different,partnerFacebookProfile:'https://facebook.com/morgan',partnerPhone:'09111222333'}}));
 assert.equal(response.status,200);const savedResult=await response.json();
 const newPartner=JSON.parse(saved.payload).registrations.find(r=>r.id===savedResult.registrations.find(r=>r.divisionId===secondId).partnerId);
 assert.equal(newPartner.facebookProfile,'https://facebook.com/morgan');assert.equal(newPartner.phone,'09111222333');
});

test('later second entries reuse saved contacts and legacy registrations can supply missing contacts',async()=>{
 const state=await reset();const id=state.divisions[0].id;
 const first=await (await post(create(id))).json();
 const request={action:'registerPlayer',pin:first.editPin,registration:{divisionId:id,name:'Alex',partnerName:'Sam',sourceRegistrationId:first.registration.id,samePartner:true,secondShirt:'black',partnerSecondShirt:'black'}};
 const different={...request,registration:{...request.registration,samePartner:false,partnerName:'New partner'}};
 assert.equal((await post(different)).status,400);
 const response=await post(request);assert.equal(response.status,200);
 assert.equal((await response.json()).registration.partnerPhone,'+639123456780');
 const current=JSON.parse(saved.payload);for(const r of current.registrations){delete r.phone;delete r.facebookProfile;}saved.payload=JSON.stringify(current);
 assert.equal((await post({action:'updateRegistration',pin:first.editPin,registration:{club:'Club'}})).status,400);
 assert.equal((await post({action:'updateRegistration',pin:first.editPin,registration:{facebookProfile:'https://facebook.com/alex',phone:'09123456789',partnerFacebookProfile:'https://facebook.com/sam',partnerPhone:'09123456780'}})).status,200);
 assert.ok(JSON.parse(saved.payload).registrations.every(r=>r.phone && r.facebookProfile));
});

test('setup stays editable during registration and setup/registration lock during live until phase is reopened',async()=>{
 let state=await reset();const id=state.divisions[0].id;
 await post(create(id));state=JSON.parse(saved.payload);
 const save=async next=>api.PUT(request({state:next,expectedRevision:saved.revision},org,'PUT'));
 state.tournamentName='Updated while registration open';state.venue='  Cebu Sports Center  ';assert.equal((await save(state)).status,200);
 assert.equal(JSON.parse(saved.payload).venue,'Cebu Sports Center');
 const publicVenue=await (await api.GET(new Request('https://test/api/state'))).json();assert.equal(publicVenue.state.venue,'Cebu Sports Center');
 state=JSON.parse(saved.payload);state.status='live';assert.equal((await save(state)).status,200);
 assert.equal((await post(create(id),org)).status,423);
 assert.equal((await post({action:'resetRegistrations',confirmation:'RESET',expectedRevision:saved.revision},org)).status,423);
 state=JSON.parse(saved.payload);
 assert.equal((await save({...state,tournamentName:'Blocked'})).status,423);
 assert.equal((await save({...state,venue:'Different venue'})).status,423);
 assert.equal((await save({...state,registrations:[]})).status,423);
 // Organizer responses omit PIN recovery, and a phase-only save must still succeed.
 const safe=await (await api.GET(new Request('https://test/api/state',{headers:org}))).json();
 assert.equal((await save({...safe.state,status:'registration'})).status,200);
 state=JSON.parse(saved.payload);state.startDate='2027-05-01';assert.equal((await save(state)).status,200);
});

test('public spectator data stays hidden before live while staff preview and live results remain available',async()=>{
 let state=await reset();await post(create(state.divisions[0].id));await post(create(state.divisions[0].id,{name:'Other',partnerName:'Player'}));
 state=logic.regenerateMatches(JSON.parse(saved.payload));state.umpirePinHash=await hash('87654321');saved.payload=JSON.stringify(state);
 const get=async headers=>(await (await api.GET(new Request('https://test/api/state',{headers}))).json()).state;
 const pre=await get({});assert.equal(pre.matches.length,0);assert.ok(pre.divisions.every(d=>d.entries.length===0));
 const staff=await get({'x-umpire-pin':'87654321'});assert.ok(staff.matches.length>0);assert.ok(staff.divisions[0].entries.length>0);assert.equal(staff.registrations.length,0);
 state.status='live';saved.payload=JSON.stringify(state);const live=await get({});assert.ok(live.matches.length>0);assert.ok(live.divisions[0].entries.length>0);
 assert.equal(logic.tournamentStartTime({startDate:'2026-10-01',dayStart:'08:30'}),Date.parse('2026-10-01T00:30:00Z'));
 assert.ok(Number.isNaN(logic.tournamentStartTime({startDate:'',dayStart:''})));
});

test('server rejects scores beyond stage rules and additions after a winning score',async()=>{
 let state=await reset();const d=state.divisions[0];d.registrationManaged=false;d.entries=[logic.makeEntry(0,'doubles'),logic.makeEntry(1,'doubles')];d.stageScoring={regular:{mode:'first_to_target',target:21,cap:21}};state=logic.regenerateMatches(state);saved.payload=JSON.stringify(state);const m=state.matches[0];
 const score=(a,b)=>api.PATCH(request({matchId:m.id,pin:m.pin,sets:[{a,b,complete:false}]},org,'PATCH'));
 assert.equal((await score(22,20)).status,400);assert.equal((await score(21,21)).status,400);assert.equal((await score(21,20)).status,200);assert.equal((await score(21,21)).status,400);assert.equal((await score(20,20)).status,200);
});

test('court occupancy starts on match access, releases per set and rejects simultaneous use',async()=>{
 const state=await reset();state.status='live';
 const match=(id,pin,format)=>({id,pin,divisionId:state.divisions[0].id,stage:'regular',round:1,label:id,entryAId:'a',entryBId:'b',sets:Array.from({length:format==='best_of_3_21'?3:1},()=>({a:0,b:0,complete:false})),status:'ready',court:1,scheduledAt:null,validated:false,format});
 state.matches=[match('first','1001','best_of_3_21'),match('second','1002','single_21')];saved.payload=JSON.stringify(state);
 const open=pin=>post({action:'verifyMatch',pin},org);
 const score=(id,pin,sets)=>api.PATCH(request({matchId:id,pin,sets},org,'PATCH'));
 const current=id=>JSON.parse(saved.payload).matches.find(m=>m.id===id);
 assert.equal((await open('1001')).status,200);assert.equal(current('first').status,'live');assert.equal(current('first').courtInUse,true);
 assert.equal((await open('1002')).status,409);
 let sets=current('first').sets;sets[0]={a:21,b:10,complete:false};assert.equal((await score('first','1001',sets)).status,200);assert.equal(current('first').courtInUse,true);
 sets[0].complete=true;assert.equal((await score('first','1001',sets)).status,200);assert.equal(current('first').courtInUse,false);
 assert.equal((await open('1002')).status,200);
 sets[1]={a:1,b:0,complete:false};assert.equal((await score('first','1001',sets)).status,409);
 assert.equal((await score('second','1002',[{a:21,b:8,complete:true}])).status,200);assert.equal(current('second').courtInUse,false);
 assert.equal((await score('first','1001',sets)).status,200);assert.equal(current('first').courtInUse,true);
 sets[1]={a:21,b:5,complete:true};assert.equal((await score('first','1001',sets)).status,200);assert.equal(current('first').courtInUse,false);
 assert.equal((await open('1001')).status,200);assert.equal(current('first').courtInUse,false);
});

test('court help is restricted to staff and an umpire can toggle only the court assigned to their match',async()=>{
 let state=await reset();state.umpirePinHash=await hash('87654321');const d=state.divisions[0];d.registrationManaged=false;d.entries=[logic.makeEntry(0,'doubles'),logic.makeEntry(1,'doubles')];state=logic.regenerateMatches(state);state.matches[0].court=1;saved.payload=JSON.stringify(state);const match=state.matches[0],ump={'x-umpire-pin':'87654321'};
 const body={action:'courtHelp',matchId:match.id,pin:match.pin,court:3,help:true};
 assert.equal((await post(body)).status,401);assert.equal((await post({...body,pin:'bad'},ump)).status,401);
 assert.equal((await post({...body,help:'yes'},ump)).status,400);
 assert.equal((await post(body,ump)).status,200);let current=JSON.parse(saved.payload);
 assert.ok(current.courtHelp[1]);assert.equal(current.courtHelp[3],undefined);assert.equal(current.staffNotifications.length,1);assert.equal(current.staffNotifications[0].kind,'help_requested');
 assert.equal((await post(body,ump)).status,200);assert.equal(JSON.parse(saved.payload).staffNotifications.length,1);
 assert.equal((await api.GET(new Request('https://test/api/state?staffUpdates=1'))).status,401);
 const publicData=await (await api.GET(new Request('https://test/api/state'))).json();assert.equal(publicData.state.courtHelp,undefined);assert.equal(publicData.state.staffNotifications,undefined);
 const staff=await (await api.GET(new Request('https://test/api/state?staffUpdates=1',{headers:ump}))).json();assert.ok(staff.courtHelp[1]);assert.deepEqual(staff.notifications,[]);
 const organizer=await (await api.GET(new Request('https://test/api/state?staffUpdates=1',{headers:org}))).json();assert.equal(organizer.notifications.length,1);
 assert.equal((await post({action:'courtHelp',court:1,help:false},org)).status,200);current=JSON.parse(saved.payload);assert.equal(current.courtHelp[1],undefined);assert.equal(current.staffNotifications.at(-1).kind,'help_cleared');
 assert.equal((await post(body,ump)).status,200);assert.equal((await post({...body,help:false},ump)).status,200);assert.equal(JSON.parse(saved.payload).courtHelp[1],undefined);
 assert.equal((await post({action:'courtHelp',court:state.courts+1,help:true},org)).status,400);
});

async function gameDayApiFixture(){
 let state=await reset();state.status='live';state.umpirePinHash=await hash('87654321');const d=state.divisions[0];d.registrationManaged=false;
 d.entries=Array.from({length:6},(_,i)=>({...logic.makeEntry(i,'doubles'),players:[`Player ${i}a`,`Player ${i}b`]}));state=logic.regenerateMatches(state);
 const base=state.matches.find(m=>m.stage==='regular');state.matches=[0,1,2].map(i=>({...base,id:`desk-${i}`,entryAId:d.entries[i*2].id,entryBId:d.entries[i*2+1].id,court:null,pin:`100${i}`,status:'ready',sets:[{a:0,b:0,complete:false}],scoring:{mode:'first_to_target',target:31,cap:31}}));
 state.gameDay={evenRotation:true,restMinutes:0,nearCapEnabled:true,nearCapPoints:5};saved.payload=JSON.stringify(state);return state;
}

test('umpire confirms the saved winning result before a court can take another game',async()=>{
 for(const format of ['single_31','best_of_3_21']){
  const state=await gameDayApiFixture(), match=state.matches[0], bestOfThree=format==='best_of_3_21';
  const target=bestOfThree?21:31;
  const sets=[{a:target,b:10,complete:true},...(bestOfThree?[{a:target,b:8,complete:true},{a:0,b:0,complete:false}]:[])];
  const unconfirmed=sets.map((set,index)=>index===(bestOfThree?1:0)?{...set,complete:false}:set);
  Object.assign(match,{format,scoring:{mode:'first_to_target',target,cap:target},sets:unconfirmed,court:1,courtInUse:true,status:'live'});
  saved.payload=JSON.stringify(state);
  const umpire={'x-umpire-pin':'87654321'};
  const patch=(body,headers=umpire)=>api.PATCH(request({matchId:match.id,pin:match.pin,...body},headers,'PATCH'));
  const complete={action:'completeGame',sets};
  const dispatch=()=>post({action:'dispatchGame',matchId:state.matches[1].id,court:1,expectedRevision:saved.revision},org);
  const stored=()=>JSON.parse(saved.payload);
  assert.equal((await patch(complete,{})).status,401);
  assert.equal((await patch({...complete,pin:'9999'})).status,401);
  assert.equal((await patch(complete)).status,409);
  assert.equal((await patch({sets,finishSeparately:true})).status,200);
  assert.equal(stored().matches[0].status,'live');
  assert.equal(logic.isMatchUsingCourt(stored().matches[0]),true);
  assert.equal(stored().matches[0].completedAt,undefined);
  assert.equal((stored().staffNotifications??[]).filter(event=>event.kind==='court_released').length,0);
  assert.equal((await dispatch()).status,409);
  assert.equal((await patch({...complete,sets:unconfirmed})).status,409);
  rejectNextWrite=true;
  assert.equal((await patch(complete)).status,409);
  assert.equal(logic.isMatchUsingCourt(stored().matches[0]),true);
  assert.equal((await patch(complete)).status,200);
  const game=stored().matches[0];
  assert.equal(game.status,'finished');assert.equal(game.validated,false);assert.equal(game.court,1);assert.equal(game.courtInUse,false);
  assert.deepEqual(game.sets,sets);assert.ok(game.completedAt);assert.equal(game.awaitingUmpireCompletion,undefined);
  assert.equal((await dispatch()).status,200);
  assert.equal((await patch(complete)).status,200);
  const released=stored().staffNotifications.filter(event=>event.kind==='court_released');
  assert.equal(released.length,1);assert.equal(released[0].gameComplete,true);assert.equal(released[0].available,true);
  assert.equal((await patch({sets:unconfirmed,finishSeparately:true})).status,409);
  assert.equal(stored().matches[1].court,1);
 }
});

test('pure-black theme persists with organizer authorization and revisions while Live setup is locked',async()=>{
 const state=await gameDayApiFixture(),before=structuredClone(state),next={...state,theme:'black'};
 const put=(value,headers=org,revision=saved.revision)=>api.PUT(request({state:value,expectedRevision:revision},headers,'PUT'));
 assert.equal((await put(next,{})).status,401);assert.equal((await put(next,{'x-umpire-pin':'87654321'})).status,401);
 assert.equal((await put(next,org,0)).status,409);assert.equal(saved.revision,1);
 assert.equal((await put(next)).status,200);const persisted=JSON.parse(saved.payload);assert.equal(persisted.theme,'black');
 assert.deepEqual(persisted.matches,before.matches);assert.deepEqual(persisted.registrations,before.registrations);
 const publicState=(await (await api.GET(new Request('https://test/api/state'))).json()).state;
 assert.equal(publicState.theme,'black');assert.equal(publicState.organizerPinHash,undefined);assert.equal(publicState.matches[0].pin,'');
 for(const theme of ['light','dark','black'])assert.equal(logic.hydrateTournament({...state,theme}).theme,theme);
 for(const theme of [undefined,null,'invalid'])assert.equal(logic.hydrateTournament({...state,theme}).theme,'light');
});

test('server captures a stage-specific best-of-three forfeit award and rejects direct award tampering',async()=>{
 let state=await gameDayApiFixture();state.divisions[0].stageScoring={regular:{mode:'first_to_target',target:15,cap:15}};
 state.matches[0].format='best_of_3_21';state.matches[0].sets=[{a:8,b:12,complete:false}];saved.payload=JSON.stringify(state);
 const match=state.matches[0];
 const response=await post({action:'forfeitGame',matchId:match.id,forfeitingEntryId:match.entryBId,points:99,expectedRevision:1},org);
 assert.equal(response.status,200);state=JSON.parse(saved.payload);assert.equal(state.matches[0].forfeit.points,15);
 assert.deepEqual(state.matches[0].sets,match.sets);assert.deepEqual(logic.matchResultSets(state.matches[0]),[{a:15,b:0,complete:true},{a:15,b:0,complete:true}]);
 const forged=structuredClone(state);forged.matches[0].forfeit.points=99;
 assert.equal((await api.PUT(request({state:forged,expectedRevision:2},org,'PUT'))).status,409);assert.equal(saved.revision,2);
 assert.equal(logic.standingsFor(state,match.divisionId).find(r=>r.entryId===match.entryAId).pointsFor,0);
 const validated=logic.validateTournamentMatch(state,match.id);
 assert.equal((await api.PUT(request({state:validated,expectedRevision:2},org,'PUT'))).status,200);
 assert.equal(logic.standingsFor(JSON.parse(saved.payload),match.divisionId).find(r=>r.entryId===match.entryAId).pointsFor,30);
 const safe=(await (await api.GET(new Request('https://test/api/state'))).json()).state;
 assert.equal(logic.matchScoreText(safe.matches[0]),'Forfeit · 15 – 0 / 15 – 0');assert.equal(safe.matches[0].pin,'');
});

test('holds and forfeits are organizer-only, revision guarded and hide organizer notes publicly',async()=>{
 const state=await gameDayApiFixture(),match=state.matches[0],body={action:'holdGame',matchId:match.id,reason:'Private organizer note',expectedRevision:1};
 for(const action of ['holdGame','resumeGame','forfeitGame','clearForfeit']){
  assert.equal((await post({...body,action})).status,401);assert.equal((await post({...body,action},{'x-umpire-pin':'87654321'})).status,401);
 }
 assert.equal((await post({...body,expectedRevision:0},org)).status,409);assert.equal((await post(body,org)).status,200);
 const held=JSON.parse(saved.payload);assert.equal(held.matches[0].hold.reason,'Private organizer note');assert.equal(saved.revision,2);
 const safe=(await (await api.GET(new Request('https://test/api/state'))).json()).state;assert.equal(safe.matches[0].hold.reason,'');assert.equal(safe.matches[0].pin,'');assert.deepEqual(safe.registrations,[]);
 assert.equal((await post({action:'dispatchGame',matchId:match.id,court:1,expectedRevision:2},org)).status,409);
 assert.equal((await post({action:'resumeGame',matchId:match.id,expectedRevision:1},org)).status,409);assert.equal(saved.revision,2);
 assert.equal((await post({action:'resumeGame',matchId:match.id,expectedRevision:2},org)).status,200);
 assert.equal((await post({action:'forfeitGame',matchId:match.id,forfeitingEntryId:'unknown',expectedRevision:3},org)).status,409);assert.equal(saved.revision,3);
 assert.equal((await post({action:'forfeitGame',matchId:match.id,forfeitingEntryId:match.entryAId,expectedRevision:3},org)).status,200);
 const result=JSON.parse(saved.payload);assert.equal(logic.matchWinner(result.matches[0]),match.entryBId);assert.deepEqual(result.matches[0].sets,match.sets);assert.deepEqual(result.registrations,state.registrations);
});

test('an open or stale umpire cannot score a held or forfeited game and organizer score saves are locked too',async()=>{
 const state=await gameDayApiFixture(),match=state.matches[0],ump={'x-umpire-pin':'87654321'};
 const patch=()=>api.PATCH(request({matchId:match.id,pin:match.pin,sets:[{a:1,b:0,complete:false}]},ump,'PATCH'));
 for(const action of ['holdGame','forfeitGame']){
  if(action==='forfeitGame') assert.equal((await post({action:'resumeGame',matchId:match.id,expectedRevision:saved.revision},org)).status,200);
  assert.equal((await post({action,matchId:match.id,forfeitingEntryId:match.entryAId,expectedRevision:saved.revision},org)).status,200);
  const before=JSON.parse(saved.payload),revision=saved.revision;
  assert.equal((await post({action:'verifyMatch',pin:match.pin},ump)).status,409);assert.equal((await patch()).status,409);
  const forged={...before,matches:before.matches.map(m=>m.id===match.id?{...m,sets:[{a:2,b:0,complete:false}]}:m)};
  assert.equal((await api.PUT(request({state:forged,expectedRevision:revision},org,'PUT'))).status,409);assert.equal(saved.revision,revision);
 }
 const before=JSON.parse(saved.payload);const validated=logic.validateTournamentMatch(before,match.id);
 assert.equal((await api.PUT(request({state:validated,expectedRevision:saved.revision},org,'PUT'))).status,200);
 assert.equal((await post({action:'clearForfeit',matchId:match.id,expectedRevision:saved.revision},org)).status,409);
 const unvalidated=logic.unvalidateTournamentMatch(JSON.parse(saved.payload),match.id);
 assert.equal((await api.PUT(request({state:unvalidated,expectedRevision:saved.revision},org,'PUT'))).status,200);
 assert.equal((await post({action:'clearForfeit',matchId:match.id,expectedRevision:saved.revision},org)).status,200);
 assert.equal((await patch()).status,200);
});

test('concurrent court dispatch and hold cannot both succeed and stale actions preserve newer scores',async()=>{
 const state=await gameDayApiFixture(),match=state.matches[0];
 const replies=await Promise.all(['holdGame','dispatchGame'].map(action=>post({action,matchId:match.id,court:1,expectedRevision:1},org)));
 assert.deepEqual(replies.map(r=>r.status).sort(),[200,409]);assert.equal(saved.revision,2);
 const after=JSON.parse(saved.payload);assert.equal(Boolean(after.matches[0].hold),!Boolean(after.matches[0].dispatchedAt));
 await gameDayApiFixture();const score=await api.PATCH(request({matchId:match.id,pin:match.pin,sets:[{a:3,b:2,complete:false}]},org,'PATCH'));assert.equal(score.status,200);
 assert.equal((await post({action:'forfeitGame',matchId:match.id,forfeitingEntryId:match.entryAId,expectedRevision:1},org)).status,409);
 assert.equal(JSON.parse(saved.payload).matches[0].sets[0].a,3);assert.equal(JSON.parse(saved.payload).matches[0].forfeit,undefined);
 assert.equal((await post({action:'holdGame',matchId:match.id,expectedRevision:2},org)).status,409);
});

test('simultaneous no-show and umpire saves use compare-and-swap and failed actions can be retried',async()=>{
 let state=await gameDayApiFixture();const match=state.matches[0];
 const result=await Promise.all([
  post({action:'forfeitGame',matchId:match.id,forfeitingEntryId:match.entryAId,expectedRevision:1},org),
  api.PATCH(request({matchId:match.id,pin:match.pin,sets:[{a:1,b:0,complete:false}]},{'x-umpire-pin':'87654321'},'PATCH'))
 ]);
 assert.deepEqual(result.map(r=>r.status).sort(),[200,409]);assert.equal(saved.revision,2);
 const current=JSON.parse(saved.payload).matches[0];assert.equal(current.sets[0].a,current.forfeit?0:1);
 state=await gameDayApiFixture();const before=saved.payload;
 const body={action:'holdGame',matchId:state.matches[0].id,reason:'Waiting for partner',expectedRevision:1};rejectNextWrite=true;
 assert.equal((await post(body,org)).status,409);assert.equal(saved.payload,before);assert.equal(saved.revision,1);
 assert.equal((await post(body,org)).status,200);assert.equal(JSON.parse(saved.payload).matches[0].hold.reason,body.reason);
});
test('game-day dispatch is organizer-only and atomically reserves courts without changing scores or PINs',async()=>{
 const state=await gameDayApiFixture();const body={action:'dispatchGame',matchId:state.matches[0].id,court:1,expectedRevision:1};
 assert.equal((await post(body)).status,401);assert.equal((await post(body,{'x-umpire-pin':'87654321'})).status,401);
 assert.equal((await post({...body,expectedRevision:0},org)).status,409);
 const assigned=await post(body,org);assert.equal(assigned.status,200);let current=(await assigned.json()).state;
 assert.equal(current.matches[0].court,1);assert.ok(current.matches[0].dispatchedAt);assert.equal(current.matches[0].courtInUse,false);assert.equal(current.matches[0].status,'ready');assert.equal(current.matches[0].pin,'1000');assert.deepEqual(current.matches[0].sets,state.matches[0].sets);
 assert.equal((await post({...body,matchId:state.matches[1].id,expectedRevision:saved.revision},org)).status,409);
 // A scheduled game cannot take a court reserved through the new dispatch action.
 current.matches[1].court=1;saved.payload=JSON.stringify(current);
 assert.equal((await post({action:'verifyMatch',pin:current.matches[1].pin},org)).status,409);
 assert.equal((await api.PATCH(request({matchId:current.matches[1].id,pin:current.matches[1].pin,sets:[{a:1,b:0,complete:false}]},org,'PATCH'))).status,409);
 const conflict=await api.PUT(request({state:{...current,matches:current.matches.map((m,i)=>i===1?{...m,status:'live',courtInUse:true}:m)},expectedRevision:saved.revision},org,'PUT'));assert.equal(conflict.status,409);const conflictData=await conflict.json();assert.equal(conflictData.conflictMatchId,current.matches[1].id);assert.equal(conflictData.revision,saved.revision);assert.deepEqual(conflictData.state.matches,current.matches);
 assert.equal((await post({action:'releaseGameCourt',matchId:current.matches[0].id,expectedRevision:saved.revision},org)).status,200);
 const released=JSON.parse(saved.payload).matches[0];assert.equal(released.court,null);assert.equal(released.dispatchedAt,undefined);assert.equal(released.pin,'1000');
});
test('two organizers assigning from the same revision cannot both reserve the same court',async()=>{
 const state=await gameDayApiFixture();const replies=await Promise.all(state.matches.slice(0,2).map(m=>post({action:'dispatchGame',matchId:m.id,court:1,expectedRevision:1},org)));
 assert.deepEqual(replies.map(r=>r.status).sort(),[200,409]);assert.equal(JSON.parse(saved.payload).matches.filter(m=>m.dispatchedAt&&m.court===1).length,1);
});
test('a saved live queue selection guards dispatch without undoing existing reservations',async()=>{
 const initial=await gameDayApiFixture();
 initial.matches[0].scheduledAt='2026-11-28T16:00:00.000Z';
 initial.matches[1].scheduledAt='2026-11-28T15:59:00.000Z';
 saved.payload=JSON.stringify(initial);
 const get=async()=>(await (await api.GET(new Request('https://test/api/state',{headers:org}))).json()).state;
 const before=await get();
 const queue={divisionIds:[before.divisions[0].id],schedule:'2026-11-29'};
 const put=(state,expectedRevision,headers=org)=>api.PUT(request({state,expectedRevision},headers,'PUT'));
 const scope={...before,gameDay:{...before.gameDay,queue}};
 assert.equal((await put(scope,1,{})).status,401);
 assert.equal((await put(scope,0)).status,409);
 assert.equal((await put(scope,1)).status,200);
 assert.deepEqual((await get()).gameDay.queue,queue);
 const dispatch=(index,expectedRevision=saved.revision)=>post({action:'dispatchGame',matchId:initial.matches[index].id,court:1,expectedRevision},org);
 assert.equal((await dispatch(1,1)).status,409);
 const rejected=await dispatch(1);assert.equal(rejected.status,409);
 assert.match((await rejected.json()).error,/outside the current queue selection/);
 assert.equal(saved.revision,2);
 assert.equal((await dispatch(0)).status,200);
 const assigned=await get();
 const bracketKey=`${before.divisions[0].id}:0`;
 assert.deepEqual(assigned.gameDay.bracketCourts,{[bracketKey]:1});
 const paused={...assigned,gameDay:{...assigned.gameDay,queue:{divisionIds:[]},bracketCourts:{[bracketKey]:2}}};
 assert.equal((await put(paused,saved.revision)).status,200);
 const updated=await get();
 assert.deepEqual(updated.gameDay.queue.divisionIds,[]);
 assert.deepEqual(updated.gameDay.bracketCourts,assigned.gameDay.bracketCourts);
 assert.deepEqual(updated.matches,assigned.matches);
 const publicState=(await (await api.GET(new Request('https://test/api/state'))).json()).state;
 assert.equal(publicState.gameDay.bracketCourts,undefined);
 assert.equal((await post({action:'verifyMatch',pin:assigned.matches[0].pin},org)).status,200);
});
test('near-cap operations settings remain editable live and alerts persist once without leaking PINs publicly',async()=>{
 let state=await gameDayApiFixture();state.matches[0]={...state.matches[0],status:'live',court:1,courtInUse:true};saved.payload=JSON.stringify(state);
 const put=next=>api.PUT(request({state:next,expectedRevision:saved.revision},org,'PUT'));
 assert.equal((await put({...state,gameDay:{...state.gameDay,nearCapPoints:3}})).status,200);
 state=JSON.parse(saved.payload);assert.equal(state.gameDay.nearCapPoints,3);
 assert.equal((await put({...state,courts:state.courts+1})).status,423);
 const score=a=>api.PATCH(request({matchId:state.matches[0].id,pin:state.matches[0].pin,sets:[{a,b:20,complete:false}]},org,'PATCH'));
 assert.equal((await score(27)).status,200);assert.equal((JSON.parse(saved.payload).staffNotifications??[]).length,0);
 assert.equal((await score(28)).status,200);let current=JSON.parse(saved.payload);assert.equal(current.staffNotifications.length,1);assert.equal(current.staffNotifications[0].kind,'near_cap');assert.equal(current.staffNotifications[0].pointsRemaining,3);assert.ok(current.staffNotifications[0].nextMatchLabel.includes('Game 2'));
 assert.equal((await score(29)).status,200);assert.equal(JSON.parse(saved.payload).staffNotifications.length,1);
 const publicState=(await (await api.GET(new Request('https://test/api/state'))).json()).state;assert.equal(publicState.gameDay.nearCapPoints,3);assert.equal(publicState.staffNotifications,undefined);assert.ok(publicState.matches.every(m=>!m.pin));
});

test('live tie-break edits preserve running scores and games assigned during a concurrent save',async()=>{
 const original=await gameDayApiFixture();
 const division=original.divisions[0];
 const expectedScoring=logic.scoringRule(division.groupMatchFormat);
 const scoring={mode:'capped_win_by_two',target:25,cap:30};
 original.matches[0]={...original.matches[0],status:'live',court:1,courtInUse:true,sets:[{a:12,b:9,complete:false}]};
 saved.payload=JSON.stringify(original);
 const action={action:'updateLiveStageScoring',divisionId:division.id,stage:'regular',scoring,expectedScoring};
 assert.equal((await post(action)).status,401);
 assert.equal((await post({...action,stage:'invalid'},org)).status,400);
 assert.equal((await post({...action,scoring:{...scoring,cap:24}},org)).status,400);
 assert.equal(saved.revision,1);
 beforeNextWrite=()=>{
  const live=JSON.parse(saved.payload);
  live.matches[0].sets[0].a=13;
  Object.assign(live.matches[1],{court:2,dispatchedAt:'2026-11-29T00:00:00Z'});
  saved={...saved,revision:2,payload:JSON.stringify(live)};
 };
 const response=await post(action,org);
 assert.equal(response.status,200);
 const {state,revision}=await response.json();
 assert.equal(revision,3);
 assert.equal(state.status,'live');
 assert.deepEqual(state.divisions[0].stageScoring.regular,scoring);
 assert.equal(state.matches[0].sets[0].a,13);
 assert.equal(state.matches[1].court,2);
 assert.equal(state.matches[0].scoring.target,31);
 assert.equal(state.matches[1].scoring.target,31);
 assert.deepEqual(state.matches[2].scoring,scoring);
 assert.equal(logic.hydrateTournament(JSON.parse(saved.payload)).matches[1].scoring.target,31);
 assert.equal((await post(action,org)).status,200);
 assert.equal(saved.revision,3);
 assert.equal((await post({...action,scoring:{...scoring,target:26}},org)).status,409);
 assert.equal((await post({action:'changeTournamentPhase',phase:'completed',expectedRevision:3},org)).status,200);
 assert.equal((await post({...action,scoring:{...scoring,target:26},expectedScoring:scoring},org)).status,423);
});

test('completion alerts are durable, distinguish sets from games, and cannot be forged or removed by an organizer state save',async()=>{
 let state=await reset();state.status='live';const d=state.divisions[0];d.registrationManaged=false;d.entries=[logic.makeEntry(0,'doubles'),logic.makeEntry(1,'doubles')];state=logic.regenerateMatches(state);const match=state.matches[0];Object.assign(match,{court:1,courtInUse:true,status:'live',format:'best_of_3_21',scoring:{mode:'first_to_target',target:21,cap:21},sets:[{a:21,b:10,complete:false},{a:0,b:0,complete:false},{a:0,b:0,complete:false}]});saved.payload=JSON.stringify(state);
 const patch=sets=>api.PATCH(request({matchId:match.id,pin:match.pin,sets},org,'PATCH'));
 const set1=[{a:21,b:10,complete:true},{a:0,b:0,complete:false},{a:0,b:0,complete:false}];assert.equal((await patch(set1)).status,200);
 let current=JSON.parse(saved.payload);assert.equal(current.staffNotifications.length,1);assert.equal(current.staffNotifications[0].gameComplete,false);assert.equal(current.staffNotifications[0].available,true);assert.equal(current.staffNotifications[0].setNumber,1);
 assert.equal((await patch(set1)).status,200);assert.equal(JSON.parse(saved.payload).staffNotifications.length,1);
 assert.equal((await patch([{...set1[0]},{a:21,b:8,complete:false},{a:0,b:0,complete:false}])).status,200);
 assert.equal((await patch([{...set1[0]},{a:21,b:8,complete:true},{a:0,b:0,complete:false}])).status,200);
 current=JSON.parse(saved.payload);const completions=current.staffNotifications.filter(n=>n.kind==='court_released');assert.equal(completions.length,2);assert.equal(completions[1].gameComplete,true);assert.equal(current.staffNotifications.filter(n=>n.kind==='near_cap').length,1);
 assert.equal((await post({action:'courtHelp',court:1,help:true},org)).status,200);current=JSON.parse(saved.payload);
 const forged={...current,courtHelp:{},staffNotifications:[{id:'fake',kind:'help_requested',court:4}]};
 const put=await api.PUT(request({state:forged,expectedRevision:saved.revision},org,'PUT'));assert.equal(put.status,200);
 const after=JSON.parse(saved.payload);assert.deepEqual(after.courtHelp,current.courtHelp);assert.deepEqual(after.staffNotifications,current.staffNotifications);
 const updates=await (await api.GET(new Request('https://test/api/state?staffUpdates=1',{headers:org}))).json();assert.deepEqual(updates.notifications,current.staffNotifications);
});

test('organizer set completion generates the same alert and refresh, reset, and court assignment do not duplicate it',async()=>{
 let state=await reset();const d=state.divisions[0];d.registrationManaged=false;d.entries=[logic.makeEntry(0,'doubles'),logic.makeEntry(1,'doubles')];state=logic.regenerateMatches(state);const match=state.matches[0];Object.assign(match,{court:1,courtInUse:true,status:'live',format:'single_21',scoring:{mode:'first_to_target',target:21,cap:21},sets:[{a:21,b:9,complete:false}]});saved.payload=JSON.stringify(state);
 const put=state=>api.PUT(request({state,expectedRevision:saved.revision},org,'PUT'));
 assert.equal((await put({...state,matches:state.matches.map(m=>m.id===match.id?logic.completeMatchSet(m,0):m)})).status,200);
 let current=JSON.parse(saved.payload);assert.equal(current.staffNotifications.length,1);assert.equal(current.staffNotifications[0].gameComplete,true);
 assert.equal((await put(current)).status,200);assert.equal(JSON.parse(saved.payload).staffNotifications.length,1);
 current=JSON.parse(saved.payload);current.matches[0]={...current.matches[0],court:2,courtInUse:false,status:'ready',sets:[{a:0,b:0,complete:false}]};
 assert.equal((await put(current)).status,200);assert.equal(JSON.parse(saved.payload).staffNotifications.length,1);
});
