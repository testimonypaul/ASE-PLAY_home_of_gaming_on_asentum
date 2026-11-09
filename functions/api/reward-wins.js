const ALLOWED_ORIGINS = new Set([
  'https://ase-play.fun',
  'https://www.ase-play.fun',
  'https://aseflipgame.pages.dev',
]);

function json(data, status = 200, origin = '') {
  const headers = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Vary': 'Origin',
  };

  if (origin && ALLOWED_ORIGINS.has(origin)) {
    headers['Access-Control-Allow-Origin'] = origin;
    headers['Access-Control-Allow-Methods'] = 'GET, OPTIONS';
    headers['Access-Control-Allow-Headers'] = 'Content-Type';
  }

  return new Response(JSON.stringify(data), { status, headers });
}

function permittedOrigin(request) {
  const origin = request.headers.get('Origin') || '';
  return !origin || ALLOWED_ORIGINS.has(origin) ? origin : null;
}

export async function onRequestOptions({ request }) {
  const origin = permittedOrigin(request);
  if (origin === null || !origin) {
    return json({ error: 'Origin not allowed.' }, 403);
  }

  return new Response(null, {
    status: 204,
    headers: {
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Access-Control-Max-Age': '600',
      'Vary': 'Origin',
    },
  });
}

export async function onRequestGet({ request, env }) {
  const origin = permittedOrigin(request);
  if (origin === null) return json({ error: 'Origin not allowed.' }, 403);
  if (!env.DB) return json({ error: 'Reward database is not configured.' }, 503, origin);

  const url = new URL(request.url);
  const address = String(url.searchParams.get('wallet') || '').trim();
  if (!/^ase1[0-9a-z]{20,100}$/i.test(address)) {
    return json({ error: 'A valid Asentum wallet is required.' }, 400, origin);
  }

  try {
    const result = await env.DB.prepare(`
      SELECT id, game, amount_ase, player_message, created_at, paid_at
      FROM manual_ase_rewards
      WHERE lower(wallet) = lower(?)
        AND status = 'paid'
      ORDER BY created_at ASC
    `).bind(address).all();

    return json({
      wins: (result.results || []).map((row) => ({
        id: row.id,
        game: row.game,
        amountASE: String(row.amount_ase || '30'),
        playerMessage: String(row.player_message || ''),
        createdAt: row.created_at,
        paidAt: row.paid_at || null,
      })),
    }, 200, origin);
  } catch {
    return json({ error: 'Could not read reward notifications.' }, 500, origin);
  }
}
