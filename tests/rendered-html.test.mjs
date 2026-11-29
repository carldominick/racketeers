import assert from "node:assert/strict";
import test from "node:test";
import {readFile, readdir} from "node:fs/promises";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {crc32} from "node:zlib";
import {createHash} from "node:crypto";
import {Miniflare} from "miniflare";

const client = fileURLToPath(new URL('../dist/client/', import.meta.url));

const mime = {'.js':'text/javascript', '.css':'text/css', '.png':'image/png', '.wasm':'application/wasm', '.gz':'application/gzip', '.wav':'audio/wav'};
const env = {ASSETS:{async fetch(request) {
  const filename = path.resolve(client, '.' + new URL(request.url).pathname);
  if (!filename.startsWith(client.endsWith(path.sep) ? client : client + path.sep)) return new Response(null, {status:404});
  try { return new Response(await readFile(filename), {headers:{'content-type':mime[path.extname(filename)] || 'application/octet-stream'}}); }
  catch { return new Response(null, {status:404}); }
}}};
const server = fileURLToPath(new URL('../dist/server/',import.meta.url));
const serverFiles = await readdir(server,{recursive:true});
const runtimeOptions = {
  modules:[{type:'ESModule',path:path.join(server,'index.js')},...serverFiles.filter(name=>name!=='index.js' && name.endsWith('.js')).map(name=>({type:'ESModule',path:path.join(server,name)}))],
  modulesRoot:server,
  compatibilityDate:'2026-08-01',
  compatibilityFlags:['nodejs_compat'],
  serviceBindings:{ASSETS:env.ASSETS.fetch},
  d1Databases:{DB:'reliability-disposable'},
  r2Buckets:{PAYMENT_PROOFS:'reliability-disposable'},
  bindings:{INITIAL_ORGANIZER_PIN:'12345678'},
};
const runtime = new Miniflare(runtimeOptions);
test.after(()=>runtime.dispose());

test('the built Worker saves organizer-selected opening matchups at the reviewed revision', async () => {
  const disposable = new Miniflare(runtimeOptions);
  const url = 'https://racketeers.example/api/state';
  const auth = { 'x-organizer-pin': '12345678' };
  const post = (body, headers = auth) => disposable.dispatchFetch(url, {
    method: 'POST', headers: { ...headers, 'content-type': 'application/json' }, body: JSON.stringify(body),
  });
  try {
    const initial = await (await disposable.dispatchFetch(url, { headers: auth })).json();
    const db = await disposable.getD1Database('DB');
    const raw = JSON.parse((await db.prepare('SELECT payload FROM tournament_state WHERE id = ?').bind('racketeers').first()).payload);
    const entries = ['a','b','c','d'].map(id => ({ id, name:id, players:[id] }));
    const division = { ...raw.divisions[0], entries, subBracketCount:1, registrationManaged:false };
    const base = { divisionId:division.id, round:1, label:'Fixture', subBracket:0, format:'single_31', court:null, scheduledAt:null };
    const matches = [
      { ...base, id:'group1', stage:'regular', entryAId:'a', entryBId:'b', sets:[{a:31,b:22,complete:true}], status:'finished', validated:true, pin:'2311' },
      { ...base, id:'group2', stage:'regular', entryAId:'c', entryBId:'d', sets:[{a:31,b:24,complete:true}], status:'finished', validated:true, pin:'2312' },
      { ...base, id:'gold', stage:'gold', entryAId:'a', entryBId:'c', sets:[{a:0,b:0,complete:false}], status:'ready', validated:false, pin:'2313' },
      { ...base, id:'bronze', stage:'bronze', entryAId:'b', entryBId:'d', sets:[{a:0,b:0,complete:false}], status:'ready', validated:false, pin:'2314' },
    ];
    await db.prepare('UPDATE tournament_state SET payload = ? WHERE id = ?')
      .bind(JSON.stringify({ ...raw, status:'live', divisions:[division], matches }), 'racketeers').run();
    const action = { action:'setGroupQualifierPairings', divisionId:division.id, expectedRevision:initial.revision, pairings:[
      {matchId:'gold',entryAId:'a',entryBId:'d'}, {matchId:'bronze',entryAId:'b',entryBId:'c'},
    ] };
    assert.equal((await post(action, {})).status,401);
    assert.equal((await post({...action,expectedRevision:0})).status,409);
    assert.equal((await post({...action,pairings:action.pairings.slice(0,1)})).status,409);
    const response=await post(action);
    assert.equal(response.status,200);
    const saved=await response.json();
    assert.equal(saved.revision,initial.revision+1);
    assert.equal(saved.state.matches[3].entryBId,'c');
    assert.equal(saved.state.matches[3].manualGroupQualifiers,true);
    const final = JSON.parse((await db.prepare('SELECT payload FROM tournament_state WHERE id = ?').bind('racketeers').first()).payload);
    assert.deepEqual(final.matches.slice(0,2),matches.slice(0,2));
    assert.equal(final.matches[2].pin,matches[2].pin);
    assert.equal((await post(action)).status,409);

    const newId=crypto.randomUUID();
    const create={action:'saveProgressionGame',divisionId:division.id,expectedRevision:saved.revision,
      stage:'semifinal',newId,sideA:'group:a',sideB:'group:c'};
    assert.equal((await post(create,{})).status,401);
    assert.equal((await post({...create,expectedRevision:initial.revision})).status,409);
    assert.equal((await post({...create,stage:'gold'})).status,409);
    const created=await post(create);
    assert.equal(created.status,200);
    const latest=await created.json();
    const prepared=latest.state.matches.at(-1);
    assert.equal(prepared.id,newId);
    assert.equal(prepared.stage,'semifinal');
    assert.equal(prepared.manualProgression.added,true);
    assert.equal(prepared.scheduledAt,null);
    assert.equal(prepared.court,null);
    assert.deepEqual(latest.state.matches.slice(0,4),saved.state.matches);
    const assigned=await post({action:'dispatchGame',matchId:newId,court:1,expectedRevision:latest.revision});
    assert.equal(assigned.status,200);
    const dispatched=await assigned.json();
    assert.ok(dispatched.state.matches.at(-1).dispatchedAt);
    const altered={...dispatched.state,matches:dispatched.state.matches.map(game=>game.id==='group1'?{...game,validated:false}:game)};
    const blocked=await disposable.dispatchFetch(url,{method:'PUT',headers:{...auth,'content-type':'application/json'},
      body:JSON.stringify({state:altered,expectedRevision:dispatched.revision})});
    assert.equal(blocked.status,409);
    assert.match((await blocked.json()).error,/qualifying results/);
  } finally {
    await disposable.dispose();
  }
});

