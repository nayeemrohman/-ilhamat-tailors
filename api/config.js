// Public browser configuration. Only the Supabase URL and publishable key are returned.
module.exports = (req, res) => {
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Method not allowed' });
  }
  const supabaseUrl = process.env.SUPABASE_URL;
  const supabasePublishableKey = process.env.SUPABASE_PUBLISHABLE_KEY;
  if (!supabaseUrl || !supabasePublishableKey) {
    return res.status(500).json({ error: 'Supabase public configuration is missing in Vercel Environment Variables.' });
  }
  return res.status(200).json({ supabaseUrl, supabasePublishableKey });
};
