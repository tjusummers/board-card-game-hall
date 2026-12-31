// Optional copies of open rooms in Redis, so a game continues after the server restarts.
// Without REDIS_URL, or while Redis is down, rooms simply live in memory only.
const KEEP_SECONDS = 3 * 60 * 60;
const key = (code) => `room:${code}`;

export async function openStore(url) {
  if (!url) return null;
  const { createClient } = await import('redis');
  const client = createClient({ url, disableOfflineQueue: true, socket: { connectTimeout: 5000 } });
  let warned = false;
  client.on('error', (e) => { if (!warned) console.error(`Room storage is unavailable: ${e.message}`); warned = true; });
  client.on('ready', () => { warned = false; });
  // Keeps retrying in the background; the game does not wait for it for long.
  await Promise.race([client.connect().catch(() => {}), new Promise((r) => setTimeout(r, 5000).unref())]);
  return {
    async load(code) { const s = await client.get(key(code)); return s && JSON.parse(s); },
    save: (code, data) => client.set(key(code), JSON.stringify(data), { EX: KEEP_SECONDS }),
    close: () => client.destroy(),
  };
}
