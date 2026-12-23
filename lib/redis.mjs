// Talks to Upstash Redis over HTTPS, the storage used on Vercel. Nothing needs installing.
export function createRedis({ url, token }) {
  async function post(path, commands) {
    const res = await fetch(url.replace(/\/$/, '') + path, {
      method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify(commands), signal: AbortSignal.timeout(30e3),
    });
    const out = await res.json().catch(() => null);
    const error = out?.error ?? (Array.isArray(out) ? out.find((r) => r.error)?.error : `HTTP ${res.status}`);
    if (error) throw new Error(`Storage: ${error}`);
    return out.map((r) => r.result);
  }
  return {
    /** Runs commands in order and returns their results. */
    pipe: (...commands) => post('/pipeline', commands),
    /** The same, but other visitors never see only half of them done. */
    atomic: (...commands) => post('/multi-exec', commands),
    one: async (...command) => (await post('/pipeline', [command]))[0],
  };
}

/** Minutes between price checks when the prices are kept in Redis. */
export const checkMinutes = (env = process.env) => (Number(env.CHECK_MINUTES) >= 5 ? Number(env.CHECK_MINUTES) : 30);

/** The names Vercel's Upstash integration sets, or Upstash's own. */
export function redisFromEnv(env = process.env) {
  const url = env.KV_REST_API_URL || env.UPSTASH_REDIS_REST_URL, token = env.KV_REST_API_TOKEN || env.UPSTASH_REDIS_REST_TOKEN;
  return url && token ? createRedis({ url, token }) : null;
}
