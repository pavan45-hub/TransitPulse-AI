const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = Number(process.env.PORT) || 3456;
const PUBLIC_DIR = path.join(__dirname, 'public');
const DATA_DIR = path.join(__dirname, 'data');
const STORE_PATH = process.env.STORE_PATH || path.join(DATA_DIR, 'store.json');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
};

const PASS_TIERS = {
  daily: { label: '24-Hour Day Pass', fareValue: 5.0, days: 1 },
  weekly: { label: '7-Day Commuter Pass', fareValue: 18.0, days: 7 },
  monthly: { label: 'Monthly Unlimited Pass', fareValue: 55.0, days: 30 },
  student: { label: 'Student Semester Pass', fareValue: 30.0, days: 90 },
  senior: { label: 'Senior Citizen Pass', fareValue: 20.0, days: 30 },
};

function addDaysISO(baseDate, days) {
  const d = new Date(baseDate.getTime() + days * 86400000);
  return d.toISOString().slice(0, 10);
}

/**
 * Generates a deterministic 48-element normalized visual descriptor
 * from a seed string so seeded passengers can be matched visually as well as by Pass ID.
 */
function buildSeedSignature(seed) {
  const hash = crypto.createHash('sha256').update(seed).digest();
  const vec = [];
  for (let i = 0; i < 48; i++) {
    vec.push(Number(((hash[i % hash.length] / 255) * 0.8 + 0.1).toFixed(4)));
  }
  return vec;
}

