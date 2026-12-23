// Small polite fetch helper: at most 3 requests at a time per host, a timeout, one retry.
const MAX_PER_HOST = 3;
const hosts = new Map();

async function withSlot(host, fn) {
  const h = hosts.get(host) ?? { active: 0, queue: [] };
  hosts.set(host, h);
  if (h.active >= MAX_PER_HOST) await new Promise((resolve) => h.queue.push(resolve));
  else h.active++;
  try {
    return await fn();
  } finally {
    const next = h.queue.shift();
    if (next) next(); // hand the slot straight over
    else h.active--;
  }
}

const HEADERS = {
  'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0 Safari/537.36',
  'accept-language': 'en-IN,en;q=0.9',
};

export async function getText(url, options = {}) {
  return withSlot(new URL(url).host, async () => {
    for (let attempt = 0; ; attempt++) {
      try {
        const res = await fetch(url, {
          ...options,
          headers: { ...HEADERS, ...options.headers },
          signal: AbortSignal.timeout(options.timeout ?? 15000),
        });
        if (!res.ok) {
          // Stores that limit requests may say how long to wait, in seconds or as a date.
          const wait = res.headers.get('retry-after');
          const ms = wait ? (Number(wait) * 1000 || new Date(wait) - Date.now()) : 0;
          throw Object.assign(new Error(`HTTP ${res.status}`), { status: res.status, retryAfter: ms > 0 ? ms : 0 });
        }
        return await res.text();
      } catch (err) {
        const permanent = err.status >= 400 && err.status < 500;
        if (attempt >= 1 || permanent) throw err;
        await new Promise((r) => setTimeout(r, 800));
      }
    }
  });
}

export const getJson = async (url, options) => JSON.parse(await getText(url, options));
