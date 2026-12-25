// Just enough of Redis, in memory, for the hosted tests.
export function fakeRedis() {
  const data = new Map(), hash = (k) => data.get(k) ?? data.set(k, new Map()).get(k), list = (k) => data.get(k) ?? data.set(k, []).get(k);
  const slice = (l, a, b) => l.slice(a < 0 ? Math.max(0, l.length + a) : a, b < 0 ? l.length + b + 1 : b + 1);
  const run = {
    GET: (k) => data.get(k) ?? null,
    SET: (k, v, ...o) => (o.includes('NX') && data.has(k) ? null : (data.set(k, String(v)), 'OK')),
    DEL: (k) => Number(data.delete(k)), EXISTS: (k) => Number(data.has(k)), EXPIRE: () => 1, PERSIST: () => 1,
    HSET: (k, f, v) => { hash(k).set(f, String(v)); return 1; }, HDEL: (k, f) => Number(hash(k).delete(f)),
    HEXISTS: (k, f) => Number(hash(k).has(f)), HLEN: (k) => hash(k).size, HGETALL: (k) => [...hash(k)].flat(),
    SADD: (k, v) => { hash(k).set(v, 1); return 1; }, SMEMBERS: (k) => [...hash(k).keys()],
    LPUSH: (k, v) => list(k).unshift(v), RPUSH: (k, v) => list(k).push(v), LRANGE: (k, a, b) => slice(list(k), a, b),
    LPOP: (k) => list(k).shift() ?? null, LINDEX: (k, i) => list(k)[i] ?? null, LTRIM: (k, a, b) => { data.set(k, slice(list(k), a, b)); return 'OK'; },
  };
  const pipe = async (...commands) => commands.map(([name, ...args]) => run[name](...args));
  return { data, pipe, atomic: pipe, one: async (...c) => (await pipe(c))[0] };
}