function createInitialStore() {
  const now = new Date();
  const today = now.toISOString().slice(0, 10);

  const passes = [
    {
      id: 'BP-2026-1042',
      holderName: 'Aarav Sharma',
      phone: '+1 (555) 234-8910',
      tier: 'monthly',
      tierLabel: PASS_TIERS.monthly.label,
      zones: 'Zone 1–3 • All City & Metro',
      status: 'active',
      validFrom: addDaysISO(now, -12),
      validUntil: addDaysISO(now, 18),
      avatarColor: '#2563eb',
      avatarHair: '#1e293b',
      avatarSkin: '#d99b72',
      jacketColor: '#0f766e',
      photoDataUrl: null,
      visualSignature: buildSeedSignature('BP-2026-1042:Aarav'),
      createdAt: new Date(now.getTime() - 12 * 86400000).toISOString(),
    },
    {
      id: 'BP-2026-2189',
      holderName: 'Maya Lin',
      phone: '+1 (555) 891-4421',
      tier: 'student',
      tierLabel: PASS_TIERS.student.label,
      zones: 'Zone 1–2 • University Corridor',
      status: 'active',
      validFrom: addDaysISO(now, -30),
      validUntil: addDaysISO(now, 60),
      avatarColor: '#7c3aed',
      avatarHair: '#0f172a',
      avatarSkin: '#f1c29b',
      jacketColor: '#4338ca',
      photoDataUrl: null,
      visualSignature: buildSeedSignature('BP-2026-2189:Maya'),
      createdAt: new Date(now.getTime() - 30 * 86400000).toISOString(),
    },
    {
      id: 'BP-2026-3074',
      holderName: 'Elena Rostova',
      phone: '+1 (555) 402-7763',
      tier: 'weekly',
      tierLabel: PASS_TIERS.weekly.label,
      zones: 'Zone 1–3 • Express Routes',
      status: 'active',
      validFrom: addDaysISO(now, -2),
      validUntil: addDaysISO(now, 5),
      avatarColor: '#059669',
      avatarHair: '#92400e',
      avatarSkin: '#f5d0b5',
      jacketColor: '#047857',
      photoDataUrl: null,
      visualSignature: buildSeedSignature('BP-2026-3074:Elena'),
      createdAt: new Date(now.getTime() - 2 * 86400000).toISOString(),
    },
    {
      id: 'BP-2026-4410',
      holderName: 'Marcus Vance',
      phone: '+1 (555) 619-0032',
      tier: 'monthly',
      tierLabel: PASS_TIERS.monthly.label,
      zones: 'Zone 1–2 • Downtown Loop',
      status: 'expired',
      validFrom: addDaysISO(now, -45),
      validUntil: addDaysISO(now, -15),
      avatarColor: '#d97706',
      avatarHair: '#1c1917',
      avatarSkin: '#8d5524',
      jacketColor: '#b45309',
      photoDataUrl: null,
      visualSignature: buildSeedSignature('BP-2026-4410:Marcus'),
      createdAt: new Date(now.getTime() - 45 * 86400000).toISOString(),
    },
    {
      id: 'BP-2026-5591',
      holderName: 'Priya Nair',
      phone: '+1 (555) 773-9182',
      tier: 'senior',
      tierLabel: PASS_TIERS.senior.label,
      zones: 'All Zones • Concession',
      status: 'suspended',
      validFrom: addDaysISO(now, -10),
      validUntil: addDaysISO(now, 20),
      avatarColor: '#dc2626',
      avatarHair: '#94a3b8',
      avatarSkin: '#c68642',
      jacketColor: '#9f1239',
      photoDataUrl: null,
      visualSignature: buildSeedSignature('BP-2026-5591:Priya'),
      createdAt: new Date(now.getTime() - 10 * 86400000).toISOString(),
    },
  ];

  const scanEvents = [
    {
      id: 'SCN-1001',
      timestamp: new Date(now.getTime() - 180000).toISOString(),
      source: 'bus_camera',
      result: 'valid',
      passId: 'BP-2026-1042',
      personName: 'Aarav Sharma',
      tierLabel: PASS_TIERS.monthly.label,
      confidence: 0.98,
      headline: 'PASS VERIFIED',
      detail: `Active Monthly Unlimited Pass • Valid until ${addDaysISO(now, 18)}`,
      resolved: true,
      resolution: 'auto_boarded',
    },
    {
      id: 'SCN-1002',
      timestamp: new Date(now.getTime() - 95000).toISOString(),
      source: 'bus_camera',
      result: 'valid',
      passId: 'BP-2026-2189',
      personName: 'Maya Lin',
      tierLabel: PASS_TIERS.student.label,
      confidence: 0.96,
      headline: 'PASS VERIFIED',
      detail: `Active Student Semester Pass • Valid until ${addDaysISO(now, 60)}`,
      resolved: true,
      resolution: 'auto_boarded',
    },
  ];

  return {
    busConfig: {
      routeCode: '42-A',
      routeName: 'Metro Express • Central → Tech Park',
      busNumber: 'BUS-4821',
      conductorName: 'R. Kulkarni (ID #ETM-09)',
      singleFare: 2.5,
      dayPassFare: 5.0,
      date: today,
    },
    passes,
    scanEvents,
    tickets: [],
  };
}

class Store {
  constructor(filePath) {
    this.filePath = filePath;
    this.data = null;
    this.writeQueue = Promise.resolve();
    this.load();
  }

  load() {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    if (fs.existsSync(this.filePath)) {
      try {
        const raw = fs.readFileSync(this.filePath, 'utf8');
        this.data = JSON.parse(raw);
        return;
      } catch (err) {
        console.error('Failed to parse store, re-seeding:', err.message);
      }
    }
    this.data = createInitialStore();
    this.saveSync();
  }

