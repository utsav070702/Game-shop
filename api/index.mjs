// Vercel's entry point: vercel.json sends every /api/ address here. On a PC, server.mjs is used instead.
import { createHosted } from '../lib/hosted.mjs';
import { redisFromEnv } from '../lib/redis.mjs';
import { Bad, json } from '../lib/site.mjs';

const redis = redisFromEnv();
const minutes = Number(process.env.CHECK_MINUTES) >= 5 ? Number(process.env.CHECK_MINUTES) : 30;
const hosted = redis && createHosted({ redis, interval: minutes * 60e3 });

export default async function handler(req, res) {
  try {
    if (!hosted) throw new Bad('Storage isn’t connected yet. In Vercel, open Storage, add Upstash for Redis, connect it to this project, then redeploy', 503);
    await hosted.handle(req, res);
  } catch (err) {
    const status = err instanceof Bad ? err.status : err instanceof URIError ? 400 : 500;
    if (status === 500) console.error(err);
    if (!res.headersSent) json(res, status, { error: status === 500 ? 'Something went wrong' : err.message });
  }
}
