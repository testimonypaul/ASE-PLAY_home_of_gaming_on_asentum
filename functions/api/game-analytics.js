const GAME_IDS = ['aseflip', 'wormhole', 'minebet', 'chickenroad'];

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store, private',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

export async function onRequestGet({ env }) {
  if (!env.DB) return json({ error: 'Game analytics database is not configured. Bind a Cloudflare D1 database as DB.' }, 503);
  try {
    const [result, sessionResult] = await Promise.all([
      env.DB.prepare(
        "SELECT game_id AS id, COUNT(*) AS launches, COUNT(DISTINCT session_id) AS sessions " +
        "FROM aseplay_game_launch_events " +
        "WHERE datetime(occurred_at) >= datetime('now', '-30 days') " +
        "GROUP BY game_id"
      ).all(),
      env.DB.prepare(
        "SELECT COUNT(DISTINCT session_id) AS sessions " +
        "FROM aseplay_game_launch_events " +
        "WHERE datetime(occurred_at) >= datetime('now', '-30 days')"
      ).first(),
    ]);
    const byGame = new Map((result.results || []).map((row) => [row.id, row]));
    const games = GAME_IDS.map((id) => {
      const row = byGame.get(id) || {};
      return { id, launches: Number(row.launches || 0), sessions: Number(row.sessions || 0) };
    });
    return json({
      periodDays: 30,
      updatedAt: new Date().toISOString(),
      totals: {
        launches: games.reduce((sum, row) => sum + row.launches, 0),
        sessions: Number(sessionResult?.sessions || 0),
      },
      games,
    });
  } catch {
    return json({ error: 'Could not read game analytics. Apply the ASE-PLAY game analytics D1 migration.' }, 500);
  }
}

export async function onRequestPost({ request, env }) {
  if (!env.DB) return json({ error: 'Game analytics database is not configured. Bind a Cloudflare D1 database as DB.' }, 503);
  const url = new URL(request.url);
  const origin = request.headers.get('Origin');
  if (origin && origin !== url.origin) return json({ error: 'Cross-origin request rejected.' }, 403);
  let body;
  try { body = await request.json(); } catch { return json({ error: 'Invalid JSON body.' }, 400); }
  const gameId = String(body?.gameId || '');
  const eventId = String(body?.eventId || '');
  const sessionId = String(body?.sessionId || '');
  if (body?.action !== 'launch' || !GAME_IDS.includes(gameId)) return json({ error: 'Unknown game activity event.' }, 400);
  if (!/^[a-f0-9]{32}$/i.test(eventId) || !/^[a-f0-9]{32}$/i.test(sessionId)) {
    return json({ error: 'Invalid anonymous event identifiers.' }, 400);
  }
  try {
    await env.DB.prepare(
      'INSERT OR IGNORE INTO aseplay_game_launch_events (event_id, game_id, session_id, occurred_at) VALUES (?, ?, ?, ?)'
    ).bind(eventId, gameId, sessionId, new Date().toISOString()).run();
    return json({ accepted: true }, 202);
  } catch {
    return json({ error: 'Could not record game activity. Apply the ASE-PLAY game analytics D1 migration.' }, 500);
  }
}