  saveSync() {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    const tmp = `${this.filePath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2), 'utf8');
    fs.renameSync(tmp, this.filePath);
  }

  save() {
    const snapshot = JSON.stringify(this.data, null, 2);
    this.writeQueue = this.writeQueue.then(async () => {
      await fs.promises.mkdir(path.dirname(this.filePath), { recursive: true });
      const tmp = `${this.filePath}.tmp`;
      await fs.promises.writeFile(tmp, snapshot, 'utf8');
      await fs.promises.rename(tmp, this.filePath);
    }).catch((err) => {
      console.error('Failed saving store:', err);
    });
    return this.writeQueue;
  }
}

function cosineSimilarity(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length === 0 || a.length !== b.length) {
    return 0;
  }
  let dot = 0;
  let magA = 0;
  let magB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    magA += a[i] * a[i];
    magB += b[i] * b[i];
  }
  if (magA === 0 || magB === 0) return 0;
  return dot / (Math.sqrt(magA) * Math.sqrt(magB));
}

function evaluatePassStatus(pass, nowDate = new Date()) {
  if (!pass) {
    return {
      result: 'no_pass',
      headline: 'NO DIGITAL PASS FOUND',
      detail: 'Passenger is not registered or has no active pass. Conductor intervention required.',
    };
  }
  const todayStr = nowDate.toISOString().slice(0, 10);
  if (pass.status === 'suspended') {
    return {
      result: 'suspended',
      headline: 'PASS SUSPENDED',
      detail: `${pass.holderName}'s pass (${pass.id}) is currently suspended.`,
    };
  }
  if (pass.status === 'expired' || (pass.validUntil && pass.validUntil < todayStr)) {
    return {
      result: 'expired',
      headline: 'PASS EXPIRED',
      detail: `${pass.holderName}'s ${pass.tierLabel} expired on ${pass.validUntil}. Issue ticket or renew.`,
    };
  }
  return {
    result: 'valid',
    headline: 'PASS VERIFIED',
    detail: `Active ${pass.tierLabel} • ${pass.zones} • Valid until ${pass.validUntil}`,
  };
}

function computeStats(data) {
  const scans = data.scanEvents || [];
  const validScans = scans.filter((s) => s.result === 'valid').length;
  const noPassAlerts = scans.filter((s) => s.result !== 'valid').length;
  const pendingAlerts = scans.filter((s) => s.result !== 'valid' && !s.resolved).length;
  const ticketsIssued = (data.tickets || []).length;
  const revenue = (data.tickets || []).reduce((acc, t) => acc + Number(t.amount || 0), 0);
  const complianceRate = scans.length > 0 ? Math.round((validScans / scans.length) * 100) : 100;

  return {
    totalScans: scans.length,
    validScans,
    noPassAlerts,
    pendingAlerts,
    ticketsIssued,
    revenue: Number(revenue.toFixed(2)),
    complianceRate,
    activePasses: (data.passes || []).filter((p) => evaluatePassStatus(p).result === 'valid').length,
  };
}

