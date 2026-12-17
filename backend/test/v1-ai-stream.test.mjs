import assert from 'node:assert/strict';
import test from 'node:test';
import {EventEmitter} from 'node:events';
import {setTimeout as delay} from 'node:timers/promises';
import {createChatStream, chatFrame} from '../src/v1/advisor-stream.mjs';
import {readUpstreamStream} from '../src/v1/upstream.mjs';
import {chat,parseStream,setup,stream,TOKEN} from '../test-support/ai-fixture.mjs';

const frame = (content,finish_reason=null) =>
  'data: '+JSON.stringify({choices:[{delta:{content},finish_reason}]})+'\r\n\r\n';
const end = 'data: [DONE]\n\n';
const response = text => new Response(text,{headers:{'content-type':'text/event-stream'}});
const question = '我喜欢晚上浇水，如何养护？';

test('POST streams actual OpenAI SSE deltas, split UTF-8 and CRLF at every byte, ordered ASCII frames, pending and completed replay', async t=>{
  const inputs = [];
  const {inject,http} = await setup(t,{fetchImpl:async (url,options)=>{
    const parts = ': upstream\r\n\r\ndata: {"choices":[{"delta":{"role":"assistant","reasoning_content":"不可见"}}]}\n\n'+
      'data: {"choices":[\ndata: {"delta":{"content":"你好🌱"}}]}\n\n'+
      frame('\n第二行 "soil" \\')+frame('🍃')+frame('完成','stop')+end;
    inputs.push({url,options});
    return response(new ReadableStream({start(controller) {
      for (const byte of Buffer.from(parts)) controller.enqueue(Uint8Array.of(byte));
      controller.close();
    }}));
  }});
  const input = {question,clientTurnId:'stream-one'};
  const {events,text,last} = parseStream(await inject('POST',stream,input));
  assert.equal(inputs.length,1);
  assert.equal(inputs[0].options.redirect,'error');
  assert.equal(inputs[0].url.pathname,'/v1/chat/completions');
  assert.equal(JSON.parse(inputs[0].options.body).stream,true);
  assert.deepEqual(events.map(e=>e.phase),['context','thinking','delta','delta','delta','delta','memory','done']);
  assert.equal(events[0].label,'正在读取沐芽档案与近期记录…');
  assert.equal(events[1].evidenceCount,last.evidence.length);
  assert.deepEqual(events[1].evidence,last.evidence);
  assert.equal(text,'你好🌱\n第二行 "soil" \\🍃完成');
  assert.equal(last.degraded,false);
  assert.equal(last.model,'mock-model');
  assert.equal(last.applyMode,'advisory_only');
  assert.equal(last.finishReason,'stop');
  assert.equal(last.source,'REAL');
  assert.equal(last.conversationId,events[0].conversationId);
  assert.equal(last.messageId,events[0].messageId);
  assert.ok(!Object.hasOwn(last,'reply'));
  assert.equal(events.at(-2).status,'pending');
  assert.deepEqual(events.at(-2).candidate,last.memoryCandidates[0]);
  assert.equal(last.memoryCandidates[0].memoryKey,'watering_time');
  assert.equal((await http('GET','/ai/memories')).memories[0].status,'pending');
  const replay = await http('POST',chat,input);
  const {seq,phase,...completed} = last;
  assert.deepEqual(replay,{...completed,reply:text});
  const sseReplay = parseStream(await inject('POST',stream,input));
  assert.deepEqual(sseReplay.last,{...last,seq:sseReplay.events.length});
  assert.equal(sseReplay.text,text);
  assert.equal(inputs.length,1);
  assert.equal((await http('GET','/ai/conversations/'+last.conversationId+'/messages')).messages[1].content,text);
});

test('honest local phrases for missing key, upstream HTTP/JSON/empty/timeout failures before first token',async t=>{
  const cases = [
    undefined, async ()=>new Response('secret',{status:429}), async ()=>response('data: {bad}\n\n'),
    async ()=>response(end), async ()=>response(new ReadableStream({start(){}}))
  ];
  for (const fetchImpl of cases) {
    const {inject,save} = await setup(t,{fetchImpl,timeoutSignal:()=>AbortSignal.timeout(15)});
    save('A',1,{soilRaw:1432},{quality:{soil:'calibrating'}});
    const hold = setTimeout(()=>{},1000);
    try {
      const {events,text,last} = parseStream(await inject('POST',stream,{question:'土壤湿度如何？'}));
      const chunks = events.filter(e=>e.phase==='delta');
      assert.ok(chunks.length>1);
      assert.ok(chunks.every(e=>e.degraded===true));
      assert.match(text,/1432/);
      assert.doesNotMatch(text,/%|secret/);
      assert.equal(last.phase,'done');
      assert.equal(last.degraded,true);
      assert.equal(last.model,'local-rules');
      assert.equal(last.finishReason,'stop');
    } finally { clearTimeout(hold); }
  }
});

test('800 Unicode scalars even across surrogate-split model deltas, provider length and early reader cancellation',async t=>{
  let cancelled = false;
  const content = frame('花'.repeat(799))+frame('\ud83c')+frame('\udf31超出内容');
  const {inject} = await setup(t,{fetchImpl:async ()=>response(new ReadableStream({
    start(c){c.enqueue(Buffer.from(content));},cancel(){cancelled=true;}
  }))});
  const {last,text} = parseStream(await inject('POST',stream,{question:'超长回答'}));
  assert.equal(last.finishReason,'length');
  assert.equal(text,'花'.repeat(799)+'🌱');
  assert.equal(cancelled,true);
  const short = await setup(t,{fetchImpl:async()=>response(frame('被截断','length'))});
  assert.equal(parseStream(await short.inject('POST',stream,{question:'很短'})).last.finishReason,'length');
});