test('live round robin requires a current private backup and appends only missing games', async () => {
  const disposable = new Miniflare(runtimeOptions);
  const url = 'https://racketeers.example/api/state';
  const auth = { 'x-organizer-pin': '12345678' };
  const get = async (path = '') => (await disposable.dispatchFetch(url + path, { headers: auth })).json();
  const post = (body, headers = auth) => disposable.dispatchFetch(url, { method: 'POST', headers: { ...headers, 'content-type': 'application/json' }, body: JSON.stringify(body) });
  try {
    await get();
    const db = await disposable.getD1Database('DB');
    const row = await db.prepare('SELECT payload FROM tournament_state WHERE id = ?').bind('racketeers').first();
    const raw = JSON.parse(row.payload);
    const entries = ['a','b','c','d'].map(id => ({ id, name: id, players: [id] }));
    const division = { ...raw.divisions[0], entries, bracketFormat: 'single_elimination', subBracketCount: 1, groupMatchFormat: 'single_31', registrationManaged: false };
    const base = { divisionId: division.id, stage:'regular', round:1, label:'Existing', subBracket:0, format:'single_31', court:null, scheduledAt:null };
    const games = [
      { ...base, id:'finished', entryAId:'a', entryBId:'b', sets:[{a:31,b:20,complete:true}], status:'finished', validated:true, court:1, pin:'', historicalMarker:'kept' },
      { ...base, id:'playing', entryAId:'c', entryBId:'d', sets:[{a:7,b:3,complete:false}], status:'live', validated:false, court:2, courtInUse:true, pin:'' },
      { ...base, id:'final', stage:'gold', entryAId:null, entryBId:null, sets:[{a:0,b:0,complete:false}], status:'ready', validated:false, pin:'' },
    ];
    const state = { ...raw, status:'live', divisions:[division], matches:games, managedUmpires:true };
    const seed = snapshot => db.prepare('UPDATE tournament_state SET payload = ? WHERE id = ?').bind(JSON.stringify(snapshot), 'racketeers').run();
    await seed(state);
    const backup = await get('?backup=1');
    const action = { action:'convertLiveRoundRobin', additions:4, confirmation:'ADD MISSING GAMES', expectedRevision:backup.revision, backupDigest:backup.digest };
    assert.equal((await post(action, {})).status, 401);
    assert.equal((await post({ ...action, expectedRevision:0 })).status, 409);
    assert.equal((await post({ ...action, backupDigest:'invalid' })).status, 400);
    assert.equal((await post({ ...action, additions:3 })).status, 400);

    await seed({ ...state, matches:[...games.slice(0,2), { ...games[2], dispatchedAt:'2026-11-29T02:00:00Z' }] });
    assert.match((await (await post(action)).json()).error, /championship game/);
    await seed({ ...state, matches:[...games, { ...games[0], id:'duplicate', entryAId:'b', entryBId:'a' }] });
    assert.match((await (await post(action)).json()).error, /repeat pairings/);
    await seed(state);

    const response = await post(action);
    assert.equal(response.status, 200, await response.clone().text());
    const saved = await get('?backup=1');
    const updated = JSON.parse(saved.payload);
    assert.equal(saved.revision, backup.revision + 1);
    assert.deepEqual(updated.matches.slice(0, 3), games);
    assert.deepEqual(updated.divisions, [{ ...division, bracketFormat:'round_robin' }]);
    assert.deepEqual(updated.matches.slice(3).map(game => [game.entryAId, game.entryBId]), [['a','c'],['a','d'],['b','c'],['b','d']]);
    assert.ok(updated.matches.slice(3).every(game => game.status === 'ready' && !game.validated && game.court === null && game.scheduledAt === null && game.pin === ''));
    assert.equal((await post(action)).status, 409);
    assert.equal((await get()).revision, saved.revision);
  } finally {
    await disposable.dispose();
  }
});