function createAppServer(options = {}) {
  const store = new Store(options.storePath || STORE_PATH);
  const sseClients = new Set();

  function broadcast(eventName, payload) {
    const msg = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
    for (const res of sseClients) {
      try {
        res.write(msg);
      } catch {
        sseClients.delete(res);
      }
    }
  }

  function sendJson(res, statusCode, body) {
    const json = JSON.stringify(body);
    res.writeHead(statusCode, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    });
    res.end(json);
  }

  function readBody(req) {
    return new Promise((resolve, reject) => {
      const chunks = [];
      let size = 0;
      req.on('data', (chunk) => {
        size += chunk.length;
        if (size > 5 * 1024 * 1024) {
          reject(new Error('Payload too large'));
          req.destroy();
          return;
        }
        chunks.push(chunk);
      });
      req.on('end', () => {
        if (chunks.length === 0) return resolve({});
        try {
          resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
        } catch {
          reject(new Error('Invalid JSON payload'));
        }
      });
      req.on('error', reject);
    });
  }

  const server = http.createServer(async (req, res) => {
    const parsedUrl = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    const pathname = parsedUrl.pathname;

    // SSE stream for real-time Bus Camera -> Conductor Machine sync
    if (req.method === 'GET' && pathname === '/api/events') {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
      });
      res.write(`event: connected\ndata: ${JSON.stringify({ ok: true, time: new Date().toISOString() })}\n\n`);
      sseClients.add(res);
      const keepAlive = setInterval(() => {
        try {
          res.write(': ping\n\n');
        } catch {
          clearInterval(keepAlive);
          sseClients.delete(res);
        }
      }, 20000);
      req.on('close', () => {
        clearInterval(keepAlive);
        sseClients.delete(res);
      });
      return;
    }

    if (req.method === 'GET' && pathname === '/api/health') {
      return sendJson(res, 200, { ok: true, timestamp: new Date().toISOString() });
    }

    if (req.method === 'GET' && pathname === '/api/state') {
      return sendJson(res, 200, {
        busConfig: store.data.busConfig,
        passes: store.data.passes,
        scanEvents: store.data.scanEvents.slice(0, 100),
        tickets: store.data.tickets.slice(0, 100),
        stats: computeStats(store.data),
        tiers: PASS_TIERS,
      });
    }

    if (req.method === 'POST' && pathname === '/api/passes') {
      try {
        const body = await readBody(req);
        const holderName = String(body.holderName || '').trim();
        if (!holderName) {
          return sendJson(res, 400, { error: 'Passenger full name is required' });
        }
        const tierKey = PASS_TIERS[body.tier] ? body.tier : 'monthly';
        const tierInfo = PASS_TIERS[tierKey];
        const now = new Date();
        const id = body.id && /^BP-[A-Z0-9-]+$/i.test(body.id)
          ? body.id.toUpperCase()
          : `BP-2026-${Math.floor(1000 + Math.random() * 9000)}`;

        if (store.data.passes.some((p) => p.id === id)) {
          return sendJson(res, 409, { error: `Pass ID ${id} already exists` });
        }

        const newPass = {
          id,
          holderName,
          phone: String(body.phone || '+1 (555) 010-0000').trim(),
          tier: tierKey,
          tierLabel: tierInfo.label,
          zones: String(body.zones || 'Zone 1–3 • All City & Metro').trim(),
          status: body.status === 'expired' || body.status === 'suspended' ? body.status : 'active',
          validFrom: body.validFrom || now.toISOString().slice(0, 10),
          validUntil: body.validUntil || addDaysISO(now, tierInfo.days),
          avatarColor: body.avatarColor || '#0ea5e9',
          avatarHair: body.avatarHair || '#1e293b',
          avatarSkin: body.avatarSkin || '#e0ac69',
          jacketColor: body.jacketColor || '#1d4ed8',
          photoDataUrl: typeof body.photoDataUrl === 'string' && body.photoDataUrl.startsWith('data:image/')
            ? body.photoDataUrl
            : null,
          visualSignature: Array.isArray(body.visualSignature) && body.visualSignature.length > 0
            ? body.visualSignature.map((n) => Number(n) || 0)
            : buildSeedSignature(`${id}:${holderName}`),
          createdAt: now.toISOString(),
        };

        store.data.passes.unshift(newPass);
        await store.save();
        const stats = computeStats(store.data);
        broadcast('pass_updated', { action: 'created', pass: newPass, stats });
        return sendJson(res, 201, { pass: newPass, stats });
      } catch (err) {
        return sendJson(res, 400, { error: err.message });
      }
    }

    if (req.method === 'PATCH' && pathname.startsWith('/api/passes/')) {
      const passId = decodeURIComponent(pathname.slice('/api/passes/'.length));
      const pass = store.data.passes.find((p) => p.id === passId);
      if (!pass) {
        return sendJson(res, 404, { error: 'Pass not found' });
      }
      try {
        const body = await readBody(req);
        if (body.status && ['active', 'expired', 'suspended'].includes(body.status)) {
          pass.status = body.status;
          if (body.status === 'active') {
            const today = new Date().toISOString().slice(0, 10);
            if (!pass.validUntil || pass.validUntil < today) {
              const days = (PASS_TIERS[pass.tier] && PASS_TIERS[pass.tier].days) || 30;
              pass.validUntil = addDaysISO(new Date(), days);
            }
          } else if (body.status === 'expired') {
            pass.validUntil = addDaysISO(new Date(), -1);
          }
        }
        if (body.renewDays) {
          pass.status = 'active';
          pass.validUntil = addDaysISO(new Date(), Number(body.renewDays) || 30);
        }
        if (Array.isArray(body.visualSignature) && body.visualSignature.length > 0) {
          pass.visualSignature = body.visualSignature.map((n) => Number(n) || 0);
        }
        if (typeof body.photoDataUrl === 'string' && body.photoDataUrl.startsWith('data:image/')) {
          pass.photoDataUrl = body.photoDataUrl;
        }
        await store.save();
        const stats = computeStats(store.data);
        broadcast('pass_updated', { action: 'updated', pass, stats });
        return sendJson(res, 200, { pass, stats });
      } catch (err) {
        return sendJson(res, 400, { error: err.message });
      }
    }

    if (req.method === 'DELETE' && pathname.startsWith('/api/passes/')) {
      const passId = decodeURIComponent(pathname.slice('/api/passes/'.length));
      const idx = store.data.passes.findIndex((p) => p.id === passId);
      if (idx === -1) {
        return sendJson(res, 404, { error: 'Pass not found' });
      }
      const [removed] = store.data.passes.splice(idx, 1);
      await store.save();
      const stats = computeStats(store.data);
      broadcast('pass_updated', { action: 'deleted', pass: removed, stats });
      return sendJson(res, 200, { deleted: removed.id, stats });
    }

    if (req.method === 'POST' && pathname === '/api/scan') {
      try {
        const body = await readBody(req);
        const source = ['bus_camera', 'conductor_etm', 'webcam', 'nfc_tap'].includes(body.source)
          ? body.source
          : 'bus_camera';

        let matchedPass = null;
        let matchConfidence = Number(body.confidence) || 0;
        let matchMethod = 'none';

        // 1. Direct QR / NFC / Pass ID lookup
        if (body.passId) {
          const cleanId = String(body.passId).trim().toUpperCase();
          matchedPass = store.data.passes.find((p) => p.id.toUpperCase() === cleanId) || null;
          if (matchedPass) {
            matchConfidence = matchConfidence || 0.99;
            matchMethod = source === 'nfc_tap' ? 'nfc_token' : 'qr_biometric';
          }
        }

        // 2. Visual / Facial descriptor similarity matching when no direct Pass ID matched
        if (!matchedPass && Array.isArray(body.visualSignature) && body.visualSignature.length > 0) {
          const threshold = Number(body.threshold) || 0.92;
          let bestScore = 0;
          let bestCandidate = null;
          for (const candidate of store.data.passes) {
            if (!Array.isArray(candidate.visualSignature)) continue;
            const sim = cosineSimilarity(body.visualSignature, candidate.visualSignature);
            if (sim > bestScore) {
              bestScore = sim;
              bestCandidate = candidate;
            }
          }
          if (bestCandidate && bestScore >= threshold) {
            matchedPass = bestCandidate;
            matchConfidence = Number(bestScore.toFixed(3));
            matchMethod = 'visual_face_match';
          } else {
            matchConfidence = Number(bestScore.toFixed(3));
          }
        }

        const evalResult = evaluatePassStatus(matchedPass);
        const now = new Date();
        const scanEvent = {
          id: `SCN-${Date.now().toString().slice(-5)}-${Math.floor(10 + Math.random() * 90)}`,
          timestamp: now.toISOString(),
          source,
          matchMethod,
          result: evalResult.result,
          passId: matchedPass ? matchedPass.id : (body.passId || null),
          personName: matchedPass
            ? matchedPass.holderName
            : (String(body.personName || '').trim() || 'Unidentified Boarding Passenger'),
          tierLabel: matchedPass ? matchedPass.tierLabel : 'No Active Pass',
          zones: matchedPass ? matchedPass.zones : null,
          validUntil: matchedPass ? matchedPass.validUntil : null,
          confidence: matchConfidence || (matchedPass ? 0.97 : 0.91),
          headline: evalResult.headline,
          detail: evalResult.detail,
          snapshotDataUrl: typeof body.snapshotDataUrl === 'string' && body.snapshotDataUrl.startsWith('data:image/')
            ? body.snapshotDataUrl
            : null,
          resolved: evalResult.result === 'valid',
          resolution: evalResult.result === 'valid' ? 'auto_boarded' : 'awaiting_conductor',
        };

        store.data.scanEvents.unshift(scanEvent);
        if (store.data.scanEvents.length > 200) {
          store.data.scanEvents.length = 200;
        }
        await store.save();

        const stats = computeStats(store.data);
        const payload = { scanEvent, pass: matchedPass, stats };
        broadcast('scan_alert', payload);
        return sendJson(res, 201, payload);
      } catch (err) {
        return sendJson(res, 400, { error: err.message });
      }
    }

    if (req.method === 'POST' && pathname === '/api/tickets') {
      try {
        const body = await readBody(req);
        const ticketType = body.ticketType === 'day_pass' ? 'day_pass' : 'single_ride';
        const amount = ticketType === 'day_pass'
          ? store.data.busConfig.dayPassFare
          : store.data.busConfig.singleFare;
        const action = body.action === 'flagged' || body.action === 'dismissed'
          ? body.action
          : 'ticket_issued';

        const scanEvent = body.scanId
          ? store.data.scanEvents.find((s) => s.id === body.scanId)
          : null;

        if (scanEvent) {
          scanEvent.resolved = true;
          scanEvent.resolution = action;
        }

        let ticket = null;
        if (action === 'ticket_issued') {
          ticket = {
            id: `TKT-${Date.now().toString().slice(-6)}`,
            scanId: scanEvent ? scanEvent.id : null,
            passengerName: String(body.passengerName || (scanEvent && scanEvent.personName) || 'Walk-in Passenger'),
            ticketType,
            ticketLabel: ticketType === 'day_pass' ? '24-Hour Day Pass' : 'Single Ride Fare',
            amount,
            routeCode: store.data.busConfig.routeCode,
            busNumber: store.data.busConfig.busNumber,
            issuedBy: store.data.busConfig.conductorName,
            issuedAt: new Date().toISOString(),
          };
          store.data.tickets.unshift(ticket);
        }

        await store.save();
        const stats = computeStats(store.data);
        const payload = { ticket, scanEvent, stats };
        broadcast('conductor_action', payload);
        return sendJson(res, 201, payload);
      } catch (err) {
        return sendJson(res, 400, { error: err.message });
      }
    }

    if (req.method === 'POST' && pathname === '/api/reset-demo') {
      store.data = createInitialStore();
      await store.save();
      const stats = computeStats(store.data);
      broadcast('demo_reset', {
        busConfig: store.data.busConfig,
        passes: store.data.passes,
        scanEvents: store.data.scanEvents,
        tickets: store.data.tickets,
        stats,
      });
      return sendJson(res, 200, { ok: true, stats });
    }

    // Serve static files from public/
    const safePath = pathname === '/' ? '/index.html' : pathname;
    const resolvedPath = path.normalize(path.join(PUBLIC_DIR, safePath));
    if (!resolvedPath.startsWith(PUBLIC_DIR)) {
      res.writeHead(403);
      return res.end('Forbidden');
    }

    fs.readFile(resolvedPath, (err, content) => {
      if (err) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        return res.end('Not Found');
      }
      const ext = path.extname(resolvedPath).toLowerCase();
      res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
      res.end(content);
    });
  });

  return { server, store };
}

if (require.main === module) {
  const { server } = createAppServer();
  server.listen(PORT, '127.0.0.1', () => {
    console.log(`Digital Bus Pass server running at http://localhost:${PORT}`);
  });
}

module.exports = {
  createAppServer,
  cosineSimilarity,
  evaluatePassStatus,
  buildSeedSignature,
  PASS_TIERS,
};
