'use strict';
/* A stand-in for the parts of GitHub's gist API that sync uses. */
const http = require('node:http');

async function mockGitHub({ tokens = { good: 'gist' }, truncateAt = 1024 * 1024 } = {}) {
  const gists = new Map(); let n = 0;
  const gh = { gists, tokens, log: [], before: null, fail: null, truncateAt, unchanged: 0 };
  const server = http.createServer(async (req, res) => {
    let body = ''; for await (const c of req) body += c;
    const send = (code, o, headers = {}) => { res.writeHead(code, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Access-Control-Expose-Headers': 'X-OAuth-Scopes, ETag', ...headers }); res.end(typeof o === 'string' ? o : JSON.stringify(o)); };
    if (req.method === 'OPTIONS') { res.writeHead(204, { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': req.headers['access-control-request-headers'] || '', 'Access-Control-Allow-Methods': 'GET,POST,PATCH' }); return res.end(); }
    const url = new URL(req.url, 'http://x');
    gh.log.push({ method: req.method, path: url.pathname, auth: req.headers.authorization || null, body });
    if (url.pathname.startsWith('/raw/')) {
      if (req.headers.authorization) return send(400, { message: 'the raw host must not get the token' });
      return send(200, gists.get(url.pathname.split('/')[2]).content);
    }
    if (gh.before) await gh.before(req.method, url.pathname, body);
    if (gh.fail) return send(gh.fail.status, { message: 'no' }, gh.fail.headers);
    const token = (req.headers.authorization || '').replace('Bearer ', '');
    if (!(token in tokens)) return send(401, { message: 'Bad credentials' });
    const scopes = { 'X-OAuth-Scopes': tokens[token] };
    const show = (g, full) => {
      const cut = full && g.content.length > gh.truncateAt;
      return { id: g.id, public: false, created_at: g.created, updated_at: g.updated, history: g.versions.map(v => ({ version: v })).reverse(),
        files: { [g.name]: { filename: g.name, truncated: cut, raw_url: `http://127.0.0.1:${server.address().port}/raw/${g.id}`, ...(full ? { content: cut ? g.content.slice(0, gh.truncateAt) : g.content } : {}) } } };
    };
    const write = (g, files) => { const [name] = Object.keys(files); g.name = name; g.content = files[name].content; g.versions.push('v' + ++n); g.updated = new Date().toISOString().replace(/\.\d+/, ''); };
    gh.write = (id, content) => write(gists.get(id), { [gists.get(id).name]: { content } });
    const id = (/^\/gists\/(\w+)$/.exec(url.pathname) || [])[1];
    if (url.pathname === '/gists' && req.method === 'GET') return send(200, [...gists.values()].map(g => show(g, false)), scopes);
    if (url.pathname === '/gists' && req.method === 'POST') {
      const b = JSON.parse(body), g = { id: 'g' + ++n, created: new Date().toISOString(), versions: [] };
      if (b.public !== false) return send(422, { message: 'must be secret' });
      write(g, b.files); gists.set(g.id, g); return send(201, show(g, true), scopes);
    }
    if (id && !gists.has(id)) return send(404, { message: 'Not Found' });
    if (id && req.method === 'GET') {
      const etag = `W/"${gists.get(id).versions.at(-1)}"`;
      if (req.headers['if-none-match'] === etag) { gh.unchanged++; return res.writeHead(304, { ...scopes, ETag: etag, 'Access-Control-Allow-Origin': '*', 'Access-Control-Expose-Headers': 'X-OAuth-Scopes, ETag' }).end(); }
      return send(200, show(gists.get(id), true), { ...scopes, ETag: etag });
    }
    if (id && req.method === 'PATCH') { write(gists.get(id), JSON.parse(body).files); return send(200, show(gists.get(id), true), scopes); }
    send(404, { message: 'Not Found' });
  });
  await new Promise(ok => server.listen(0, '127.0.0.1', ok));
  gh.url = `http://127.0.0.1:${server.address().port}`;
  gh.close = () => { server.closeAllConnections(); return new Promise(ok => server.close(ok)); };
  return gh;
}
module.exports = { mockGitHub };
