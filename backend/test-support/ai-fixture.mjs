import assert from 'node:assert/strict';
import {createApp} from '../src/app.mjs';
import {loadConfig} from '../src/config.mjs';
import {SqliteStorage} from '../src/storage/sqlite.mjs';
import {PersonalStorage} from '../src/storage/personal.mjs';
import {credentialDigest} from '../src/v1/auth.mjs';

export const NOW = Date.parse('2026-12-16T04:00:00.000Z');
export const DAY = 86_400_000;
export const REAL = 'SS-CHAMBER-B01';
export const TOKEN = 'a'.repeat(43);
export const SECOND = 'b'.repeat(43);
export const DEMO = 'c'.repeat(43);
export const chat = '/ai/chat?view=enhanced';
export const stream = '/ai/chat/stream';
export const iso = ms => new Date(ms).toISOString();
export const completion = content => Response.json({choices:[{message:{content}}]});

// All REAL labels here are fixtures. No broker, model provider, or deployment database.
export async function setup(t, {fetchImpl, timeoutSignal, bound = NOW-15*DAY, planted = bound, databasePath = ':memory:'} = {}) {
  let time = NOW;
  const clock = () => time;
  const storage = new SqliteStorage(databasePath);
  const store = new PersonalStorage(storage,clock);
  const env = fetchImpl ? {SPROUTSYNC_AI_API_KEY:'mock-key', SPROUTSYNC_AI_MODEL:'mock-model',
    SPROUTSYNC_AI_BASE_URL:'https://test.example.invalid/v1'} : {};
  const app = await createApp({storage,clock,startMqtt:false,config:loadConfig(env),timeoutSignal,
    fetchImpl:fetchImpl ?? (async () => assert.fail('unexpected fetch'))});
  t.after(() => app.close());
  const at = iso(bound);
  for (const [id,token] of [['owner',TOKEN],['second',SECOND],['sproutsync-demo',DEMO]]) {
    if (token === DEMO) store.getDemoUser(at);
    else store.upsertWechatUser({id,appId:'test',openid:'private-'+id,nickname:null,at});
    store.saveSession({userId:id,tokenHash:credentialDigest(token),at,expiresAt:iso(NOW+100*DAY),
      authMethod:token === DEMO ? 'DEMO' : 'WECHAT_MINI'});
  }
  store.claimChamber(REAL,'owner',at,false);
  store.savePlant('owner',{plantName:'沐芽',species:'绿萝'},iso(planted));
  const headers = token => token ? {authorization:`Bearer ${token}`} : {};
  function inject(method, path, payload, token=TOKEN) {
    return app.inject({method,url:'/api/v1'+path,payload,headers:headers(token)});
  }
  async function http(method,path,payload,status=200,token=TOKEN) {
    const response = await inject(method,path,payload,token);
    assert.equal(response.statusCode,status,`${method} ${path}: ${response.body}`);
    return response.json();
  }
  function save(senderId,seq,data,{kind='telemetry',quality={},source='REAL',at=NOW,retain=false,
    bootId='test-'+senderId,requestId}={}) {
    return storage.saveValidMessage(`sproutsync/v1/${kind}/${senderId}`,{
      schemaVersion:1,senderId,seq,source,kind,uptimeMs:500,bootId,data,quality,...(requestId && {requestId})
    },at,{retain,qos:1});
  }
  function command(seq,at,status,{action='WATER_ONCE',duration=5000,reason='OK',userId='owner',retain=false}={}) {
    const requestId = 'command-'+seq;
    storage.commands.insert({requestId,issuedAtMs:at,data:{action,lightOn:true}},{userId,chamberId:REAL,origin:'MP'});
    if (status) save('B',seq,{action,status,reasonCode:reason,actualDurationMs:duration},
      {kind:'ack',at:at+6000,retain,requestId});
  }
  return {app,storage,store,db:storage.database,inject,http,save,command,advance:ms=>{time+=ms;}};
}

export function parseStream(response) {
  assert.equal(response.statusCode,200,response.body);
  assert.equal(response.headers['content-type'],'text/event-stream; charset=utf-8');
  assert.equal(response.headers['cache-control'],'no-store, no-transform');
  assert.equal(response.headers['x-accel-buffering'],'no');
  assert.doesNotMatch(response.body,/[^\x20-\x7e\n]/u);
  assert.ok(response.body.endsWith('\n\n'));
  const events = response.body.trimEnd().split('\n\n').filter(s=>s!==': ping').map((s,i)=>{
    assert.match(s,/^event: chat\ndata: \{.*\}$/);
    const event = JSON.parse(s.split('data: ')[1]);
    assert.equal(event.seq,i+1);
    return event;
  });
  return {events, text:events.filter(e=>e.phase==='delta').map(e=>e.text).join(''), last:events.at(-1)};
}
