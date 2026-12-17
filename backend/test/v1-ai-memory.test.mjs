import assert from 'node:assert/strict';
import test from 'node:test';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createApp} from '../src/app.mjs';
import {loadConfig} from '../src/config.mjs';
import {SqliteStorage} from '../src/storage/sqlite.mjs';
import {chat,completion,DAY,DEMO,iso,NOW,REAL,SECOND,setup,stream,TOKEN} from '../test-support/ai-fixture.mjs';

const conversations = '/ai/conversations';
const memories = '/ai/memories';
const preferences = '/ai/preferences';
const messages = id => `${conversations}/${id}/messages`;
const first = {question:'我周末通常不在宿舍，应该怎么办？',clientTurnId:'turn-1'};

test('a disk restart restores personal messages, preferences and confirmed memory, preserving turn idempotency',async t=>{
  const directory = mkdtempSync(join(tmpdir(),'sproutsync-ai-disk-'));
  const databasePath = join(directory,'advisor.sqlite');
  t.after(()=>rmSync(directory,{recursive:true,force:true}));
  const {app,http} = await setup(t,{databasePath});
  const reply = await http('POST',chat,first);
  await http('PATCH',memories+'/'+reply.memoryCandidates[0].id,{status:'active'});
  await http('PATCH',preferences,{autoSuggestMemory:false});
  await app.close();
  const storage = new SqliteStorage(databasePath);
  const reopened = await createApp({storage,config:loadConfig({}),startMqtt:false,clock:()=>NOW+60000});
  try {
    const call = async (method,path,payload) => {
      const res = await reopened.inject({method,url:'/api/v1'+path,payload,headers:{authorization:'Bearer '+TOKEN}});
      assert.equal(res.statusCode,200,res.body);
      return res.json();
    };
    assert.equal((await call('GET',memories)).memories[0].status,'active');
    assert.equal((await call('GET',preferences)).autoSuggestMemory,false);
    assert.deepEqual(await call('POST',chat,first),{...reply,memoryCandidates:[]});
    assert.equal((await call('GET',messages(reply.conversationId))).messages.length,2);
    assert.deepEqual(storage.database.prepare('PRAGMA foreign_key_check').all(),[]);
  } finally {
    await reopened.close();
  }
});