test('built Worker validates each receipt and updates the shared balance and roster at one revision', async () => {
  const disposable = new Miniflare(runtimeOptions);
  const base = 'https://racketeers.example';
  const auth = { 'x-organizer-pin': '12345678' };
  const send = (endpoint, headers = {}, body, method = body ? 'POST' : 'GET') =>
    disposable.dispatchFetch(base + endpoint, { method, headers: { ...headers, ...(body ? { 'content-type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
  try {
    const initial = await (await send('/api/state', auth)).json();
    const division = { ...initial.state.divisions[0], id: 'receipt-test', registrationPricing: { entry: '950', tournamentShirt: '0' } };
    const pair = ['payment-a', 'payment-b'].map((id, index, ids) => ({
      id, name: `Sample player ${index + 1}`, divisionId: division.id, paid: false,
      shirtReceived: false, shirtSize: 'M', partnerId: ids[1 - index], partnerName: '', paymentGroupId: 'payment-a',
    }));
    const db = await disposable.getD1Database('DB');
    const raw = await db.prepare('SELECT payload FROM tournament_state WHERE id = ?').bind('racketeers').first();
    await db.prepare('UPDATE tournament_state SET payload = ? WHERE id = ?')
      .bind(JSON.stringify({ ...JSON.parse(raw.payload), status: 'registration', divisions: [division], registrations: pair }), 'racketeers').run();
    const r2 = await disposable.getR2Bucket('PAYMENT_PROOFS');
    const key = 'payments/groups/payment-a/payment-a.png';
    await r2.put(key, 'test receipt first');
    await r2.put(`${key}/photos/2.png`, 'test receipt second');
    await r2.put(`${key}/photos/3.png`, 'test receipt second');
    const photos = async () => (await (await send('/api/payment-proof?registrationId=payment-a&metadata=1', auth)).json()).photos;
    const [first, originalSecond, third] = await photos();
    const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aS1sAAAAASUVORK5CYII=','base64');
    const photoEndpoint='/api/payment-proof?registrationId=payment-a&slot=4';
    const add=async version=>disposable.dispatchFetch(base+photoEndpoint,{
      method:'POST',headers:{...auth,'content-type':'image/png',...(version?{'x-payment-proof-version':version}:{})},body:png
    });
    assert.deepEqual((await Promise.all([add(),add()])).map(reply=>reply.status).sort(),[200,409]);
    const fourth=(await photos()).find(photo=>photo.slot===4);
    assert.equal((await add('stale')).status,409);
    assert.equal((await add(fourth.proofVersion)).status,200);
    const image = await send('/api/payment-proof?registrationId=payment-b&slot=1', auth);
    assert.equal(image.headers.get('X-Payment-Proof-Version'), first.proofVersion);
    const input = (photo, revision, amount, reference, status = 'completed') => ({
      action: 'confirmReceiptTransfer', registrationId: 'payment-a', expectedRevision: revision, slot: photo.slot, proofVersion: photo.proofVersion,
      details: { amount, reference, provider: 'GCash', date: '2026-11-16', transferStatus: status },
      allocations: [{ scope: 'payment-a/payment-b', cents: Math.round(Number(amount) * 100) }],
    });
    const action = (body, headers = auth) => send('/api/state', headers, body);
    const firstInput = input(first, initial.revision, '1000.00', '000-123456');
    assert.equal((await action(firstInput, {})).status, 401);
    assert.equal((await action({ ...firstInput, details: { ...firstInput.details, transferStatus: 'pending' } })).status, 400);
    const firstResponse = await action(firstInput);
    assert.equal(firstResponse.status, 200);
    const partial = await firstResponse.json();
    assert.deepEqual(partial.state.registrations.map(entry => entry.paid), [false, false]);
    assert.equal(partial.state.paymentTransfers[0].allocations[0].due, 190000);
    assert.equal(partial.state.paymentTransfers[0].details.reference, '000-123456');
    assert.equal((await action(firstInput)).status, 409);
    assert.equal((await action(input(originalSecond, partial.revision, '900.00', '000123456'))).status, 409);
    await r2.put(`${key}/photos/2.png`, 'changed receipt two');
    assert.equal((await action(input(originalSecond, partial.revision, '900.00', '000456789'))).status, 409);
    const [, second] = await photos();
    const secondResponse = await action(input(second, partial.revision, '900.00', '000456789'));
    assert.equal(secondResponse.status, 200);
    const paid = await secondResponse.json();
    assert.deepEqual(paid.state.registrations.map(entry => entry.paid), [true, true]);
    assert.equal(paid.state.paymentTransfers.length, 2);
    const unpair={...paid.state,registrations:paid.state.registrations.map(entry=>({...entry,partnerId:null}))};
    const detached=await send('/api/state',auth,{state:unpair,expectedRevision:paid.revision},'PUT');
    assert.equal(detached.status,409);
    assert.match((await detached.json()).error,/detach a confirmed payment/);
    const publicState = await (await send('/api/state')).json();
    assert.equal(publicState.state.paymentTransfers, undefined);
    assert.equal((await send('/api/payment-proof?registrationId=payment-a&slot=2')).status, 401);
    await r2.put(`${key}/photos/3.png`, 'changed receipt two');
    const [, , replacementThird] = await photos();
    assert.notEqual(third.proofVersion, replacementThird.proofVersion);
    assert.equal((await action(input(replacementThird, paid.revision, '900.00', '000999999'))).status, 409);
    const undoResponse = await action({ action: 'undoReceiptTransfer', registrationId: 'payment-b', expectedRevision: paid.revision, transferId: paid.state.paymentTransfers[1].id });
    assert.equal(undoResponse.status, 200);
    const undone = await undoResponse.json();
    assert.deepEqual(undone.state.registrations.map(entry => entry.paid), [false, false]);
    assert.equal(undone.state.paymentTransfers.length, 1);
    assert.equal(await (await r2.get(`${key}/photos/2.png`)).text(), 'changed receipt two');
  } finally { await disposable.dispose(); }
});
test('built demo entry requires the real organizer and preview query parameters do not unlock it',async()=>{
 await runtime.dispatchFetch('https://racketeers.example/api/state');
 const request=pin=>runtime.dispatchFetch('https://racketeers.example/api/demo',{method:'POST',headers:pin?{'x-organizer-pin':pin}:{}});
 assert.equal((await request()).status,401);assert.equal((await request('98765432')).status,401);
 assert.equal((await runtime.dispatchFetch('https://racketeers.example/api/demo',{method:'POST',headers:{'x-umpire-pin':'12345678'}})).status,401);
 const authorized=await request('12345678');assert.equal(authorized.status,200);assert.equal((await authorized.json()).authorized,true);
 const gate=await runtime.dispatchFetch('https://racketeers.example/demo?role=organizer');const html=await gate.text();assert.match(html,/Start demo/);assert.doesNotMatch(html,/Practice guide|DEMO-PLAYER/);
 const ordinary=await runtime.dispatchFetch('https://racketeers.example/?role=organizer&demo=true');assert.doesNotMatch(await ordinary.text(),/Open organizer demo|Practice guide/);
});
const fetchWorker = request => runtime.dispatchFetch(request.url,{method:request.method,headers:request.headers,cf:request.cf});
const fetchPage = pathname => fetchWorker(new Request('https://racketeers.example'+pathname, {headers:{accept:'text/html'}}));

test('built Worker keeps shared access unchanged when personal umpire setup is missing', async () => {
  const base = 'https://racketeers.example';
  const headers = {'x-organizer-pin':'12345678'};
  const before = await (await runtime.dispatchFetch(base+'/api/state',{headers})).json();
  const roster = await runtime.dispatchFetch(base+'/api/umpires',{headers});
  assert.equal(roster.status,200);
  assert.equal((await roster.json()).personalAccessConfigured,false);
  const publicRoster = await (await runtime.dispatchFetch(base+'/api/umpires')).json();
  assert.equal(Object.hasOwn(publicRoster,'personalAccessConfigured'),false);
  const attempt = await runtime.dispatchFetch(base+'/api/umpires',{method:'POST',headers:{...headers,'content-type':'application/json'},body:JSON.stringify({action:'enable',expectedRevision:before.revision})});
  assert.equal(attempt.status,503);
  assert.match((await attempt.json()).error,/one-time setup in Cloudflare/);
  const after = await (await runtime.dispatchFetch(base+'/api/state',{headers})).json();
  assert.equal(after.revision,before.revision);
  assert.deepEqual(after.state,before.state);
});

test('built Worker enforces personal umpire access and atomically completes a staffed game on disposable D1', async () => {
  const umpireRuntime = new Miniflare({
    modules:[{type:'ESModule',path:path.join(server,'index.js')},...serverFiles.filter(name=>name!=='index.js' && name.endsWith('.js')).map(name=>({type:'ESModule',path:path.join(server,name)}))],
    modulesRoot:server, compatibilityDate:'2026-08-01', compatibilityFlags:['nodejs_compat'],
    serviceBindings:{ASSETS:env.ASSETS.fetch}, d1Databases:{DB:'umpire-workflow-disposable'},
    bindings:{INITIAL_ORGANIZER_PIN:'45678901',UMPIRE_CREDENTIAL_SECRET:'disposable-built-worker-credential-secret'},
  });
  const base='https://racketeers.example', org={'x-organizer-pin':'45678901'};
  const send=(endpoint,body,headers={},method=body?'POST':'GET')=>umpireRuntime.dispatchFetch(base+endpoint,{method,headers:{...headers,...(body?{'content-type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
  const check=async (input,status=200)=>{const response=await input;const body=await response.json();assert.equal(response.status,status,JSON.stringify(body));return {response,body};};
  const state=async()=>(await check(send('/api/state',undefined,org))).body;
  const staff=async(body,revision)=>(send('/api/umpires',{...body,expectedRevision:revision??(await state()).revision},org));
  try {
    const seeded=await state();
    const div={...seeded.state.divisions[0],registrationManaged:false,entries:[{id:'a',name:'Tala Reyes',players:['Tala Reyes']},{id:'b',name:'Diego Lim',players:['Diego Lim']}]};
    const match={id:'worker-game',divisionId:div.id,entryAId:'a',entryBId:'b',stage:'regular',round:1,label:'Game',court:null,scheduledAt:null,sets:[{a:0,b:0,complete:false}],status:'ready',validated:false,pin:'4351',format:'single_31'};
    const db=await umpireRuntime.getD1Database('DB');
    const fixture={...seeded.state,organizerPinHash:createHash('sha256').update('45678901').digest('hex'),umpirePinHash:createHash('sha256').update('87654321').digest('hex'),status:'live',divisions:[div],matches:[match]};
    await db.prepare('UPDATE tournament_state SET payload = ? WHERE id = ?').bind(JSON.stringify(fixture),'racketeers').run();
    const readiness = (await check(send('/api/umpires',undefined,org))).body;
    assert.equal(readiness.personalAccessConfigured,true);
    assert.doesNotMatch(JSON.stringify(readiness),/disposable-built-worker-credential-secret/);
    await check(send('/api/umpires',{action:'enable'}),403);
    await check(staff({action:'enable'}));
    assert.equal((await state()).state.matches[0].pin,'');
    const revision=(await state()).revision;
    const concurrent=await Promise.all([staff({action:'add',name:'Rosa Villanueva'},revision),staff({action:'add',name:'Dario Tan'},revision)]);
    assert.deepEqual(concurrent.map(result=>result.status).sort(),[200,409]);
    const issued=await concurrent.find(result=>result.ok).json();
    const roster=(await check(send('/api/umpires',undefined,org))).body.roster;
    assert.match(issued.pin,/^\d{6}$/);assert.equal(roster.length,1);
    assert.equal((await send('/api/state',{action:'verifyAccess',pin:'87654321'})).status,401);
    assert.equal((await send('/api/state',{matchId:match.id,pin:'4351',sets:[{a:1,b:0,complete:false}]},org,'PATCH')).status,401);
    const login=await check(send('/api/umpires',{action:'login',pin:issued.pin}));
    assert.match(login.response.headers.get('set-cookie'),/Secure; HttpOnly; SameSite=Strict/);
    const ump={cookie:login.response.headers.get('set-cookie').split(';')[0]};
    await check(send('/api/umpires',{action:'duty',onDuty:true},ump));
    await check(staff({action:'assignCourt',court:1,umpireId:roster[0].id}));
    const dispatch=async()=>send('/api/state',{action:'dispatchGame',matchId:match.id,court:1,expectedRevision:(await state()).revision},org);
    await db.prepare('UPDATE umpire_presence SET seen = ?').bind(Date.now()-46_000).run();
    await check(dispatch(),409);
    await check(send('/api/umpires',undefined,ump));
    await check(dispatch());
    const operate=async body=>{const snapshot=(await check(send('/api/umpires',undefined,ump))).body;return send('/api/umpires',{...body,matchId:match.id,version:snapshot.match.umpireWorkflow.version},ump);};
    await check(operate({action:'acknowledge'}));
    await check(operate({action:'start'}));
    await check(operate({action:'score',operation:crypto.randomUUID(),sets:[{a:10,b:7,complete:false}]}));
    const staleGame=(await check(send('/api/umpires',undefined,ump))).body.match;
    const backup=(await check(send('/api/state?backup=1',undefined,org))).body;
    const phaseAction = (phase, expectedRevision, headers = org) => send('/api/state',{action:'changeTournamentPhase',phase,expectedRevision},headers);
    const blocked=(await check(phaseAction('registration',backup.revision),409)).body;
    assert.match(blocked.error,/Reset all games/);
    const oldClient = await state();
    const rejectedDraft=(await check(send('/api/state',{state:{...oldClient.state,status:'registration'},expectedRevision:oldClient.revision},org,'PUT'),409)).body;
    assert.equal(rejectedDraft.state.status,'live');
    assert.equal(rejectedDraft.revision,backup.revision);
    await check(phaseAction('registration',backup.revision,{}),401);
    await check(phaseAction('unknown',backup.revision),400);
    const resetAction={action:'resetGames',reopenRegistration:true,confirmation:'RESET GAMES',expectedRevision:backup.revision,backupDigest:backup.digest};
    await check(send('/api/state',{...resetAction,expectedRevision:backup.revision-1},org),409);
    const saved=(await check(send('/api/state',resetAction,org))).body;
    const reset=saved.state.matches[0];
    assert.equal(saved.revision,backup.revision+1);
    assert.equal(saved.state.status,'registration');
    assert.deepEqual(saved.state.divisions,oldClient.state.divisions);
    assert.equal((await check(send('/api/state'))).body.state.matches.length,0);
    assert.equal(reset.court,null);
    assert.deepEqual(reset.sets,[{a:0,b:0,complete:false}]);
    assert.equal((await check(send('/api/umpires',undefined,ump))).body.match,null);
    await check(phaseAction('live',backup.revision),409);
    const live=(await check(phaseAction('live',saved.revision))).body;
    assert.deepEqual(live.state.matches,saved.state.matches);
    await check(dispatch());
    const reassigned=(await check(send('/api/umpires',undefined,ump))).body.match;
    assert.ok(reassigned.umpireWorkflow.version > staleGame.umpireWorkflow.version);
    await check(send('/api/umpires',{action:'score',matchId:match.id,version:staleGame.umpireWorkflow.version,operation:crypto.randomUUID(),sets:[{a:11,b:7,complete:false}]},ump),409);
    await check(operate({action:'acknowledge'}));
    await check(operate({action:'start'}));
    await check(operate({action:'score',operation:crypto.randomUUID(),sets:[{a:31,b:19,complete:true}]}));
    await check(operate({action:'submit',a:true,b:true,clear:true}));
    const final=(await state()).state.matches[0];
    assert.equal(final.validated,true);assert.equal(final.courtInUse,false);
    assert.equal((await check(send('/api/umpires',undefined,ump))).body.match,null);
    const publicState=(await check(send('/api/state'))).body;
    assert.doesNotMatch(JSON.stringify(publicState),/pinKey|pinHash|umpireDirectory|umpireWorkflow|resetUmpireHistoryCount/);
    const backupBeforeRebuild=(await check(send('/api/state?backup=1',undefined,org))).body;
    const cleared=(await check(send('/api/state',{...resetAction,expectedRevision:backupBeforeRebuild.revision,backupDigest:backupBeforeRebuild.digest},org))).body;
    assert.equal(cleared.state.status,'registration');
    const rebuildBackup=(await check(send('/api/state?backup=1',undefined,org))).body;
    assert.ok(JSON.parse(rebuildBackup.payload).matches.find(game=>game.id===match.id).umpireHistory.some(workflow=>workflow.phase==='completed'));
    const rebuilt=(await check(send('/api/state',{action:'regenerateBrackets',confirmation:'REGENERATE',expectedRevision:rebuildBackup.revision,backupDigest:rebuildBackup.digest},org))).body;
    assert.ok(rebuilt.state.matches.length);
    assert.ok(rebuilt.state.matches.every(game=>game.id!==match.id));
    const wrongPin=issued.pin==='000000'?'000001':'000000';
    for(let n=0;n<12;n++) assert.equal((await send('/api/umpires',{action:'login',pin:wrongPin})).status,401);
    assert.equal((await send('/api/umpires',{action:'login',pin:wrongPin})).status,429);
  } finally { await umpireRuntime.dispose(); }
});

test('built registration starts Connecting and uses deliverable assets without cached workspace font paths', async () => {
  const response = await fetchPage('/');
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type') || '', /^text\/html\b/);
  const html = await response.text();
  assert.match(html, /Racketeers/);
  assert.match(html, /Connecting…/);
  assert.match(html, /Loading tournament information…/);
  assert.doesNotMatch(html, /Player registration is locked|Who’s playing\?|Choose your division/);
  assert.doesNotMatch(html, />● Synced</);
  assert.doesNotMatch(html, /\/workspace\/|\.vinext\/fonts\/|as="font"/);
  const urls = [...new Set([...html.matchAll(/(?:src|href)="(\/_next\/static\/[^"?]+)(?:\?[^" ]*)?"/g)].map(match=>match[1]))];
  assert.ok(urls.some(url=>url.endsWith('.js')), 'built page references JavaScript');
  assert.ok(urls.some(url=>url.endsWith('.css')), 'built page references CSS');
  for (const url of urls) {
    const result = await fetchWorker(new Request('https://racketeers.example'+url));
    assert.equal(result.status, 200, url);
    assert.equal(result.headers.get('content-type'), mime[path.extname(url)], url);
    assert.equal(result.headers.get('x-content-type-options'), 'nosniff');
    assert.ok((await result.arrayBuffer()).byteLength > 0, url);
  }
});

test('built Worker serves court pages, emitted assets and OCR binaries for overseas visitors', async () => {
  const files = await readdir(path.join(client, '_next', 'static'), {recursive:true});
  const script = files.find(name=>name.endsWith('.js'));
  assert.ok(script, 'Vinext emits a client script');
  for (const pathname of ['/','/courts', '/_next/static/'+script.split(path.sep).join('/'), '/ocr/worker.min.js','/ocr/core/tesseract-core-lstm.wasm','/ocr/lang/eng.traineddata.gz','/court-player-white.png','/court-player-navy.png']) {
    const page = pathname==='/' || pathname==='/courts';
    const request = new Request('https://racketeers.example'+pathname, {headers:{accept:page?'text/html':'*/*'}});
    Object.defineProperty(request, 'cf', {value:{country:'US'}});
    const response = await fetchWorker(request);
    assert.equal(response.status, 200, pathname);
    if (page) assert.match(await response.text(), pathname==='/'?/Racketeers/:/Court view/);
    else {
      assert.equal(response.headers.get('content-type'), mime[path.extname(pathname)], pathname);
      assert.ok((await response.arrayBuffer()).byteLength > 0, pathname);
    }
  }
});

test('built Worker serves the three court chimes as WAV audio', async () => {
  for (const clip of ['umpire-assignment','game-finished','court-needs-help']) {
    const response = await fetchWorker(new Request(`https://racketeers.example/assets/court-chimes/${clip}.wav`));
    assert.equal(response.status,200,clip);
    assert.equal(response.headers.get('content-type'),'audio/wav',clip);
    const bytes=Buffer.from(await response.arrayBuffer());
    assert.equal(bytes.toString('ascii',0,4),'RIFF');
    assert.equal(bytes.toString('ascii',8,12),'WAVE');
    assert.ok(bytes.length>44);
  }
});

test('new and legacy image URLs serve originals securely when no Images binding is configured', async () => {
  const original = await readFile(path.join(client, 'court-player-white.png'));
  for (const endpoint of ['/_next/image','/_vinext/image']) {
    const response = await fetchWorker(new Request('https://racketeers.example'+endpoint+'?url=%2Fcourt-player-white.png&w=640&q=75'));
    assert.equal(response.status, 200, endpoint);
    assert.equal(response.headers.get('content-type'), 'image/png');
    assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), original);
  }
});

test('built Worker uses disposable D1 for venue registrations and enforces JSON and organizer access', async () => {
  const initial = await runtime.dispatchFetch('https://racketeers.example/api/state');
  assert.equal(initial.status, 200);
  const db = await runtime.getD1Database('DB');
  const row = await db.prepare('SELECT payload FROM tournament_state WHERE id = ?').bind('racketeers').first();
  const state = JSON.parse(row.payload);
  state.status = 'registration';
  await db.prepare('UPDATE tournament_state SET payload = ? WHERE id = ?').bind(JSON.stringify(state),'racketeers').run();
  const create = (index, headers={}) => runtime.dispatchFetch('https://racketeers.example/api/state', {
    method:'POST', headers:{'content-type':'application/json','cf-connecting-ip':'203.0.113.4',...headers},
    body:JSON.stringify({action:'registerPlayer',registration:{divisionId:state.divisions[0].id,name:`Alex ${index}`,partnerName:`Sam ${index}`,club:'Test club',partnerClub:'Test club',facebookProfile:`https://www.facebook.com/alex${index}.test`,partnerFacebookProfile:`https://www.facebook.com/sam${index}.test`,phone:'09123456789',partnerPhone:'09123456780'}}),
  });
  for (let i=0;i<35;i++) assert.equal((await create(i)).status, 200);
  assert.equal((await create(35,{'content-type':'image/png'})).status, 415);
  assert.equal((await create(35,{'x-organizer-pin':'99999999'})).status, 401);
  const verified = await runtime.dispatchFetch('https://racketeers.example/api/state',{headers:{'x-organizer-pin':'12345678'}});
  assert.equal(verified.status, 200);
  const data = await verified.json();
  assert.equal(data.organizer, true);
  assert.equal(data.state.registrations.length, 70);
  const successes = await db.prepare("SELECT count FROM request_limits WHERE id LIKE 'registration-success:%'").first();
  assert.equal(successes.count, 35);

  const registrationClosesAt = '2000-01-01T09:00';
  const save = await runtime.dispatchFetch('https://racketeers.example/api/state', {
    method:'PUT', headers:{'content-type':'application/json','x-organizer-pin':'12345678'},
    body:JSON.stringify({state:{...data.state,registrationClosesAt},expectedRevision:data.revision}),
  });
  assert.equal(save.status, 200);
  const closed = await create(36);
  assert.equal(closed.status, 423);
  assert.match((await closed.json()).error, /deadline has passed/);
  const published = await (await runtime.dispatchFetch('https://racketeers.example/api/state')).json();
  assert.equal(published.state.registrationClosesAt, registrationClosesAt);
  assert.deepEqual(published.state.registrations, []);
});

test('built named-account activation, password change, cookies, PIN retirement and audit use real workerd/D1',async()=>{
 const post=(body,cookie='',pin='')=>runtime.dispatchFetch('https://racketeers.example/api/organizers',{method:'POST',headers:{'content-type':'application/json',cookie,...(pin?{'x-organizer-pin':pin}:{})},body:JSON.stringify(body)});
 const legacyState=await (await runtime.dispatchFetch('https://racketeers.example/api/state',{headers:{'x-organizer-pin':'12345678'}})).json();
 const division=legacyState.state.divisions[0];
 const pin=Array.from({length:9000},(_,index)=>String(index+1000)).find(candidate=>legacyState.state.matches.every(game=>game.pin!==candidate));
 const match={id:'viewer-test-match',divisionId:division.id,stage:'regular',round:1,label:'Fixture game',entryAId:division.entries[0].id,entryBId:division.entries[1].id,sets:[{a:0,b:0,complete:false}],status:'ready',court:1,scheduledAt:null,validated:false,pin,format:'single_31'};
 const saveMatch=await runtime.dispatchFetch('https://racketeers.example/api/state',{
  method:'PUT',headers:{'content-type':'application/json','x-organizer-pin':'12345678'},
  body:JSON.stringify({state:{...legacyState.state,matches:[...legacyState.state.matches,match]},expectedRevision:legacyState.revision}),
 });
 assert.equal(saveMatch.status,200);
 const registration=legacyState.state.registrations[0];
 const r2=await runtime.getR2Bucket('PAYMENT_PROOFS');
 await r2.put(`payments/groups/${registration.paymentGroupId}/${registration.paymentGroupId}.png`, 'disposable fixture');
 const exportLink=async(pin,cookie='')=>{
  const response=await runtime.dispatchFetch('https://racketeers.example/api/payment-proof?export-links=1',{
   method:'POST',headers:{'content-type':'application/json','x-organizer-pin':pin,cookie},body:JSON.stringify({registrationIds:[registration.id]}),
  });
  assert.equal(response.status,200);
  const result=await response.json();
  assert.ok(result.links[registration.id]);
  return result.links[registration.id];
 };
 const oldLink=await exportLink('12345678');
 assert.equal((await runtime.dispatchFetch(oldLink)).status,200);
 const activation=await post({action:'activate'},'','12345678');assert.equal(activation.status,200);
 assert.equal((await runtime.dispatchFetch(oldLink)).status,401);
 const {credentials}=await activation.json(),c=credentials.find(c=>c.username==='carl.taboada');assert.ok(c);
 let signed=await post({action:'login',username:c.username,password:c.password});assert.equal(signed.status,200);
 let cookie=signed.headers.get('set-cookie').split(';')[0];assert.match(signed.headers.get('set-cookie'),/HttpOnly/);
 assert.equal((await runtime.dispatchFetch('https://racketeers.example/api/state',{headers:{cookie,'x-organizer-pin':'session'}})).status,401);
 const changed=await post({action:'update',currentPassword:c.password,password:'a new long private password'},cookie);assert.equal(changed.status,200);
 signed=await post({action:'login',username:c.username,password:'a new long private password'});assert.equal(signed.status,200);cookie=signed.headers.get('set-cookie').split(';')[0];
 const get=await runtime.dispatchFetch('https://racketeers.example/api/state',{headers:{cookie,'x-organizer-pin':'session'}});assert.equal(get.status,200);const state=await get.json();assert.equal(state.organizer,true);
 const pollUrl = 'https://racketeers.example/api/state?sinceRevision='+state.revision;
 const unchanged = await runtime.dispatchFetch(pollUrl,{headers:{cookie,'x-organizer-pin':'session'}});
 assert.equal(unchanged.status,204);
 assert.equal(await unchanged.text(),'');
 assert.equal((await runtime.dispatchFetch(pollUrl,{headers:{'x-organizer-pin':'session'}})).status,401);
 assert.equal((await runtime.dispatchFetch(pollUrl)).status,200);
 assert.equal(state.state.paymentProofShareKey,undefined);
 assert.equal(state.state.organizerPinHash,undefined);
 assert.equal((await runtime.dispatchFetch(await exportLink('session',cookie))).status,200);
 assert.equal((await runtime.dispatchFetch('https://racketeers.example/api/state?backup=1',{headers:{cookie,'x-organizer-pin':'session'}})).status,200);
 const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aS1sAAAAASUVORK5CYII=','base64');
 const text=Buffer.alloc(12*1024*1024,65);
 text.write('tEXtFixture\0');
 const size=Buffer.alloc(4), checksum=Buffer.alloc(4);
 size.writeUInt32BE(text.length-4);checksum.writeUInt32BE(crc32(text));
 const sponsor=Buffer.concat([png.subarray(0,-12),size,text,checksum,png.subarray(-12)]);
 const uploaded=await runtime.dispatchFetch('https://racketeers.example/api/sponsors',{
  method:'POST',headers:{cookie,'x-organizer-pin':'session','x-sponsor-size':String(sponsor.length),'content-type':'image/png'},body:sponsor,
 });
 assert.equal(uploaded.status,201);
 const {image}=await uploaded.json();
 const stored=await r2.get(`sponsors/${image.id}.png`);
 assert.equal(stored.size,sponsor.length);
 assert.deepEqual(Buffer.from(await stored.arrayBuffer()),sponsor);
 for(const path of ['/api/state','/api/payment-settings','/api/sponsors','/api/demo']){const response=await runtime.dispatchFetch('https://racketeers.example'+path,{method:path==='/api/state'?'GET':'POST',headers:{'x-organizer-pin':'12345678','content-type':'application/json'},...(path==='/api/state'?{}:{body:'{}'})});assert.equal(response.status,401,path);}
 const registrationClosesAt='2026-11-29T08:30';
 const paidIds=new Set([registration.id,registration.partnerId]);
 const registrations=state.state.registrations.map(player=>paidIds.has(player.id)?{...player,paid:true}:player);
 const save=await runtime.dispatchFetch('https://racketeers.example/api/state',{method:'PUT',headers:{'content-type':'application/json',cookie,'x-organizer-pin':'session'},body:JSON.stringify({state:{...state.state,registrations,venue:'Fictional venue',registrationClosesAt,organizerAccountsEnabled:false},expectedRevision:state.revision})});assert.equal(save.status,200);
 assert.deepEqual((await save.json()).state.registrations.filter(player=>player.paid).map(player=>player.id),[...paidIds]);
 const changedPoll = await runtime.dispatchFetch(pollUrl,{headers:{cookie,'x-organizer-pin':'session'}});
 assert.equal(changedPoll.status,200);
 assert.equal((await changedPoll.json()).revision,state.revision+1);
 const audit=await runtime.dispatchFetch('https://racketeers.example/api/organizers?audit=1',{headers:{cookie}});assert.equal(audit.status,200);const events=(await audit.json()).events;
 assert.ok(events.some(e=>e.username===c.username&&e.action.includes('Confirm payment for 2 player entries')&&e.action.includes('venue')&&e.action.includes('registration deadline')&&e.outcome==='Succeeded'));
 const organizerHeaders={cookie,'x-organizer-pin':'session'};
 const currentBackup=await (await runtime.dispatchFetch('https://racketeers.example/api/state?backup=1',{headers:organizerHeaders})).json();
 const resetBody={action:'resetGames',confirmation:'RESET GAMES',expectedRevision:currentBackup.revision,backupDigest:currentBackup.digest};
 const resetGames=(body,headers=organizerHeaders)=>runtime.dispatchFetch('https://racketeers.example/api/state',{method:'POST',headers:{...headers,'content-type':'application/json'},body:JSON.stringify(body)});
 assert.equal((await resetGames(resetBody,{})).status,401);
 assert.equal((await resetGames({...resetBody,confirmation:'RESET'})).status,400);
 assert.equal((await resetGames({...resetBody,backupDigest:'stale'})).status,400);
 assert.equal((await resetGames({...resetBody,expectedRevision:state.revision})).status,409);
 const resetResult=await resetGames(resetBody);
 assert.equal(resetResult.status,200);
 const resetData=await resetResult.json();
 assert.equal(resetData.revision,currentBackup.revision+1);
 const resetMatch=resetData.state.matches.find(game=>game.id===match.id);
 assert.equal(resetMatch.court,null);
 assert.notEqual(resetMatch.pin,match.pin);
 assert.ok(resetData.state.registrations.filter(player=>paidIds.has(player.id)).every(player=>player.paid));
 const resetAudit=await (await runtime.dispatchFetch('https://racketeers.example/api/organizers?audit=1',{headers:{cookie}})).json();
 assert.ok(resetAudit.events.some(e=>e.username===c.username&&e.action==='Reset all games and release their courts'&&e.outcome==='Succeeded'));
 const publicState=await runtime.dispatchFetch('https://racketeers.example/api/state');const publicData=await publicState.json();assert.equal(publicData.state.organizerAccountsEnabled,true);assert.equal(publicData.state.registrations.length,0);assert.equal(publicData.state.registrationClosesAt,registrationClosesAt);
 assert.equal((await runtime.dispatchFetch('https://racketeers.example/api/demo',{method:'POST',headers:{cookie,'x-organizer-pin':'session'}})).status,200);
 assert.equal((await post({action:'logout'},cookie)).status,200);
 assert.equal((await runtime.dispatchFetch('https://racketeers.example/api/state',{headers:{cookie,'x-organizer-pin':'session'}})).status,401);
 const viewer=credentials.find(c=>c.username==='racketeers');signed=await post({action:'login',username:viewer.username,password:viewer.password});cookie=signed.headers.get('set-cookie').split(';')[0];
 assert.equal((await post({action:'update',currentPassword:viewer.password,password:'viewer long private password'},cookie)).status,200);
 signed=await post({action:'login',username:'racketeers',password:'viewer long private password'});cookie=signed.headers.get('set-cookie').split(';')[0];
 const verify=await runtime.dispatchFetch('https://racketeers.example/api/state',{method:'POST',headers:{cookie,'content-type':'application/json'},body:JSON.stringify({action:'verifyOrganizer',pin:'session'})});assert.equal(verify.status,200);
 const viewed=await runtime.dispatchFetch('https://racketeers.example/api/state',{headers:{cookie,'x-organizer-pin':'session'}});
 assert.equal(viewed.status,200);
 const view=(await viewed.json()).state;
 assert.ok(view.registrations.length);
 assert.ok(view.registrations.every(r=>!r.registrationPinHash&&!r.registrationPinRecovery));
 assert.equal(view.matches.find(m=>m.id===match.id)?.pin,'');
 assert.equal(view.paymentProofShareKey,undefined);
 assert.equal(view.umpirePinHash,undefined);
 assert.equal((await runtime.dispatchFetch('https://racketeers.example/api/state?backup=1',{headers:{cookie,'x-organizer-pin':'session'}})).status,403);
 assert.equal((await resetGames({...resetBody,expectedRevision:resetData.revision},{cookie,'x-organizer-pin':'session'})).status,403);
 assert.equal((await resetGames({action:'changeTournamentPhase',phase:'registration',expectedRevision:resetData.revision},{cookie,'x-organizer-pin':'session','cf-connecting-ip':'203.0.113.13'})).status,403);
 for(const action of ['verifyMatch','viewRegistrationPin']){
  assert.equal((await runtime.dispatchFetch('https://racketeers.example/api/state',{method:'POST',headers:{cookie,'x-organizer-pin':'session','content-type':'application/json'},body:JSON.stringify({action,pin:match.pin,registrationId:registration.id})})).status,403);
 }
 for(const path of ['/api/state','/api/sponsors','/api/payment-settings','/api/payment-proof','/api/payment-details','/api/demo']){const result=await runtime.dispatchFetch('https://racketeers.example'+path,{method:'POST',headers:{cookie,'x-organizer-pin':'session','x-umpire-pin':'12345678','content-type':'application/json','cf-connecting-ip':'203.0.113.12'},body:JSON.stringify({action:'changeUmpirePin',newPin:'87654321'})});assert.equal(result.status,403,path);}
});
