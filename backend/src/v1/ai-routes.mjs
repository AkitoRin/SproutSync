import {AiMemoryStorage} from '../storage/ai-memory.mjs';
import {advisorAccess, historyFor, requireScope} from './advisor-context.mjs';
import {createChatStream} from './advisor-stream.mjs';
import {createEnhancedAdvisor} from './enhanced-advisor.mjs';
import {jsonBody, objectSchema} from './request-body.mjs';
import {RequestError} from './request-error.mjs';

const text = maxLength => ({type:'string',pattern:'^(?=[\\s\\S]*\\S)[^\\u0000]+$',maxLength});
const view = {type:'string'};
const flag = {type:'boolean'};
function strictBody(properties, required = [], optional = false) {
  const options = jsonBody(properties,required,{optional,strictProperties:true});
  if (!optional) options.schema.body.minProperties = 1;
  return options;
}

export function registerAiRoutes(app, services, schemas) {
  const {repository, clock, advisor, personalization} = services;
  const memory = new AiMemoryStorage(repository, clock);
  const deps = {...services, memory};
  const {source} = schemas;
  const chatBody = objectSchema({...schemas.chat, conversationId:{...text(128),nullable:true},clientTurnId:text(128)},['question']);
  const optionalSource = {querystring:objectSchema({source})};
  const scoped = options => ({...options,schema:{...options.schema,...optionalSource}});
  const access = request => advisorAccess(deps, request, request.query.source);
  const owner = request => requireScope(access(request));
  function validateChat(request) {
    const body = request.body;
    if (typeof body?.question !== 'string' || !body.question.isWellFormed() || body.question.includes('\0') ||
        (body.conversationId != null && typeof body.conversationId !== 'string') ||
        (Object.hasOwn(body,'clientTurnId') && typeof body.clientTurnId !== 'string')) {
      throw new RequestError(400,'INVALID_REQUEST','请检查问题和会话标识');
    }
  }

  app.register(async api => {
    const enhanced = createEnhancedAdvisor(deps, createChatStream(api));
    const parseJson = api.getDefaultJsonParser('error','error');
    api.removeContentTypeParser('application/json');
    api.addContentTypeParser('application/json',{parseAs:'string'}, (request, body, done) => {
      if (!body.length && request.routeOptions.config.allowEmptyJson) return done(null, undefined);
      return parseJson(request,body,done);
    });
    api.setErrorHandler((error,request,reply) => {
      if (error instanceof RequestError) {
        if (error.statusCode === 401) reply.header('WWW-Authenticate','Bearer');
        return reply.code(error.statusCode).send({error:error.message,code:error.code});
      }
      if (error.statusCode >= 400 && error.statusCode < 500) return reply.send(error);
      request.log.error({code:error.code},'AI request failed');
      return reply.code(500).send({error:'暂时无法处理请求',code:'INTERNAL_ERROR'});
    });
    api.addHook('onRequest', async (request,reply) => {
      if (!request.routeOptions.config.legacy || request.query.view === 'enhanced') reply.header('Cache-Control','no-store');
    });
    api.get('/ai/advice', {config:{legacy:true},schema:{querystring:objectSchema({...schemas.advice,view})}},
      (request,reply) => request.query.view === 'enhanced' ? enhanced.advice(request) :
        advisor.advice(request.query,personalization(request,reply)));
    api.post('/ai/chat', {config:{legacy:true},schema:{body:chatBody,querystring:objectSchema({view})},
      async preValidation(request) { if (request.query.view === 'enhanced') validateChat(request); }},
      (request,reply) => request.query.view === 'enhanced' ? enhanced.chat(request,reply,false) :
        advisor.chat(request.body,personalization(request,reply)));
    api.post('/ai/chat/stream', {schema:{body:chatBody},async preValidation(request) { validateChat(request); }},
      (request,reply) => enhanced.chat(request,reply,true));

    api.get('/care/history', {schema:{querystring:objectSchema({source,
      days:{type:'integer',enum:[7,14,30]},limit:{type:'integer',minimum:1,maximum:100}})}}, async request => {
      const {days=7,limit=30} = request.query;
      return historyFor(deps,access(request),clock(),{days,limit});
    });

    api.get('/ai/conversations', {schema:optionalSource}, async request => {
      const {scope} = access(request);
      return {conversations:scope ? memory.conversations(scope) : []};
    });
    api.post('/ai/conversations', scoped(strictBody({title:text(60)},[],true)), async request => {
      const current = access(request);
      const scope = requireScope(current);
      if (!current.preferences.historyEnabled) throw new RequestError(409,'HISTORY_DISABLED','已关闭聊天历史');
      return {conversation:memory.transaction(() => memory.createConversation(scope,request.body.title))};
    });
    api.get('/ai/conversations/:id/messages', {schema:optionalSource}, async request =>
      memory.messages(owner(request),request.params.id));
    api.delete('/ai/conversations/:id', {schema:optionalSource, config:{allowEmptyJson:true}}, async request => {
      memory.deleteConversation(owner(request),request.params.id);
      return {ok:true};
    });

    api.get('/ai/memories', {schema:optionalSource}, async request => {
      const {scope} = access(request);
      return {memories:scope ? memory.memories(scope) : []};
    });
    api.post('/ai/memories', scoped(strictBody({memoryKey:text(64),content:text(120)},['content'])), async request => {
      const scope = owner(request);
      const {memoryKey,content} = request.body;
      return {memory:memory.transaction(() => memory.saveMemory(scope,{memoryKey:memoryKey?.trim(),content:content.trim()}))};
    });
    api.patch('/ai/memories/:id', scoped(strictBody({status:{type:'string',enum:['active','disabled']},content:text(120)})),
      async request => {
        const scope = owner(request);
        if (request.body.content) request.body.content = request.body.content.trim();
        return {memory:memory.transaction(() => memory.updateMemory(scope,request.params.id,request.body))};
      });
    api.delete('/ai/memories/:id', {schema:optionalSource,config:{allowEmptyJson:true}}, async request => {
      const scope = owner(request);
      memory.transaction(() => memory.updateMemory(scope,request.params.id,null));
      return {ok:true};
    });
    api.get('/ai/preferences', {schema:optionalSource}, async request => access(request).preferences);
    api.patch('/ai/preferences', scoped(strictBody({historyEnabled:flag,memoryEnabled:flag,autoSuggestMemory:flag})),
      async request => memory.savePreferences(owner(request).userId,request.body));
  },{prefix:'/api/v1'});
}