test('malformed, truncated, or error frames after partial output do not append a fallback or generate a candidate',async t=>{
  const buffers = ['', 'data: invalid\n\n','data: {"error":{"message":"private"}}\n\n'];
  for (const tail of buffers) {
    const {inject,http,db} = await setup(t,{fetchImpl:async ()=>response(frame('已经开始')+tail)});
    const input = {question,clientTurnId:'partial'};
    const {last,text,events} = parseStream(await inject('POST',stream,input));
    assert.deepEqual(events.map(e=>e.phase),['context','thinking','delta','error']);
    assert.equal(last.retryable,true);
    assert.equal(last.code,'STREAM_INTERRUPTED');
    assert.doesNotMatch(last.message,/private/);
    assert.equal(text,'已经开始');
    const row = db.prepare("SELECT status,content,finish_reason AS reason FROM ai_messages WHERE role='assistant'").get();
    assert.deepEqual({...row},{status:'interrupted',content:text,reason:'interrupted'});
    assert.deepEqual((await http('GET','/ai/memories')).memories,[]);
    assert.equal((await http('POST',stream,input,409)).code,'TURN_INTERRUPTED');
  }
});

test('parser bounds unfinished input, rejects malformed UTF-8, and accepts a [DONE] terminator with no finish_reason',async ()=>{
  const parse = bytes => Array.fromAsync(readUpstreamStream(async()=>response(bytes),'https://example.invalid',{}));
  assert.deepEqual(await parse(frame('一片叶子')+end),[{text:'一片叶子'},{finishReason:'stop'}]);
  await assert.rejects(parse('data: '+'x'.repeat(70000)));
  await assert.rejects(parse(Uint8Array.of(0xff)));
  assert.equal(chatFrame({text:'绿🌱\n'}),'event: chat\ndata: {"text":"\\u7eff\\ud83c\\udf31\\n"}\n\n');
});

test('SSE preserves configured headers, waits for drain, emits idle comments, and detaches listeners',async ()=>{
  const raw = new EventEmitter();
  const chunks = [];
  raw.writeHead = (status,headers)=>{raw.status=status;raw.headers=headers;};
  raw.write = data=>{
    chunks.push(data);
    raw.writableNeedDrain = chunks.length===1;
    return !raw.writableNeedDrain;
  };
  raw.end = ()=>{raw.writableEnded=true;};
  const send = createChatStream({addHook(){}},5);
  const reply = {raw,hijack(){this.sent=true;},getHeaders:()=>({'access-control-allow-origin':'https://example.invalid','content-length':20})};
  let drained = false;
  await send(reply,async emit=>{
    const pending = emit({phase:'context'}).then(()=>{drained=true;});
    await delay(15);
    assert.equal(drained,false);
    assert.equal(chunks.length,1);
    raw.writableNeedDrain=false;
    raw.emit('drain');
    await pending;
    await delay(20);
    await emit({phase:'done'});
  });
  assert.ok(reply.sent && raw.writableEnded && drained);
  assert.equal(raw.headers['access-control-allow-origin'],'https://example.invalid');
  assert.equal(raw.headers['content-length'],undefined);
  assert.ok(chunks.includes(': ping\n\n'));
  assert.match(chunks.at(-1),/"seq":2,"phase":"done"/);
  assert.equal(raw.listenerCount('close')+raw.listenerCount('error')+raw.listenerCount('drain'),0);
});

test('loopback disconnect after the first token aborts the upstream reader and releases the conversation', {timeout:6000},async t=>{
  const cancelled = Promise.withResolvers();
  let upstreamSignal;
  const {app,db,http} = await setup(t,{fetchImpl:async(url,options)=>{
    upstreamSignal=options.signal;
    return response(new ReadableStream({
      start(c){c.enqueue(Buffer.from(frame('开始输出')));},
      cancel(){cancelled.resolve();}
    }));
  }});
  const address = await app.listen({port:0,host:'127.0.0.1'});
  const controller = new AbortController();
  const res = await fetch(address+'/api/v1'+stream,{method:'POST',signal:controller.signal,
    headers:{'content-type':'application/json',authorization:'Bearer '+TOKEN},body:JSON.stringify({question})});
  assert.equal(res.status,200);
  const reader = res.body.getReader();
  let output = '';
  while (!output.includes('"phase":"delta"')) {
    const {done,value} = await reader.read();
    assert.equal(done,false);
    output += Buffer.from(value).toString('ascii');
  }
  assert.equal(db.isTransaction,false);
  controller.abort();
  await cancelled.promise;
  assert.ok(upstreamSignal.aborted);
  await delay(20);
  const row = db.prepare("SELECT conversation_id AS id,status,finish_reason AS reason FROM ai_messages WHERE role='assistant'").get();
  assert.equal(row.status,'interrupted');
  assert.equal(row.reason,'cancelled');
  assert.deepEqual((await http('GET','/ai/memories')).memories,[]);
  const retry = await http('POST',chat,{question:'不要绕过保护',conversationId:row.id});
  assert.equal(retry.finishReason,'stop');
});
