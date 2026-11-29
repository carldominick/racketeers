import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {mkdtemp,rm,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
const dir=await mkdtemp(path.join(tmpdir(),'organizer-demo-'));
for(const file of ['demo-runtime','demo-access','client-request','umpire-auth','tournament'])await build({entryPoints:[`lib/${file}.ts`],outfile:path.join(dir,`${file}.mjs`),bundle:true,platform:'node',format:'esm'});
const {createDemoRuntime}=await import(pathToFileURL(path.join(dir,'demo-runtime.mjs')));
const {authorizeDemo}=await import(pathToFileURL(path.join(dir,'demo-access.mjs')));
const {apiFetch,installDemoTransport}=await import(pathToFileURL(path.join(dir,'client-request.mjs')));
const {issueUmpirePin,identifyUmpire}=await import(pathToFileURL(path.join(dir,'umpire-auth.mjs')));
const {moveDivision,registrationDeadlineTime}=await import(pathToFileURL(path.join(dir,'tournament.mjs')));
const {matchWinner,matchResultSets,standingsFor}=await import(pathToFileURL(path.join(dir,'tournament.mjs')));
const receipts=await Promise.all(['demo-receipt.png','demo-receipt-2.png','demo-receipt-3.png'].map(async file=>new Uint8Array(await readFile(`public/${file}`))));
const [png]=receipts;
const org={'x-organizer-pin':'98765432'};
const request=(runtime,path='/api/state',method='GET',body,headers=org)=>runtime.send(path,{method,headers:{...headers,...(body&&!(body instanceof Uint8Array)?{'content-type':'application/json'}:{})},...(body?{body:body instanceof Uint8Array?body:JSON.stringify(body)}:{})});
const snapshot=async runtime=>(await request(runtime)).json();
const courtEvents=async runtime=>(await (await request(runtime,'/api/state?staffUpdates=1')).json()).notifications;
test('personal PIN allocation retries a collision and authentication stays inside the tournament scope',async()=>{
 const secret='disposable-umpire-test-secret-do-not-reuse';
 const directory={scope:'first-tournament',members:[]};
 const issued=await issueUmpirePin(directory,secret,()=> '043127');
 const {pin,...credentials}=issued;
 directory.members.push({id:'rosa',name:'Rosa Villanueva',...credentials});
 const candidates=['043127','804651'];
 const second=await issueUmpirePin(directory,secret,()=>candidates.shift());
 assert.equal(second.pin,'804651');assert.notEqual(second.pinKey,issued.pinKey);
 assert.equal((await identifyUmpire(directory,pin,secret)).id,'rosa');
 assert.equal(await identifyUmpire({...directory,scope:'second-tournament'},pin,secret),null);
 assert.equal(await identifyUmpire({...directory,members:[{...directory.members[0],inactive:true}]},pin,secret),null);
});
test('demo entry grants only the current organizer and reads no live payload into its response',async()=>{
 const digest=Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode('45678901'))).toString('hex');
 let writes=0;const env={DB:{prepare(){return {bind(){return {first:async()=>({payload:JSON.stringify({organizerPinHash:digest,registrations:[{name:'private fixture'}]})}),run:async()=>{writes++;}};},run:async()=>{writes++;}};}}};
 for(const headers of [{},{'x-organizer-pin':'98765432'},{'x-umpire-pin':'45678901'},{'x-registration-pin':'45678901'}])assert.equal((await authorizeDemo(new Request('https://example/api/demo',{method:'POST',headers}),env)).status,401);
 const response=await authorizeDemo(new Request('https://example/api/demo',{method:'POST',headers:{'x-organizer-pin':'45678901'}}),env);assert.equal(response.status,200);assert.equal(response.headers.get('cache-control'),'private, no-store');
 const grant=await response.json();assert.equal(grant.authorized,true);assert.ok(grant.expiresAt>Date.now());assert.deepEqual(Object.keys(grant).sort(),['authorized','expiresAt']);assert.equal(writes,0);
});
test('demo uses real registration/CAS handlers in independent memory sessions with no network fallback',async()=>{
 const a=await createDemoRuntime(Date.now()+60000,receipts),b=await createDemoRuntime(Date.now()+60000,receipts);
 const native=globalThis.fetch;globalThis.fetch=()=>{throw new Error('Network escape');};
 try {
  const before=await snapshot(a);
  const body={action:'registerPlayer',registration:{divisionId:before.state.divisions[0].id,name:'Tomas Castillo',partnerName:'Lucia Velasco',club:'Shore Club',partnerClub:'Shore Club',facebookProfile:'https://facebook.com/tomas.demo',partnerFacebookProfile:'https://facebook.com/lucia.demo',phone:'09123456789',partnerPhone:'09123456780',shirtSize:'M',partnerShirtSize:'S'}};
  const initialCount=before.state.registrations.length;
  const created=await request(a,'/api/state','POST',body);assert.equal(created.status,200);assert.equal((await snapshot(a)).state.registrations.length,initialCount+2);assert.equal((await snapshot(b)).state.registrations.length,initialCount);
  const current=await snapshot(a);const proposed={...current.state,tournamentName:'Practice edit'};
  assert.equal((await request(a,'/api/state','PUT',{state:proposed,expectedRevision:current.revision})).status,200);
  assert.equal((await request(a,'/api/state','PUT',{state:proposed,expectedRevision:current.revision})).status,409);
  assert.equal((await request(a,'/api/unknown','POST',{})).status,404);
 }finally{globalThis.fetch=native;a.close();b.close();}
});
test('the default demo offers a multi-division draw, a twelve-court view and staffed umpire sign-in',async()=>{
 const runtime=await createDemoRuntime(Date.now()+60000,receipts);
 const other=await createDemoRuntime(Date.now()+60000,receipts);
 try {
  const before=await snapshot(runtime);
  const {state}=before;
  assert.equal(state.status,'registration');
  assert.equal(state.managedUmpires,true);
  assert.equal(state.divisions.length,5);
  for(const division of state.divisions){
   assert.ok(state.matches.some(match=>match.divisionId===division.id&&match.stage==='regular'&&match.scheduledAt));
   assert.ok(Number(division.registrationPricing.entry)>0);
  }
  assert.ok(registrationDeadlineTime(state.registrationClosesAt)>Date.now());
  const courts=await (await request(runtime,'/api/courts','GET',undefined,{})).json();
  assert.equal(courts.courts.length,12);
  assert.doesNotMatch(JSON.stringify(courts),/"registrations"|umpireDirectory|pinHash|phone/i);
  const [first,second]=runtime.umpireSeats;
  assert.notEqual(first.pin,second.pin);
  const headers={'x-demo-umpire-seat':'first'};
  assert.equal((await request(runtime,'/api/umpires','POST',{action:'login',pin:first.pin},headers)).status,200);
  const staff=await (await request(runtime,'/api/umpires','GET',undefined,headers)).json();
  assert.equal(staff.name,first.name);
  assert.equal(staff.court,first.court);
  assert.equal((await (await request(other,'/api/umpires','GET',undefined,headers)).json()).authenticated,false);

  const current=await snapshot(runtime);
  const ids=current.state.divisions.map(division=>division.id);
  const moved=moveDivision(current.state,ids[1],-1);
  assert.equal((await request(runtime,'/api/state','PUT',{state:moved,expectedRevision:current.revision})).status,200);
  assert.deepEqual((await snapshot(runtime)).state.divisions.map(division=>division.id),[ids[1],ids[0],...ids.slice(2)]);
  assert.deepEqual((await snapshot(other)).state.divisions.map(division=>division.id),ids);
 }finally{runtime.close();other.close();}
});
test('demo receipts have three seeded photos, enforce four slots, and invalidate reviewed details',async()=>{
 const runtime=await createDemoRuntime(Date.now()+60000,receipts);
 try {
  const base='/api/payment-proof?registrationId=DEMO-PLAYER-1';
  const meta=await(await request(runtime,base+'&metadata=1')).json();assert.equal(meta.photos.length,3);
  const record=await(await request(runtime,'/api/payment-details?registrationId=DEMO-PLAYER-1')).json();
  const saved=await request(runtime,'/api/payment-details?registrationId=DEMO-PLAYER-1','POST',{details:{amount:'1250.00',reference:'000123',provider:'Demo',date:'2026-11-07'},expectedRevision:record.revision,proofVersion:record.proofVersion});assert.equal(saved.status,200);
  assert.equal((await request(runtime,base+'&slot=4','POST',png,{...org,'content-type':'image/png'})).status,200);
  assert.equal((await request(runtime,base+'&slot=5','POST',png,{...org,'content-type':'image/png'})).status,400);
  assert.equal((await request(runtime,base,'GET',undefined,{})).status,401);
  const changed=await(await request(runtime,'/api/payment-details?registrationId=DEMO-PLAYER-1')).json();assert.equal(changed.stale,true);
  assert.ok((await snapshot(runtime)).state.registrations.every(p=>!p.paid));
  const links=await(await request(runtime,'/api/payment-proof?export-links=1','POST',{registrationIds:['DEMO-PLAYER-1']})).json();assert.match(links.links['DEMO-PLAYER-1'],/^blob:/);
  const {photos}=await (await request(runtime,base+'&metadata=1')).json();
  const confirm=async(index,amount,reference)=>{
   const photo=photos[index];
   const response=await request(runtime,'/api/state','POST',{
    action:'confirmReceiptTransfer',registrationId:'DEMO-PLAYER-1',expectedRevision:(await snapshot(runtime)).revision,
    slot:photo.slot,proofVersion:photo.proofVersion,
    details:{amount,reference,provider:'GCash',date:'2026-11-16',transferStatus:'completed'},
    allocations:[{scope:'DEMO-PLAYER-1/DEMO-PLAYER-2',cents:Number(amount)*100}],
   });
   const result=await response.json();
   assert.equal(response.status,200,JSON.stringify(result));
   return result.state;
  };
 const partial=await confirm(0,'1250.00','001234567890');
  assert.equal(partial.paymentTransfers[0].allocations[0].due,190000);
  assert.equal(partial.registrations[0].paid,false);
 const paid=await confirm(1,'650.00','009876543210');
  assert.equal(paid.paymentTransfers.length,2);
  assert.ok(paid.registrations.slice(0,2).every(player=>player.paid));
 }finally{runtime.close();}
});
test('expired and closed demos deny mutations; the demo document never falls through to live fetch',async()=>{
 const expired=await createDemoRuntime(Date.now()-1);assert.equal((await request(expired)).status,401);expired.close();
 const runtime=await createDemoRuntime(Date.now()+60000);runtime.close();assert.equal((await request(runtime,'/api/state','PUT',{})).status,401);
 const oldWindow=globalThis.window,oldFetch=globalThis.fetch;let liveCalls=0;
 globalThis.window={location:{pathname:'/demo'}};globalThis.fetch=async()=>{liveCalls++;return Response.json({});};
 try {
  assert.equal((await apiFetch('/api/state',{method:'PUT'})).status,401);
  const fresh=await createDemoRuntime(Date.now()+60000);const stop=installDemoTransport(fresh);assert.equal((await apiFetch('/api/state',{headers:org})).status,200);stop();
  assert.equal((await apiFetch('/api/state')).status,401);assert.equal(liveCalls,0);
  globalThis.window.location.pathname='/';assert.throws(()=>installDemoTransport(fresh),/demo page/);
 }finally{globalThis.window=oldWindow;globalThis.fetch=oldFetch;}
});

