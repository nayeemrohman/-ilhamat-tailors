// Verifies the Cloudinary API Key + API Secret pair without exposing either value.
const verifyOwner = require('../lib/verify-owner');

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const origin = req.headers.origin;
  const host = req.headers.host;
  if (origin && host) {
    try {
      if (new URL(origin).host !== host) return res.status(403).json({ error: 'Cross-origin request denied.' });
    } catch {
      return res.status(403).json({ error: 'Invalid request origin.' });
    }
  }

  const auth = await verifyOwner(req);
  if (!auth.ok) return res.status(auth.status).json({ error: auth.error });

  const cloudName = String(process.env.CLOUDINARY_CLOUD_NAME || '').trim();
  const apiKey = String(process.env.CLOUDINARY_API_KEY || '').trim();
  const apiSecret = String(process.env.CLOUDINARY_API_SECRET || '').trim();
  if (!cloudName || !apiKey || !apiSecret) {
    return res.status(500).json({ error: 'Cloudinary credentials are missing from Vercel Environment Variables.' });
  }

  try {
    const credentials = Buffer.from(`${apiKey}:${apiSecret}`).toString('base64');
    const response = await fetch(`https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}/resources/image?max_results=1`, {
      method: 'GET',
      headers: { Authorization: `Basic ${credentials}`, Accept: 'application/json' }
    });
    if (response.status === 401 || response.status === 403) {
      return res.status(422).json({ error: 'Cloudinary API Key ও API Secret মেলেনি। Cloudinary Settings → API Keys থেকে একই API Key entry-এর দুটো মান নিয়ে Vercel-এ আবার বসান।' });
    }
    if (!response.ok) {
      console.error('Cloudinary credential verification status:', response.status);
      return res.status(503).json({ error: 'Cloudinary credentials এখন যাচাই করা যাচ্ছে না। কিছুক্ষণ পর আবার চেষ্টা করুন।' });
    }
    return res.status(200).json({ verified: true });
  } catch (error) {
    console.error('Cloudinary credential verification failed:', error.message);
    return res.status(503).json({ error: 'Cloudinary-এর সঙ্গে সংযোগ করা যায়নি। ইন্টারনেট সংযোগ পরীক্ষা করুন।' });
  }
};
