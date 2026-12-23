// Passes /api/ requests from the page on Vercel to the backend, for example on Render.
import { Bad } from './site.mjs';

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
      if (body.length > 2000) throw new Bad('Request too large', 413);
    }
  }
  const { pathname, search } = new URL(req.url, 'http://localhost');
  let r, data;
  try {
    // A free Render server sleeps when nobody uses it, and needs about a minute to wake up.
    r = await fetch(backend + pathname + search, { method: req.method, body, headers: body === undefined ? {} : { 'content-type': req.headers['content-type'] ?? '' }, signal: AbortSignal.timeout(280e3) });
    data = Buffer.from(await r.arrayBuffer());
  } catch (err) {
    console.error('[backend]', err.cause?.code ?? err.message);
    throw new Bad('The backend can’t be reached', 502);
  }
  res.writeHead(r.status, { 'content-type': r.headers.get('content-type') ?? 'application/json', 'cache-control': 'no-store' });
  res.end(data);
}
