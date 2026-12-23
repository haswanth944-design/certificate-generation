export default function handler(req, res) {
  if (req.method !== 'GET') {
    res.status(405).json({ error: 'Method not allowed.' });
    return;
  }
  const rawHost = (process.env.SMTP_HOST || '')
    .trim()
    .replace(/^https?:\/\//i, '')
    .replace(/\/.*$/, '');
  const user = (process.env.SMTP_USER || '').trim();
  const host = !rawHost || rawHost.includes('@') ? 'smtp.gmail.com' : rawHost;
  const parsedPort = Number(process.env.SMTP_PORT || 465);
  const port =
    Number.isInteger(parsedPort) && parsedPort > 0 && parsedPort <= 65535 ? parsedPort : 465;
  const pass = (process.env.SMTP_APP_PASSWORD || '').replace(/\s+/g, '');
  res.status(200).json({ configured: Boolean(host && port && user && pass), host, port });
}