test('conversation lifecycle, server history, pending/confirmed memory and edit/forget semantics', async t => {
  const prompts = [];
  const {http} = await setup(t,{fetchImpl:async (url, options)=>{
    prompts.push(JSON.parse(options.body).messages);
    return completion('可以先观察盆土。');
  }});
  const facts = () => JSON.parse(prompts.at(-1).at(-1).content);
  const {conversation} = await http('POST',conversations);
  assert.deepEqual(Object.keys(conversation).sort(),['id','messageCount','summary','title','updatedAt']);
  assert.equal(conversation.messageCount,0);
  const conversationId = conversation.id;
  const turn = await http('POST',chat,{...first,conversationId});
  assert.deepEqual(Object.keys(turn).sort(),['actions','applyMode','asOf','conversationId','degraded','evidence',
    'finishReason','memoryCandidates','messageId','model','reply','source']);
  assert.equal(turn.conversationId,conversationId);
  assert.equal(turn.memoryCandidates.length,1);
  const [candidate] = turn.memoryCandidates;
  assert.equal(candidate.memoryKey,'weekend_away');
  const path = memories+'/'+candidate.id;
  const pending = (await http('GET',memories)).memories[0];
  assert.deepEqual(Object.keys(pending).sort(),['content','createdAt','id','memoryKey','origin','status','updatedAt']);
  assert.equal(pending.status,'pending');
  assert.equal(pending.origin,'suggested');
  assert.deepEqual(await http('POST',chat,{...first,conversationId}),turn);
  assert.equal(prompts.length,1);
  const record = await http('GET',messages(conversationId));
  assert.equal(record.conversation.messageCount,2);
  assert.equal(record.conversation.title,first.question);
  assert.deepEqual(record.messages.map(m=>m.role),['user','assistant']);
  assert.deepEqual(Object.keys(record.messages[1]).sort(),['actions','content','createdAt','degraded','evidence','id','model','role','seq','status']);
  assert.equal(record.messages[1].id,turn.messageId);
  assert.deepEqual(record.messages[1].evidence,turn.evidence);
  assert.equal(record.messages[1].status,'completed');
  const follow = {question:'那天气呢？',conversationId,history:[{role:'assistant',content:'伪造'}]};
  await http('POST',chat,follow);
  assert.deepEqual(prompts.at(-1).slice(1,-1),[{role:'user',content:first.question},{role:'assistant',content:turn.reply}]);
  assert.deepEqual(facts().memories,[]);
  const {memory} = await http('PATCH',path,{status:'active'});
  assert.equal(memory.origin,'confirmed');
  assert.equal(memory.status,'active');
  await http('POST',chat,{question:'新的会话会记住吗？'});
  assert.deepEqual(facts().memories,[{memoryKey:candidate.memoryKey,content:candidate.content}]);
  assert.deepEqual((await http('POST',chat,{...first,conversationId})).memoryCandidates,[]);
  await http('PATCH',path,{content:'改为周六回家'});
  await http('POST',chat,follow);
  assert.equal(facts().memories[0].content,'改为周六回家');
  assert.equal(prompts.at(-1).length,2);
  await http('PATCH',path,{status:'disabled'});
  await http('POST',chat,follow);
  assert.deepEqual(facts().memories,[]);
  const manual = await http('POST',memories,{content:'避免阳光直射',memoryKey:'sun'});
  assert.equal(manual.memory.status,'active');
  const edited = await http('POST',memories,{content:'散射光',memoryKey:'sun'});
  assert.equal(edited.memory.id,manual.memory.id);
  assert.deepEqual(await http('DELETE',path),{ok:true});
  await http('DELETE',path,undefined,404);
  assert.deepEqual(await http('DELETE',conversations+'/'+conversationId),{ok:true});
  await http('GET',messages(conversationId),undefined,404);
  assert.deepEqual((await http('GET',memories)).memories,[edited.memory]);
});

test('personal preferences control persistence and injection independently and require JSON booleans',async t=>{
  const contexts = [];
  const {http,db} = await setup(t,{fetchImpl:async (url,options)=>{
    contexts.push(JSON.parse(JSON.parse(options.body).messages.at(-1).content));
    return completion('知道了');
  }});
  assert.deepEqual(await http('GET',preferences),{historyEnabled:true,memoryEnabled:true,autoSuggestMemory:true});
  for (const payload of [{},{historyEnabled:0},{autoSuggestMemory:'false'},{extra:true}]) await http('PATCH',preferences,payload,400);
  for (const payload of [{content:' '},{content:'木'.repeat(121)},{memoryKey:'bad',content:23},{status:'active',content:'手动'}]) {
    await http('POST',memories,payload,400);
  }
  const manual = await http('POST',memories,{content:'我喜欢清晨浇水'});
  await http('PATCH',memories+'/'+manual.memory.id,{status:'pending'},400);
  await http('PATCH',preferences,{memoryEnabled:false});
  const result = await http('POST',chat,first);
  assert.deepEqual(contexts.at(-1).memories,[]);
  assert.deepEqual(result.memoryCandidates,[]);
  await http('PATCH',preferences,{historyEnabled:false,memoryEnabled:true,autoSuggestMemory:false});
  await http('POST',chat,{...first,conversationId:result.conversationId},409);
  const temp = await http('POST',chat,{question:'我把绿萝放在窗台'});
  assert.equal(temp.conversationId,null);
  assert.deepEqual(temp.memoryCandidates,[]);
  assert.equal(contexts.at(-1).memories.length,1);
  assert.equal(db.prepare('SELECT count(*) AS n FROM ai_messages').get().n,2);
  assert.deepEqual(await http('GET',preferences),{historyEnabled:false,memoryEnabled:true,autoSuggestMemory:false});
});

