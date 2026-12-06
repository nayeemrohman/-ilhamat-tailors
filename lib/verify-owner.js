// Verify the Supabase access token and ensure it belongs to the active Ilhamat Tailors & Fabrics Owner.
module.exports = async function verifyOwner(req) {
  const supabaseUrl = String(process.env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const publishableKey = String(process.env.SUPABASE_PUBLISHABLE_KEY || '').trim();
  const authHeader = req.headers.authorization || '';
  const bearer = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!supabaseUrl || !publishableKey || !bearer) {
    return { ok: false, status: 401, error: 'An authenticated Supabase session is required.' };
  }

  try {
    const userResponse = await fetch(`${supabaseUrl}/auth/v1/user`, {
      headers: { apikey: publishableKey, Authorization: `Bearer ${bearer[1]}` }
    });
    if (!userResponse.ok) return { ok: false, status: 401, error: 'Supabase session is invalid or expired.' };
    const user = await userResponse.json();

    const profileUrl = new URL(`${supabaseUrl}/rest/v1/profiles`);
    profileUrl.searchParams.set('id', `eq.${user.id}`);
    profileUrl.searchParams.set('select', 'id,shop_id,status,role');
    profileUrl.searchParams.set('limit', '1');
    const profileResponse = await fetch(profileUrl, {
      headers: { apikey: publishableKey, Authorization: `Bearer ${bearer[1]}` }
    });
    if (!profileResponse.ok) return { ok: false, status: 403, error: 'Could not verify account permissions.' };
    const profiles = await profileResponse.json();
    const profile = profiles[0];
    if (!profile || profile.status !== 'active' || profile.role !== 'owner' || !profile.shop_id) {
      return { ok: false, status: 403, error: 'An active Ilhamat Tailors & Fabrics Owner account is required.' };
    }
    return { ok: true, user, profile };
  } catch (error) {
    console.error('Supabase owner verification failed:', error.message);
    return { ok: false, status: 503, error: 'Authentication verification is temporarily unavailable.' };
  }
};
