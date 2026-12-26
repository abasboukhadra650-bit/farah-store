const { createClient } = require('redis');
let client;
exports.db = async () => {
  if (!client) { client = createClient({ url: process.env.REDIS_URL }); client.on('error', () => {}); }
  if (!client.isOpen) await client.connect();
  return client;
};
exports.cors = (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PATCH,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type,x-admin-key');
  if (req.method === 'OPTIONS') { res.status(204).end(); return true; }
  return false;
};
exports.isAdmin = req => !!process.env.ADMIN_KEY && req.headers['x-admin-key'] === process.env.ADMIN_KEY;
exports.body = req => (typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {});
