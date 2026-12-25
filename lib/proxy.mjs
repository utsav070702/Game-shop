// Passes /api/ requests from the page on Vercel to the backend, for example on Render.
import { Bad, MAX_BODY } from './site.mjs';

/** Accepts the address with or without https:// and a slash at the end. */
export function backendUrl(text) {
  const v = (text ?? '').trim();
  return v ? new URL(/^https?:\/\//i.test(v) ? v : `https://${v}`).origin : null;
}

export async function passOn(backend, req, res) {
  let body;
  if (req.method === 'POST') {
    body = '';
    for await (const chunk of req) {
      body += chunk;
      if (body.length > MAX_BODY) throw new Bad('Request too large', 413);
    }
  }
  const { pathname, search } = new URL(req.url, 'http://localhost');
  // The cookie says who is signed in. x-forwarded-proto lets the backend mark it as HTTPS only.
  const headers = { ...(body !== undefined && { 'content-type': req.headers['content-type'] ?? '' }), ...(req.headers.cookie && { cookie: req.headers.cookie }), ...(req.headers['x-forwarded-proto'] && { 'x-forwarded-proto': req.headers['x-forwarded-proto'] }) };
  let r, data;
  try {
    // A free Render server sleeps when nobody uses it, and needs about a minute to wake up.
    r = await fetch(backend + pathname + search, { method: req.method, body, headers, signal: AbortSignal.timeout(280e3) });
    data = Buffer.from(await r.arrayBuffer());
  } catch (err) {
    console.error('[backend]', err.cause?.code ?? err.message);
    throw new Bad('The backend can’t be reached', 502);
  }
  if (r.headers.has('set-cookie')) res.setHeader('set-cookie', r.headers.getSetCookie());
  res.writeHead(r.status, { 'content-type': r.headers.get('content-type') ?? 'application/json', 'cache-control': 'no-store' });
  res.end(data);
}
