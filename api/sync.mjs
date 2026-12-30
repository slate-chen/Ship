export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method Not Allowed' });
  }

  const supabaseUrl = process.env.SUPABASE_URL?.replace(/\/+$/, '');
  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !supabaseKey) {
    return res.status(500).json({ error: 'Missing Supabase environment variables' });
  }

  let body;
  try {
    body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});
  } catch {
    return res.status(400).json({ error: 'Invalid JSON body' });
  }

  const { tester_id, session_id, payload, action } = body;
  if (!tester_id || !session_id || !action) {
    return res.status(400).json({ error: 'Missing required fields' });
  }
  if (!['save', 'submit', 'clear'].includes(action)) {
    return res.status(400).json({ error: 'Invalid action' });
  }

  const headers = {
    apikey: supabaseKey,
    'Content-Type': 'application/json',
  };
  // 相容舊版 JWT service_role key；新版 sb_secret_ 不可放在 Bearer header
  if (supabaseKey.startsWith('eyJ')) {
    headers.Authorization = `Bearer ${supabaseKey}`;
  }

  try {
    const checkRes = await fetch(
      `${supabaseUrl}/rest/v1/tester_records?session_id=eq.${encodeURIComponent(session_id)}&select=is_cleared`,
      { headers }
    );
    if (!checkRes.ok) {
      const errText = await checkRes.text();
      return res.status(502).json({ error: 'Supabase read failed', detail: errText });
    }
    const rows = await checkRes.json();
    if (rows[0]?.is_cleared === true) {
      return res.status(200).json({ ok: true, skipped: true });
    }

    const nowIso = new Date().toISOString();
    const record = {
      tester_id: String(tester_id),
      session_id: String(session_id),
      payload: payload ?? {},
      action,
      is_cleared: action === 'clear',
      cleared_at: action === 'clear' ? nowIso : null,
      updated_at: nowIso,
    };

    const upsertRes = await fetch(
      `${supabaseUrl}/rest/v1/tester_records?on_conflict=session_id`,
      {
        method: 'POST',
        headers: {
          ...headers,
          Prefer: 'resolution=merge-duplicates,return=minimal',
        },
        body: JSON.stringify(record),
      }
    );

    if (!upsertRes.ok) {
      const errText = await upsertRes.text();
      return res.status(502).json({ error: 'Supabase write failed', detail: errText });
    }

    return res.status(200).json({ ok: true });
  } catch (err) {
    return res.status(500).json({ error: 'Internal server error', detail: String(err?.message || err) });
  }
}
