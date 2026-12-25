import express from 'express';
import pino from 'pino';
import QRCode from 'qrcode';
import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import makeWASocket, { DisconnectReason, fetchLatestBaileysVersion, useMultiFileAuthState } from '@whiskeysockets/baileys';

const app = express();
app.use(express.json({ limit: '32kb' }));
const PORT = Number(process.env.PORT || 3000);
const AUTH_DIR = process.env.AUTH_DIR || '/data/auth';
const ENGINE_KEY = process.env.ENGINE_KEY;
const log = pino({ level: process.env.LOG_LEVEL || 'info' });
let sock = null;
let status = { connected: false, connecting: false, phone: null, qr: null, pairingCode: null, lastDisconnect: null };
let connectPromise = null;

if (!ENGINE_KEY) throw new Error('ENGINE_KEY is required');
if (!existsSync(AUTH_DIR)) mkdirSync(AUTH_DIR, { recursive: true });

function authorized(req, res, next) {
  if (req.get('authorization') !== `Bearer ${ENGINE_KEY}`) return res.status(401).json({ ok: false, error: 'Unauthorized' });
  next();
}

async function startSocket(phone) {
  if (connectPromise) return connectPromise;
  connectPromise = (async () => {
    status.connecting = true;
    status.phone = phone || status.phone;
    const { state, saveCreds } = await useMultiFileAuthState(AUTH_DIR);
    const { version } = await fetchLatestBaileysVersion();
    sock = makeWASocket({ auth: state, version, logger: log, printQRInTerminal: false, browser: ['REXY', 'Chrome', '1.0.0'], markOnlineOnConnect: false, syncFullHistory: false });
    sock.ev.on('creds.update', saveCreds);
    sock.ev.on('connection.update', async ({ connection, lastDisconnect, qr }) => {
      if (qr) { status.qr = await QRCode.toDataURL(qr); status.pairingCode = null; }
      if (connection === 'open') { status.connected = true; status.connecting = false; status.qr = null; status.pairingCode = null; status.lastDisconnect = null; }
      if (connection === 'close') {
        status.connected = false; status.connecting = false;
        const code = lastDisconnect?.error?.output?.statusCode;
        status.lastDisconnect = code || 'unknown';
        sock = null; connectPromise = null;
        if (code !== DisconnectReason.loggedOut) setTimeout(() => startSocket(status.phone).catch(err => log.error(err)), 3000);
      }
    });
    return sock;
  })();
  try { return await connectPromise; } catch (e) { connectPromise = null; status.connecting = false; throw e; }
}

app.get('/health', (_req, res) => res.json({ ok: true, service: 'rexy-engine', connected: status.connected }));
app.get('/api/status', authorized, (_req, res) => res.json({ ok: true, ...status, qr: status.qr }));
app.post('/api/pairing-code', authorized, async (req, res) => {
  try {
    const phone = String(req.body?.phone || '').replace(/\D/g, '');
    if (!/^\d{10,15}$/.test(phone)) return res.status(400).json({ ok: false, error: 'Nomor harus format internasional, angka saja.' });
    if (status.connected) return res.status(409).json({ ok: false, error: 'WhatsApp sudah tersambung.' });
    const wa = await startSocket(phone);
    if (!wa.authState.creds.registered) {
      await new Promise(r => setTimeout(r, 1200));
      const code = await wa.requestPairingCode(phone);
      status.pairingCode = code;
      status.qr = null;
    }
    res.json({ ok: true, pairingCode: status.pairingCode, status: status.connected ? 'connected' : 'waiting' });
  } catch (e) { log.error(e); res.status(500).json({ ok: false, error: 'Gagal membuat kode tautan. Periksa log engine.' }); }
});
app.post('/api/logout', authorized, async (_req, res) => {
  try { if (sock) await sock.logout(); sock = null; connectPromise = null; status = { connected: false, connecting: false, phone: null, qr: null, pairingCode: null, lastDisconnect: null }; res.json({ ok: true }); }
  catch (e) { log.error(e); res.status(500).json({ ok: false, error: 'Logout gagal.' }); }
});

app.listen(PORT, '0.0.0.0', () => log.info({ port: PORT, authDir: AUTH_DIR }, 'REXY engine listening'));
