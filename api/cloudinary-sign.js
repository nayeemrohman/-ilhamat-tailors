// Server-side Cloudinary signature endpoint. The API Secret never reaches the browser.
const crypto = require('crypto');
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
    return res.status(500).json({ error: 'Cloudinary Cloud Name, API Key or API Secret is missing in Vercel Environment Variables.' });
  }

  const rootFolder = String(process.env.CLOUDINARY_UPLOAD_FOLDER || 'ilhamat-tailors').trim().replace(/^\/+|\/+$/g, '');
  const folder = `${rootFolder}/customers`;
  const timestamp = Math.floor(Date.now() / 1000);
  const signedParams = { folder, timestamp };
  const stringToSign = Object.keys(signedParams).sort()
    .map(key => `${key}=${signedParams[key]}`)
    .join('&');
  const signature = crypto.createHash('sha1').update(`${stringToSign}${apiSecret}`, 'utf8').digest('hex');

  return res.status(200).json({ cloudName, apiKey, timestamp, folder, signature });
};
