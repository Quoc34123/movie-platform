// Authored contract subset, not provider certification. Public fixture token only.
const http = require('node:http');
const movie = require('./sintel.json');
const series = require('./series.json');
http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const reply = (status, body, headers = {}) => { res.writeHead(status, {'Content-Type':'application/json', ...headers}); res.end(JSON.stringify(body)); };
  if (req.headers.authorization !== 'Bearer fixture-token') return reply(401, {status_message:'Invalid fixture token'});
  if (req.method !== 'GET') return reply(501, {status_message:'Unsupported fixture operation'});
  if (url.pathname === '/3/tv/77') return reply(200, series.tv);
  if (url.pathname === '/3/tv/77/season/1') return reply(200, series.seasons[1]);
  if (url.pathname === '/3/tv/77/season/2') return reply(200, series.seasons[2]);
  if (url.pathname === '/3/search/tv') {
    const q = url.searchParams.get('query') || '';
    if (q === 'rate-limit') return reply(429, {status_message:'Fixture rate limit'}, {'Retry-After':'3'});
    const page = Number(url.searchParams.get('page') || 1);
    const match = q.toLowerCase().includes('fixture');
    return reply(200, {page, total_pages:match ? 1 : 0, results:page === 1 && match ? [series.tv] : []});
  }
  if (url.pathname === '/3/movie/45745') return reply(200, movie);
  if (/^\/3\/movie\/\d+$/.test(url.pathname)) return reply(404, {status_message:'Not found'});
  if (url.pathname === '/3/search/movie') {
    const q = url.searchParams.get('query') || '';
    if (q === 'rate-limit') return reply(429, {status_message:'Fixture rate limit'}, {'Retry-After':'3'});
    if (q === 'unavailable') return reply(503, {status_message:'Fixture unavailable'});
    const page = Number(url.searchParams.get('page') || 1);
    return reply(200, {page, total_pages:q.toLowerCase().includes('sintel') ? 1 : 0, results:page === 1 && q.toLowerCase().includes('sintel') ? [movie] : []});
  }
  return reply(501, {status_message:'Unsupported fixture operation'});
}).listen(Number(process.env.PORT || 4501), '0.0.0.0');