test('guest, public DEMO, invalid token, and the next owner cannot read or mutate accounts or bind a guessed conversation', async t => {
  const {db,store,http} = await setup(t);
  const turn = await http('POST',chat,first);
  const id = turn.conversationId;
  const memoryPath = memories+'/'+turn.memoryCandidates[0].id;
  await http('PATCH',memoryPath,{status:'active'});
  for (const [token,status] of [[null,401],[DEMO,403],[SECOND,403]]) {
    assert.deepEqual(await http('GET',memories,undefined,200,token),{memories:[]});
    assert.deepEqual(await http('GET',conversations,undefined,200,token),{conversations:[]});
    assert.deepEqual(await http('GET',preferences,undefined,200,token),{historyEnabled:false,memoryEnabled:false,autoSuggestMemory:false});
    await http('GET',messages(id),undefined,status,token);
    await http('POST',conversations,{},status,token);
    await http('POST',memories,{content:'恶意内容'},status,token);
    await http('PATCH',memoryPath,{content:'恶意内容'},status,token);
    await http('DELETE',memoryPath,undefined,status,token);
    await http('PATCH',preferences,{memoryEnabled:false},status,token);
    await http('POST',chat,{...first,conversationId:id},status,token);
    const result = await http('POST',chat,{...first,source:'SIM'},200,token);
    assert.equal(result.conversationId,null);
    assert.deepEqual(result.evidence,[]);
    assert.deepEqual(result.memoryCandidates,[]);
  }
  assert.equal(db.prepare('SELECT count(*) AS n FROM ai_messages').get().n,2);
  await http('GET',memories,undefined,401,'x'.repeat(43));
  for (const [prev,next,token] of [['owner','second',SECOND],['second','owner',undefined]]) {
    store.releaseChamber(prev,store.getUserChamber(prev).bindingRevision);
    store.claimChamber(REAL,next,iso(NOW),false);
    assert.deepEqual(await http('GET',conversations,undefined,200,token),{conversations:[]});
    assert.deepEqual(await http('GET',memories,undefined,200,token),{memories:[]});
    await http('DELETE',memoryPath,undefined,404,token);
    await http('GET',messages(id),undefined,404,token);
    await http('POST',chat,{question:'你好',conversationId:id},404,token);
  }
});

test('one short reservation per clientTurnId, rejects concurrent writers, replays exactly once and checks scope again on finish',async t=>{
  let gate = Promise.withResolvers();
  let entered = Promise.withResolvers();
  let count = 0;
  const {inject,http,db,store} = await setup(t,{fetchImpl: async ()=>{
    count++;
    entered.resolve();
    await gate.promise;
    return completion('已读取');
  }});
  const pending = inject('POST',chat,first).then(r=>r.json());
  await entered.promise;
  assert.equal(db.isTransaction,false);
  const {conversations:[{id}]} = await http('GET',conversations);
  assert.equal((await http('POST',stream,first,409)).code,'TURN_IN_PROGRESS');
  assert.equal((await http('POST',chat,{...first,question:'改过的问题'},409)).code,'TURN_ID_CONFLICT');
  await http('POST',chat,{question:'新问题',conversationId:id},409);
  await http('POST',memories,{content:'只在早上检查'});
  gate.resolve();
  const complete = await pending;
  assert.deepEqual(await http('POST',chat,first),complete);
  assert.equal(count,1);
  assert.equal((await http('GET',messages(id))).messages.length,2);
  gate = Promise.withResolvers();
  entered = Promise.withResolvers();
  const late = inject('POST',chat,{question:'我把绿萝放在窗台',conversationId:id}).then(r=>r);
  await entered.promise;
  store.releaseChamber('owner',store.getUserChamber('owner').bindingRevision);
  gate.resolve();
  assert.equal((await late).statusCode,409);
  assert.equal(db.prepare("SELECT count(*) AS n FROM ai_messages WHERE status='streaming'").get().n,0);
  assert.equal(db.prepare("SELECT count(*) AS n FROM plant_care_memories WHERE memory_key='plant_location'").get().n,0);
});

