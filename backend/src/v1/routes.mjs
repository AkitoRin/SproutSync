import {createAdvisorService} from './advisor.mjs';
import {careAnalytics} from './analytics.mjs';
import {readUpstreamJson} from './upstream.mjs';
import {createWeatherService} from './weather.mjs';

const source = {enum: ['REAL', 'SIM']};
const namedText = {type: 'string', maxLength: 100};
const location = {
  lat: {type: 'number', minimum: -90, maximum: 90},
  lon: {type: 'number', minimum: -180, maximum: 180},
  city: namedText
};
const plant = {plantName: namedText, species: namedText};
const nonblankText = {type: 'string', pattern: '\\S'};
const objectSchema = (properties, required = []) => ({
  type: 'object', additionalProperties: false, properties, required
});

export function registerV1Routes(app, {config, repository, fetchImpl, clock, timeoutSignal}) {
  const upstream = (url, options) => readUpstreamJson(fetchImpl, url, options);
  const getWeather = createWeatherService({config, clock, timeoutSignal, upstream});
  const advisor = createAdvisorService({config, repository, clock, timeoutSignal, upstream, getWeather});

  app.get('/api/v1/weather', {schema: {querystring: objectSchema(location)}}, request => getWeather(request.query));
  app.get('/api/v1/ai/advice', {
    schema: {querystring: objectSchema({source, ...plant, ...location})}
  }, request => advisor.advice(request.query));
  app.post('/api/v1/ai/chat', {
    schema: {body: objectSchema({
      source, ...plant,
      question: {...nonblankText, maxLength: 2000},
      history: {type: 'array', items: objectSchema({
        role: {enum: ['user', 'assistant']}, content: {...nonblankText, maxLength: 4000}
      }, ['role', 'content'])},
      weather: {anyOf: [objectSchema({
        city: namedText, label: namedText, source: namedText,
        temp: {type: ['number', 'null']}, humidity: {type: ['number', 'null'], minimum: 0, maximum: 100}
      }), {type: 'null'}]}
    }, ['question'])}
  }, request => advisor.chat(request.body));
  app.get('/api/v1/analytics', {
    schema: {querystring: objectSchema({days: {type: 'integer', enum: [7, 30]}, source})}
  }, request => careAnalytics(repository, {...request.query, now: clock(), maxAgeMs: config.observationMaxAgeMs}));
}
