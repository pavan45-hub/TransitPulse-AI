const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');

const { createAppServer } = require('../server');

async function startTestServer() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'buspass-test-'));
  const storePath = path.join(tmpDir, 'store.json');
  const { server } = createAppServer({ storePath });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  return {
    baseUrl,
    close: async () => {
      await new Promise((resolve) => server.close(resolve));
      fs.rmSync(tmpDir, { recursive: true, force: true });
    },
  };
}

test('GET /api/state returns seeded passes and stats', async () => {
  const srv = await startTestServer();
  try {
    const res = await fetch(`${srv.baseUrl}/api/state`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.ok(Array.isArray(body.passes));
    assert.ok(body.passes.length >= 5);
    assert.equal(body.busConfig.routeCode, '42-A');
  } finally {
    await srv.close();
  }
});

test('POST /api/scan verifies active pass, flags expired pass, and detects no-pass', async () => {
  const srv = await startTestServer();
  try {
    // 1. Valid pass
    const validRes = await fetch(`${srv.baseUrl}/api/scan`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ passId: 'BP-2026-1042', source: 'bus_camera' }),
    });
    assert.equal(validRes.status, 201);
    const validData = await validRes.json();
    assert.equal(validData.scanEvent.result, 'valid');
    assert.equal(validData.scanEvent.resolved, true);

    // 2. Expired pass
    const expRes = await fetch(`${srv.baseUrl}/api/scan`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ passId: 'BP-2026-4410', source: 'bus_camera' }),
    });
    const expData = await expRes.json();
    assert.equal(expData.scanEvent.result, 'expired');
    assert.equal(expData.scanEvent.resolved, false);

    // 3. Person without pass
    const noPassRes = await fetch(`${srv.baseUrl}/api/scan`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ personName: 'Walk-in Rider', source: 'bus_camera' }),
    });
    const noPassData = await noPassRes.json();
    assert.equal(noPassData.scanEvent.result, 'no_pass');
    assert.equal(noPassData.scanEvent.resolved, false);
    assert.equal(noPassData.stats.pendingAlerts, 2);

    // 4. Conductor issues ticket to resolve the no-pass alert
    const ticketRes = await fetch(`${srv.baseUrl}/api/tickets`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        scanId: noPassData.scanEvent.id,
        action: 'ticket_issued',
        ticketType: 'single_ride',
      }),
    });
    assert.equal(ticketRes.status, 201);
    const ticketData = await ticketRes.json();
    assert.equal(ticketData.scanEvent.resolved, true);
    assert.equal(ticketData.ticket.amount, 2.5);
    assert.equal(ticketData.stats.ticketsIssued, 1);
  } finally {
    await srv.close();
  }
});

test('POST /api/passes enrolls passenger with visual signature and matches via /api/scan', async () => {
  const srv = await startTestServer();
  try {
    const signature = Array.from({ length: 48 }, (_, i) => Number(((i % 7) * 0.1 + 0.2).toFixed(3)));
    const createRes = await fetch(`${srv.baseUrl}/api/passes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        holderName: 'Jordan Rivera',
        tier: 'weekly',
        visualSignature: signature,
      }),
    });
    assert.equal(createRes.status, 201);
    const created = await createRes.json();
    assert.equal(created.pass.holderName, 'Jordan Rivera');

    // Scan using slightly noisy visual signature (simulating camera frame)
    const noisySig = signature.map((v, idx) => Number((v + (idx % 2 === 0 ? 0.01 : -0.01)).toFixed(3)));
    const scanRes = await fetch(`${srv.baseUrl}/api/scan`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        source: 'webcam',
        visualSignature: noisySig,
      }),
    });
    const scanData = await scanRes.json();
    assert.equal(scanData.scanEvent.result, 'valid');
    assert.equal(scanData.scanEvent.passId, created.pass.id);
    assert.equal(scanData.scanEvent.matchMethod, 'visual_face_match');
  } finally {
    await srv.close();
  }
});