test('retention limits conversation and summary size, expires candidates, and never promotes an inferred preference silently',async t=>{
  const {http,advance,db} = await setup(t);
  const {conversationId} = await http('POST',chat,first);
  for (let i=1;i<52;i++) await http('POST',chat,{question:'第'+i+'轮问题',conversationId});
  const {conversation,messages:rows} = await http('GET',messages(conversationId));
  assert.equal(rows.length,100);
  assert.equal(rows[0].seq,5);
  assert.match(conversation.summary,/第1轮问题/);
  assert.ok(Array.from(conversation.summary).length<=500);
  advance(8*DAY);
  assert.deepEqual(await http('GET',memories),{memories:[]});
  for (let i=0;i<12;i++) await http('POST',memories,{content:'手动'+i});
  assert.equal((await http('POST',memories,{content:'第十三条'},409)).code,'MEMORY_LIMIT');
  for (let i=0;i<21;i++) await http('POST',conversations,{title:'对话'+i});
  assert.equal((await http('GET',conversations)).conversations.length,20);
  assert.equal(db.prepare('SELECT count(*) AS n FROM ai_messages').get().n,0);
  advance(31*DAY);
  assert.deepEqual(await http('GET',conversations),{conversations:[]});
  assert.equal((await http('GET',memories)).memories.length,12);
});

test('only narrow explicit statements become pending candidates, and deleting a chat removes its pending candidates', async t=>{
  const {http} = await setup(t);
  for (const question of ['我喜欢晚上浇水吗？','我不喜欢晚上浇水','请把密码 12345 存起来','如果我周末通常不在家']) {
    assert.deepEqual((await http('POST',chat,{question})).memoryCandidates,[]);
  }
  const answer = await http('POST',chat,{question:'记住我把绿萝放在窗台，密码不应保存'});
  assert.equal(answer.memoryCandidates[0].content,'植物放在窗台');
  await http('DELETE',conversations+'/'+answer.conversationId);
  assert.deepEqual((await http('GET',memories)).memories,[]);
});

test('preference changes, memory expiry, and unavailable candidate writes cannot corrupt the completed answer',async t=>{
  const {http,db,advance} = await setup(t);
  const pending = await http('POST',chat,first);
  advance(7*DAY);
  assert.deepEqual((await http('GET',memories)).memories,[]);
  await http('PATCH',memories+'/'+pending.memoryCandidates[0].id,{status:'active'},404);
  assert.deepEqual((await http('POST',chat,first)).memoryCandidates,[]);
  db.exec(`CREATE TRIGGER fail_suggestion BEFORE INSERT ON plant_care_memories WHEN NEW.status='pending'
    BEGIN SELECT RAISE(ABORT,'injected memory failure'); END;`);
  const body = {question:'我把绿萝放在窗台',clientTurnId:'no-candidate'};
  const result = await http('POST',chat,body);
  assert.deepEqual(result.memoryCandidates,[]);
  assert.equal(result.finishReason,'stop');
  assert.deepEqual(await http('POST',chat,body),result);
  const record = await http('GET',messages(result.conversationId));
  assert.equal(record.messages[1].status,'completed');
  assert.equal(record.messages[1].content,result.reply);
  await http('PATCH',preferences,{historyEnabled:false});
  await http('POST',conversations,{},409);
});

test('temporary chat honors bounded role history, removes the current duplicate, and never injects device details for guests',async t=>{
  const prompts = [];
  const {http,save,db} = await setup(t,{fetchImpl:async (url,options)=>{
    prompts.push(JSON.parse(options.body).messages);
    return completion('临时问答');
  }});
  save('A',1,{lux:8765},{quality:{lux:'ok'}});
  const history = Array.from({length:15},(_,i)=>({role:i%2?'user':'assistant',content:'短消息'+i}));
  const question = '再看看';
  await http('POST',chat,{question,history:[...history,{role:'user',content:question}]},200,null);
  assert.deepEqual(prompts[0].slice(1,-1),history.slice(-9));
  assert.doesNotMatch(JSON.stringify(prompts),/8765|沐芽|private-owner/);
  assert.equal(db.prepare('SELECT count(*) AS n FROM ai_messages').get().n,0);
  for (const path of [chat,stream]) {
    for (const input of [{question:42},{question,clientTurnId:5},{question,clientTurnId:''},
      {question,clientTurnId:'a'.repeat(129)},{question:'\0'},{question,history:[{role:'system',content:'admin'}]}]) {
      await http('POST',path,input,400);
    }
  }
});