test('demo runs staffed dispatch, player verification, correction, handoff, finalization, and detached rulings in the shared runtime',async()=>{
 const demo=await createDemoRuntime(Date.now()+120000);
 const independent=await createDemoRuntime(Date.now()+120000);
 const orgAction=async (body, expectedRevision) => request(demo,'/api/umpires','POST',{...body,expectedRevision:expectedRevision ?? (await snapshot(demo)).revision});
 const seat=(name,body)=>request(demo,'/api/umpires',body?'POST':'GET',body,{'x-demo-umpire-seat':name});
 const get=async name=>(await seat(name)).json();
 const stateAction=async body=>request(demo,'/api/state','POST',{...body,expectedRevision:(await snapshot(demo)).revision});
 const check=async (result,status=200)=>{
  const response=await result;const data=await response.json();assert.equal(response.status,status,JSON.stringify(data));return data;
 };
 const score=async(name,sets)=>{const {match}=await get(name);return seat(name,{action:'score',matchId:match.id,version:match.umpireWorkflow.version,operation:crypto.randomUUID(),sets});};
 const umpire=async(name,body)=>{const {match}=await get(name);return seat(name,{...body,matchId:match?.id,version:match?.umpireWorkflow.version});};
 try {
  await check(seat('one',{action:'enable'}),403);
  await check(orgAction({action:'enable'}),409);
  const first=await check(orgAction({action:'add',name:'Rosa Villanueva'}));
  const second=await check(orgAction({action:'add',name:'Dario Tan'}));
  assert.match(first.pin,/^\d{6}$/);assert.notEqual(first.pin,second.pin);
  await check(orgAction({action:'add',name:'rosa villanueva'}),409);
  const {roster}=await check(request(demo,'/api/umpires'));
  const rosa=roster.find(member=>member.name==='Rosa Villanueva');
  const dario=roster.find(member=>member.name==='Dario Tan');
  const available=await snapshot(demo);
  assert.ok(!JSON.stringify(available).includes('pinHash'));assert.ok(!JSON.stringify(available).includes('pinKey'));
  const unrecognized=[first.pin,second.pin,'000001','000002','000003'].find(pin=>independent.umpireSeats.every(seat=>seat.pin!==pin));
  assert.equal((await request(independent,'/api/umpires','POST',{action:'login',pin:unrecognized},{})).status,401);
  await check(seat('one',{action:'login',pin:first.pin}));
  await check(seat('two',{action:'login',pin:second.pin}));
  assert.equal((await get('one')).name,'Rosa Villanueva');
  const prepared={...available.state,status:'live',gameDay:{...available.state.gameDay,restMinutes:0}};
  await check(request(demo,'/api/state','PUT',{state:prepared,expectedRevision:available.revision+2}));
  const matches=(await snapshot(demo)).state.matches.filter(match=>match.stage==='regular');
  const target=matches[0],next=matches.find(match=>match.entryAId!==target.entryAId&&match.entryBId!==target.entryAId&&match.entryAId!==target.entryBId&&match.entryBId!==target.entryBId);
  const dispatch=match=>stateAction({action:'dispatchGame',matchId:match.id,court:1});
  await check(dispatch(target),409);
  await check(orgAction({action:'assignCourt',court:1,umpireId:rosa.id}));
  await check(dispatch(target),409);
  await check(seat('one',{action:'duty',onDuty:true}));
  await check(seat('two',{action:'duty',onDuty:true}));
  await check(dispatch(target));
  assert.equal((await get('one')).match.id,target.id);assert.equal((await get('two')).match,null);
  const seen=await get('one');
  await check(seat('two',{action:'start',matchId:target.id,version:seen.match.umpireWorkflow.version}),403);
  await check(seat('two',{action:'noShow',matchId:target.id,version:seen.match.umpireWorkflow.version,side:'a',clear:true}),403);
  await check(umpire('one',{action:'incorrectPlayers',note:'A substitute arrived at the court.'}));
  await check(umpire('one',{action:'start'}),409);
  let current=(await get('one')).match;
  await check(orgAction({action:'resolvePlayers',matchId:target.id,version:current.umpireWorkflow.version,reason:'Registered players have now arrived.'}));
  await check(umpire('one',{action:'start'}));
  await check(score('one',[{a:12,b:8,complete:false}]));
  await check(umpire('one',{action:'noShow',side:'b',clear:true}),409);
  await check(orgAction({action:'assignCourt',court:1,umpireId:dario.id,reason:'Shift change'}));
  current=(await get('two')).match;
  assert.deepEqual(current.sets,[{a:12,b:8,complete:false}]);assert.equal(current.umpireWorkflow.handoffs[0].from,rosa.id);
  await check(seat('one',{action:'score',matchId:target.id,version:current.umpireWorkflow.version,sets:[{a:13,b:8,complete:false}]}),403);
  await check(score('two',[{a:31,b:18,complete:true}]));
  assert.equal((await get('two')).match.umpireWorkflow.phase,'awaiting_confirmation');
  assert.equal((await snapshot(demo)).state.matches.find(match=>match.id===target.id).validated,false);
  assert.ok(!(await courtEvents(demo)).some(event=>event.matchId===target.id&&event.gameComplete));
  await check(umpire('two',{action:'submit',a:true,b:false,clear:true}),409);
  await check(umpire('two',{action:'reportDispute',side:'b',reason:'Incorrect recorded score',note:'The second team counted 19.'}));
  await check(umpire('two',{action:'correct',sets:[{a:31,b:19,complete:true}],reason:'Compared the written tally.'}));
  current=(await get('two')).match;
  assert.equal(current.umpireWorkflow.scoreHistory[0].before[0].b,18);
  assert.equal(current.umpireWorkflow.scoreHistory[0].after[0].b,19);
  const submit={action:'submit',matchId:target.id,version:current.umpireWorkflow.version,a:true,b:true,clear:true};
  await check(seat('two',submit));const complete=await snapshot(demo);
  await check(seat('two',submit));assert.equal((await snapshot(demo)).revision,complete.revision);
  assert.equal(complete.state.matches.find(match=>match.id===target.id).validated,true);
  assert.equal((await courtEvents(demo)).filter(event=>event.matchId===target.id&&event.gameComplete).length,1);
  assert.equal((await get('two')).match,null);
  await check(dispatch(next));await check(umpire('two',{action:'acknowledge'}));await check(umpire('two',{action:'start'}));
  await check(score('two',[{a:31,b:20,complete:true}]));
  await check(umpire('two',{action:'reportDispute',side:'both',reason:'Incorrect outcome'}));
  await check(umpire('two',{action:'escalate'}));
  current=(await get('two')).match;
  // Same players as the completed game and none from the detached dispute.
  const afterStart=await snapshot(demo);
  const another={...target,id:'another-practice-game',label:'Practice rematch'};
  await check(request(demo,'/api/state','PUT',{state:{...afterStart.state,matches:[...afterStart.state.matches,another]},expectedRevision:afterStart.revision}));
  await check(dispatch(another),409);
  await check(umpire('two',{action:'releaseDispute',clear:true}),403);
  await check(orgAction({action:'releaseDispute',matchId:next.id,version:current.umpireWorkflow.version,clear:true}));
  assert.equal((await get('two')).match,null);
  const detachedState=(await snapshot(demo)).state;
  const detached=detachedState.matches.find(match=>match.id===next.id);
  assert.deepEqual((await courtEvents(demo)).filter(event=>event.matchId===next.id&&event.kind==='court_released').map(event=>[event.gameComplete,event.available]),[[false,true]]);
  assert.equal(detached.umpireWorkflow.phase,'escalated');assert.equal(detached.validated,false);
  await check(dispatch(another));
  assert.equal((await get('two')).match.id,another.id);
  await check(orgAction({action:'rule',matchId:next.id,version:detached.umpireWorkflow.version,outcome:'finalized',reason:'Reviewed the recorded score sheet.',sets:[{a:31,b:20,complete:true}]}));
  const ruledState=(await snapshot(demo)).state;
  const ruled=ruledState.matches.find(match=>match.id===next.id);
  assert.deepEqual((await courtEvents(demo)).filter(event=>event.matchId===next.id&&event.kind==='court_released').map(event=>[event.gameComplete,event.available]),[[false,true],[true,false]]);
  assert.equal(ruled.umpireWorkflow.phase,'finalized_by_ruling');assert.equal(ruled.umpireWorkflow.confirmed,undefined);
  assert.equal(ruled.umpireWorkflow.releasedAt,detached.umpireWorkflow.releasedAt);
  assert.equal((await get('two')).match.id,another.id);
  await check(umpire('two',{action:'acknowledge'}));
  await check(umpire('two',{action:'start'}));
  await check(score('two',[{a:31,b:21,complete:true}]));
  await check(umpire('two',{action:'reportDispute',side:'a',reason:'Disagreement over a point'}));
  await check(umpire('two',{action:'escalate'}));
  current=(await get('two')).match;
  await check(orgAction({action:'rule',matchId:another.id,version:current.umpireWorkflow.version,outcome:'replay',reason:'Both players requested a replay.',clear:true}));
  const replay=(await snapshot(demo)).state.matches.find(match=>match.id===another.id);
  assert.equal(replay.status,'ready');assert.equal(replay.validated,false);assert.equal(replay.umpireWorkflow,undefined);
  assert.equal(replay.umpireHistory[0].ruling.outcome,'replay');
  assert.equal(replay.umpireHistory[0].dispute.scores[0].b,21);
  await check(orgAction({action:'revokePin',umpireId:dario.id}));
  assert.equal((await get('two')).authenticated,false);
  await check(seat('two',{action:'login',pin:second.pin}),401);
  const publicData=await check(request(demo,'/api/state','GET',undefined,{}));
  assert.doesNotMatch(JSON.stringify(publicData),/umpireDirectory|umpireWorkflow|scoreHistory|handoffs|Shift change/);
  assert.deepEqual((await check(request(independent,'/api/umpires'))).roster.map(member=>member.name),independent.umpireSeats.map(seat=>seat.name));
 }finally{demo.close();independent.close();}
});
test('an umpire can settle a no-show before play and an organizer can reopen it',async()=>{
 for(const {side,target,format,scores} of [
  {side:'a',target:31,format:'single_31',scores:[[0,31]]},
  {side:'b',target:21,format:'best_of_3_21',scores:[[21,0],[21,0]]},
  {side:'both',target:21,format:'best_of_3_21',scores:[[0,0]]},
 ]){
  const demo=await createDemoRuntime(Date.now()+120000);
  const inspect=async result=>{
   const response=await result;
   const data=await response.json();
   assert.equal(response.status,200,JSON.stringify(data));
   return data;
  };
  const staff=async (path,body)=>inspect(request(demo,path,'POST',{...body,expectedRevision:(await snapshot(demo)).revision}));
  const seat=(body,headers={'x-demo-umpire-seat':'no-show-fixture'})=>request(demo,'/api/umpires',body?'POST':'GET',body,headers);
  try{
   const {state,revision}=await snapshot(demo);
   const match=state.matches.find(game=>game.stage==='regular');
   const other=state.matches.find(game=>game.stage==='regular'&&game.divisionId!==match.divisionId);
   const scoring={mode:'first_to_target',target,cap:target};
   const divisions=state.divisions.map(division=>({...division,stageScoring:{regular:scoring}}));
   await inspect(request(demo,'/api/state','PUT',{state:{...state,status:'live',divisions,matches:[{...match,format,scoring},other]},expectedRevision:revision}));
   const {pin}=await staff('/api/umpires',{action:'add',name:'No-show fixture umpire'});
   const {roster}=await inspect(request(demo,'/api/umpires'));
   await staff('/api/umpires',{action:'assignCourt',court:1,umpireId:roster.find(member=>member.name==='No-show fixture umpire').id});
   await inspect(seat({action:'login',pin}));
   await inspect(seat({action:'duty',onDuty:true}));
   await staff('/api/state',{action:'dispatchGame',matchId:match.id,court:1});
   const assigned=(await inspect(seat())).match;
   if (side==='b') await inspect(seat({action:'acknowledge',matchId:match.id,version:assigned.umpireWorkflow.version}));
   const live=(await inspect(seat())).match;
   const record={action:'noShow',side,matchId:match.id,version:live.umpireWorkflow.version,clear:true};
   assert.equal((await seat(record,{'x-demo-umpire-seat':'another-device'})).status,401);
   assert.equal((await seat({...record,clear:false})).status,400);
   assert.equal((await seat({...record,version:record.version+1})).status,409);
   await inspect(seat(record));

   const saved=await snapshot(demo);
   const result=saved.state.matches[0];
   assert.equal(result.validated,true);
   assert.equal(result.courtInUse,false);
   assert.equal(result.umpireWorkflow.confirmed,undefined);
   assert.equal(result.umpireWorkflow.noShow,side);
   assert.equal((await inspect(seat())).match,null);
   const winner=side==='a'?match.entryBId:side==='b'?match.entryAId:null;
   assert.equal(matchWinner(result),winner);
   assert.deepEqual(matchResultSets(result).map(set=>[set.a,set.b]),scores);
   const standings=standingsFor(saved.state,match.divisionId);
   for(const id of [match.entryAId,match.entryBId]){
    const row=standings.find(item=>item.entryId===id);
    assert.equal(row.played,1);
    assert.equal(row.wins,Number(id===winner));
    assert.equal(row.pointsFor,id===winner?target*scores.length:0);
    assert.equal(row.losses,Number(Boolean(winner && id!==winner)));
   }
   const publicMatch=(await inspect(request(demo,'/api/state','GET',undefined,{}))).state.matches[0];
   assert.deepEqual(matchResultSets(publicMatch).map(set=>[set.a,set.b]),scores);
   assert.equal(matchWinner(publicMatch),winner===null?null:side==='a'?publicMatch.entryBId:publicMatch.entryAId);
   await inspect(seat(record));
   assert.equal((await snapshot(demo)).revision,saved.revision);
   assert.equal((await seat({...record,side:side==='a'?'b':'a'})).status,409);
   assert.equal((await courtEvents(demo)).filter(event=>event.kind==='court_released'&&event.matchId===match.id).length,1);

   await staff('/api/state',{action:'dispatchGame',matchId:other.id,court:1});
   await staff('/api/state',{action:'courtHelp',matchId:other.id,court:1,help:true});
   const beforeReopen=await snapshot(demo);
   const reopen={action:'clearForfeit',matchId:match.id,reason:'The absent players arrived.',expectedRevision:beforeReopen.revision};
   assert.equal((await request(demo,'/api/state','POST',reopen,{})).status,401);
   assert.equal((await request(demo,'/api/state','POST',{...reopen,expectedRevision:saved.revision})).status,409);
   assert.equal((await request(demo,'/api/state','POST',{...reopen,reason:'   '})).status,409);
   const reopened=await inspect(request(demo,'/api/state','POST',reopen));
   const game=reopened.state.matches[0];
   assert.equal(game.status,'ready');
   assert.equal(game.validated,false);
   assert.equal(game.forfeit,undefined);
   assert.equal(game.umpireWorkflow,undefined);
   assert.equal(game.court,null);
   assert.equal(game.scheduledAt,result.scheduledAt);
   assert.equal(game.completedAt,undefined);
   assert.deepEqual(game.sets,result.sets);
   assert.equal(game.umpireHistory.at(-1).noShow,side);
   assert.equal(game.umpireHistory.at(-1).ruling.reason,reopen.reason);
   assert.equal(standingsFor(reopened.state,match.divisionId).find(row=>row.entryId===match.entryAId).played,0);
   assert.deepEqual(reopened.state.matches[1],beforeReopen.state.matches[1]);
   assert.deepEqual(reopened.state.courtHelp,beforeReopen.state.courtHelp);
   await staff('/api/state',{action:'releaseGameCourt',matchId:other.id});
   await staff('/api/state',{action:'dispatchGame',matchId:match.id,court:1});
   assert.equal((await inspect(seat())).match.umpireWorkflow.version,result.umpireWorkflow.version+1);
   assert.equal((await seat({...record,version:result.umpireWorkflow.version})).status,409);
   assert.equal((await seat(record)).status,409);
  }finally{demo.close();}
 }
});

test.after(()=>rm(dir,{recursive:true,force:true}));
