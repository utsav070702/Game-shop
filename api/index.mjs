// Vercel's entry point: vercel.json sends every /api/ address here. On a PC, server.mjs is used instead.
import { googleFromEnv } from '../lib/accounts.mjs';
import { createHosted } from '../lib/hosted.mjs';
import { mailFromEnv } from '../lib/mail.mjs';
import { backendUrl, passOn } from '../lib/proxy.mjs';
import { checkMinutes, redisFromEnv } from '../lib/redis.mjs';
import { Bad, json } from '../lib/site.mjs';

// With BACKEND_URL, another server (server.mjs on Render) does the work. Without it, this function does.
const redis = redisFromEnv();
const hosted = !process.env.BACKEND_URL && redis && createHosted({ redis, google: googleFromEnv(), mail: mailFromEnv(), interval: checkMinutes() * 60e3 });

export default async function handler(req, res) {
  try {
    const backend = backendUrl(process.env.BACKEND_URL);
    if (backend) return await passOn(backend, req, res);
    if (!hosted) throw new Bad('The backend isn’t connected yet. In Vercel, set BACKEND_URL to its address, or connect Upstash for Redis, then redeploy', 503);
    await hosted.handle(req, res);
  } catch (err) {
    const status = err instanceof Bad ? err.status : err instanceof URIError ? 400 : 500;
    if (status === 500) console.error(err);
    if (!res.headersSent) json(res, status, { error: status === 500 ? 'Something went wrong' : err.message });
  }
}
