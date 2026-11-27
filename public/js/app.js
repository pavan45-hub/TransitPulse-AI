/**
 * Main TransitPulse AI application controller.
 * Connects Bus Door Camera (Simulator + Live Webcam/Photo), Conductor Machine (ETM),
 * Digital Pass Wallet, and Pass Registry via REST + real-time SSE.
 */
(function () {
  const state = {
    busConfig: null,
    passes: [],
    scanEvents: [],
    tickets: [],
    stats: {},
    activeTab: 'split',
    camMode: 'simulator',
    selectedWalletPassId: null,
    activeAlertScan: null,
    enrollPhotoDataUrl: null,
    enrollSignature: null,
    webcamStream: null,
    webcamAutoTimer: null,
    enrollWebcamStream: null,
    seenScanIds: new Set(),
  };

  // DOM helpers
  const $ = (id) => document.getElementById(id);
  const esc = (str) => String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

  function formatTime(iso) {
    if (!iso) return '—';
    return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  }

  function avatarInitials(name) {
    return String(name || '?')
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((s) => s[0]?.toUpperCase() || '')
      .join('') || '?';
  }

  async function api(url, options = {}) {
    const res = await fetch(url, {
      headers: { 'Content-Type': 'application/json' },
      ...options,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || `Request failed (${res.status})`);
    }
    return data;
  }

  // Toast Notification Engine
  function showToast(resultType, title, message) {
    const stack = $('toastStack');
    const toast = document.createElement('div');
    toast.className = `toast ${resultType}`;
    const icon = resultType === 'valid' ? '✅' : (resultType === 'no_pass' ? '🚨' : '⚠️');
    toast.innerHTML = `
      <div class="toast-icon">${icon}</div>
      <div>
        <div class="toast-title">${esc(title)}</div>
        <div class="toast-msg">${esc(message)}</div>
      </div>
    `;
    stack.prepend(toast);
    while (stack.children.length > 4) {
      stack.lastElementChild.remove();
    }
    setTimeout(() => {
      toast.remove();
    }, 5200);
  }

  // Update Camera HUD Overlay Banner
  let hudTimer = null;
  function updateCameraHud(scanEvent) {
    const banner = $('cameraHudBanner');
    const badge = $('hudStatusBadge');
    const headline = $('hudHeadline');
    const detail = $('hudDetail');
    banner.classList.remove('hidden', 'state-valid', 'state-danger', 'state-warning');

    if (scanEvent.result === 'valid') {
      banner.classList.add('state-valid');
      badge.textContent = 'PASS VERIFIED';
    } else if (scanEvent.result === 'no_pass') {
      banner.classList.add('state-danger');
      badge.textContent = 'NO PASS ALERT';
    } else {
      banner.classList.add('state-warning');
      badge.textContent = scanEvent.result.toUpperCase();
    }

    headline.textContent = `${scanEvent.personName}${scanEvent.passId ? ` (${scanEvent.passId})` : ''}`;
    detail.textContent = scanEvent.detail;

    clearTimeout(hudTimer);
    hudTimer = setTimeout(() => {
      banner.classList.add('hidden');
    }, 4500);
  }

  // Handle incoming scan event (from SSE or direct API response, deduplicated)
  function handleIncomingScan(payload) {
    const ev = payload.scanEvent;
    if (!ev || state.seenScanIds.has(ev.id)) return;
    state.seenScanIds.add(ev.id);

    state.scanEvents.unshift(ev);
    if (state.scanEvents.length > 100) state.scanEvents.length = 100;
    if (payload.stats) state.stats = payload.stats;

    // Audio & visual notification
    if (ev.result === 'valid') {
      TransitAudio.playValid();
      showToast('valid', `Pass Verified: ${ev.personName}`, `${ev.tierLabel} • Auto-boarded`);
    } else if (ev.result === 'no_pass') {
      TransitAudio.playNoPassAlert();
      showToast('no_pass', `NO PASS DETECTED: ${ev.personName}`, 'Conductor notification sent — issue ticket or verify.');
    } else {
      TransitAudio.playWarning();
      showToast(ev.result, `${ev.headline}: ${ev.personName}`, ev.detail);
    }

    // Highlight in Conductor Handheld Machine
    state.activeAlertScan = ev;
    updateCameraHud(ev);
    renderTelemetry();
    renderConductorMachine();
    renderRegistry();
  }

  // Render KPI strip
  function renderTelemetry() {
    const s = state.stats || {};
    $('statTotalScans').textContent = s.totalScans ?? 0;
    $('statValidScans').textContent = s.validScans ?? 0;
    $('statNoPassAlerts').textContent = s.noPassAlerts ?? 0;
    $('statTicketsIssued').innerHTML = `${s.ticketsIssued ?? 0} <span class="kpi-sub" id="statRevenue">$${Number(s.revenue || 0).toFixed(2)}</span>`;
    $('statCompliance').textContent = `${s.complianceRate ?? 100}%`;

    const pending = Number(s.pendingAlerts || 0);
    const badge = $('pendingAlertsBadge');
    if (pending > 0) {
      badge.textContent = pending;
      badge.classList.remove('hidden');
    } else {
      badge.classList.add('hidden');
    }
    $('etmQueueCount').textContent = `${pending} alert${pending === 1 ? '' : 's'} pending`;
  }

  // Render Conductor Machine Screen & Feed
  function renderConductorMachine() {
    const screen = $('etmAlertScreen');
    const pill = $('etmAlertPill');
    const conf = $('etmAlertConf');
    const avatar = $('etmAvatarSlot');
    const nameEl = $('etmAlertName');
    const detailEl = $('etmAlertDetail');
    const metaRow = $('etmAlertMeta');
    const actionBar = $('etmActionBar');

    const ev = state.activeAlertScan || state.scanEvents[0] || null;
    screen.className = 'etm-alert-screen';

    if (!ev) {
      screen.classList.add('idle');
      pill.textContent = 'MONITORING DOOR';
      conf.textContent = 'Auto-Scan Armed';
      nameEl.textContent = 'Awaiting Next Boarding Passenger';
      detailEl.textContent = 'Bus entrance camera will automatically push pass verification alerts here.';
      metaRow.innerHTML = '';
      actionBar.classList.add('hidden');
    } else {
      screen.classList.add(ev.result);
      pill.textContent = ev.headline;
      conf.textContent = `${Math.round((ev.confidence || 0.95) * 100)}% conf • ${formatTime(ev.timestamp)}`;
      nameEl.textContent = ev.personName;
      detailEl.textContent = ev.detail;

      const pass = ev.passId ? state.passes.find((p) => p.id === ev.passId) : null;
      if (ev.snapshotDataUrl) {
        avatar.innerHTML = `<img src="${ev.snapshotDataUrl}" alt="${esc(ev.personName)}" />`;
      } else if (pass && pass.photoDataUrl) {
        avatar.innerHTML = `<img src="${pass.photoDataUrl}" alt="${esc(pass.holderName)}" />`;
      } else {
        avatar.style.background = pass ? pass.avatarColor : '#dc2626';
        avatar.textContent = ev.result === 'no_pass' && !pass ? '!' : avatarInitials(ev.personName);
      }

      metaRow.innerHTML = `
        <span>Source: <strong>${esc(ev.source)}</strong></span>
        ${ev.passId ? `<span>Pass: <strong>${esc(ev.passId)}</strong></span>` : ''}
        <span>Status: <strong>${esc(ev.resolution)}</strong></span>
      `;

      if (ev.result !== 'valid' && !ev.resolved) {
        actionBar.classList.remove('hidden');
      } else {
        actionBar.classList.add('hidden');
      }
    }

    // Feed list
    const feedEl = $('etmFeedList');
    if (state.scanEvents.length === 0) {
      feedEl.innerHTML = '<div class="feed-item"><span>No boarding scans recorded yet.</span></div>';
      return;
    }

    feedEl.innerHTML = state.scanEvents.slice(0, 20).map((item) => `
      <div class="feed-item ${esc(item.result)}" data-scan-id="${esc(item.id)}">
        <div class="feed-item-main">
          <strong>${esc(item.personName)} ${item.passId ? `(${esc(item.passId)})` : ''}</strong>
          <span>${esc(item.tierLabel)} • ${esc(item.resolution.replace(/_/g, ' '))}</span>
        </div>
        <div class="feed-item-right">
          <span class="status-tag ${esc(item.result)}">${esc(item.result.replace('_', ' '))}</span>
          <div>${formatTime(item.timestamp)}</div>
        </div>
      </div>
    `).join('');
  }

  // Render Digital Pass Wallet
  function renderWallet() {
    const select = $('selectWalletPass');
    if (state.passes.length === 0) {
      select.innerHTML = '<option value="">No passes registered</option>';
      return;
    }

    if (!state.selectedWalletPassId || !state.passes.some((p) => p.id === state.selectedWalletPassId)) {
      state.selectedWalletPassId = state.passes[0].id;
    }

    select.innerHTML = state.passes.map((p) =>
      `<option value="${esc(p.id)}" ${p.id === state.selectedWalletPassId ? 'selected' : ''}>${esc(p.holderName)} (${esc(p.id)}) — ${esc(p.status.toUpperCase())}</option>`
    ).join('');

    const pass = state.passes.find((p) => p.id === state.selectedWalletPassId);
    if (!pass) return;

    $('cardPassTier').textContent = pass.tierLabel;
    $('cardHolderName').textContent = pass.holderName;
    $('cardPassId').textContent = pass.id;
    $('cardZones').textContent = pass.zones;
    $('cardValidFrom').textContent = pass.validFrom;
    $('cardValidUntil').textContent = pass.validUntil;

    const pill = $('cardPassStatus');
    pill.textContent = pass.status.toUpperCase();
    pill.className = `pass-status-pill ${pass.status}`;

    const photoFrame = $('cardPhotoFrame');
    if (pass.photoDataUrl) {
      photoFrame.innerHTML = `<img src="${pass.photoDataUrl}" alt="${esc(pass.holderName)}" />`;
    } else {
      photoFrame.style.background = pass.avatarColor || '#0284c7';
      photoFrame.textContent = avatarInitials(pass.holderName);
    }

    TransitQR.renderQR($('passQrCanvas'), `TRANSITPULSE:${pass.id}`);
  }

  // Render Pass Registry & Audit Log tables
  function renderRegistry() {
    const q = ($('inputSearchRegistry').value || '').trim().toLowerCase();
    const filteredPasses = state.passes.filter((p) =>
      !q || p.holderName.toLowerCase().includes(q) || p.id.toLowerCase().includes(q)
    );

    $('registryPassesBody').innerHTML = filteredPasses.map((p) => `
      <tr>
        <td><code>${esc(p.id)}</code></td>
        <td><strong>${esc(p.holderName)}</strong></td>
        <td>${esc(p.tierLabel)}</td>
        <td>${esc(p.validUntil)}</td>
        <td><span class="status-tag ${esc(p.status)}">${esc(p.status)}</span></td>
        <td>
          <div class="action-row">
            ${p.status !== 'active'
              ? `<button class="btn-valid btn-sm" data-pass-action="activate" data-pass-id="${esc(p.id)}">Activate</button>`
              : `<button class="btn-warning btn-sm" data-pass-action="expire" data-pass-id="${esc(p.id)}">Expire</button>`}
            ${p.status !== 'suspended'
              ? `<button class="btn-secondary btn-sm" data-pass-action="suspend" data-pass-id="${esc(p.id)}">Suspend</button>`
              : ''}
            <button class="btn-danger btn-sm" data-pass-action="delete" data-pass-id="${esc(p.id)}">Delete</button>
          </div>
        </td>
      </tr>
    `).join('') || '<tr><td colspan="6">No matching passes.</td></tr>';

    $('registryLogsBody').innerHTML = state.scanEvents.slice(0, 40).map((ev) => `
      <tr>
        <td>${formatTime(ev.timestamp)}</td>
        <td>${esc(ev.source)}</td>
        <td><strong>${esc(ev.personName)}</strong> ${ev.passId ? `<br><small>${esc(ev.passId)}</small>` : ''}</td>
        <td><span class="status-tag ${esc(ev.result)}">${esc(ev.result.replace('_', ' '))}</span></td>
        <td>${esc(ev.resolution.replace(/_/g, ' '))}</td>
      </tr>
    `).join('') || '<tr><td colspan="5">No scan logs yet.</td></tr>';
  }

  function showReceipt(ticket) {
    if (!ticket) return;
    $('etmLatestReceipt').classList.remove('hidden');
    $('etmReceiptBody').innerHTML = `
      <div><strong>Ticket ID:</strong> ${esc(ticket.id)}</div>
      <div><strong>Passenger:</strong> ${esc(ticket.passengerName)}</div>
      <div><strong>Type:</strong> ${esc(ticket.ticketLabel)} ($${Number(ticket.amount).toFixed(2)})</div>
      <div><strong>Route:</strong> ${esc(ticket.routeCode)} (${esc(ticket.busNumber)})</div>
      <div><strong>Issued:</strong> ${formatTime(ticket.issuedAt)} by ${esc(ticket.issuedBy)}</div>
    `;
  }

  // Tab & View Switching
  function switchTab(tabName) {
    state.activeTab = tabName;
    document.querySelectorAll('.nav-tab').forEach((btn) => {
      const isMatch = btn.dataset.tab === tabName;
      btn.classList.toggle('active', isMatch);
      btn.setAttribute('aria-selected', String(isMatch));
    });

    const workspace = document.querySelector('.workspace');
    workspace.classList.toggle('single-view', tabName !== 'split');

    document.querySelectorAll('.workspace > .panel').forEach((panel) => {
      const views = (panel.dataset.views || '').split(/\s+/);
      panel.classList.toggle('hidden', !views.includes(tabName));
    });
  }

  // Camera Input Mode Switching (Simulator vs Live Webcam)
  function switchCameraMode(mode) {
    state.camMode = mode;
    document.querySelectorAll('.mode-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.camMode === mode);
    });
    const isWebcam = mode === 'webcam';
    $('busCameraCanvas').classList.toggle('hidden', isWebcam);
    $('webcamStage').classList.toggle('hidden', !isWebcam);
    $('simControls').classList.toggle('hidden', isWebcam);
    $('webcamControls').classList.toggle('hidden', !isWebcam);
  }

  // Live Webcam Scanning
  async function startWebcam() {
    $('webcamErrorMsg').classList.add('hidden');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment', width: { ideal: 840 }, height: { ideal: 460 } },
        audio: false,
      });
      state.webcamStream = stream;
      const video = $('webcamVideo');
      video.srcObject = stream;
      await video.play();
      $('webcamPlaceholder').classList.add('hidden');

      if ($('chkWebcamAutoScan').checked) {
        startWebcamAutoLoop();
      }
    } catch (err) {
      $('webcamErrorMsg').textContent = `Camera unavailable (${err.message}). Use "Test With Passenger Photo" or "Bus Door Simulator" instead.`;
      $('webcamErrorMsg').classList.remove('hidden');
    }
  }

  function stopWebcam() {
    clearInterval(state.webcamAutoTimer);
    state.webcamAutoTimer = null;
    if (state.webcamStream) {
      state.webcamStream.getTracks().forEach((t) => t.stop());
      state.webcamStream = null;
    }
    $('webcamVideo').srcObject = null;
    $('webcamPlaceholder').classList.remove('hidden');
    const overlay = $('webcamOverlay');
    overlay.getContext('2d').clearRect(0, 0, overlay.width, overlay.height);
  }

  function startWebcamAutoLoop() {
    clearInterval(state.webcamAutoTimer);
    state.webcamAutoTimer = setInterval(() => {
      if (state.camMode === 'webcam' && state.webcamStream && $('chkWebcamAutoScan').checked) {
        scanImageOrVideoFrame($('webcamVideo'), 'webcam');
      }
    }, 2500);
  }

  async function scanImageOrVideoFrame(source, sourceName = 'webcam') {
    const overlay = $('webcamOverlay');
    const ctx = overlay.getContext('2d');
    ctx.clearRect(0, 0, overlay.width, overlay.height);

    const features = await TransitVision.detectFrameFeatures(source);
    let cropBox = null;
    if (features.faces.length > 0) {
      const f = features.faces[0];
      cropBox = { x: f.x, y: f.y, width: f.width, height: f.height };
      // Draw tracking box scaled to overlay
      const sw = source.videoWidth || source.naturalWidth || overlay.width;
      const sh = source.videoHeight || source.naturalHeight || overlay.height;
      const sx = overlay.width / sw;
      const sy = overlay.height / sh;
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 3;
      ctx.strokeRect(f.x * sx, f.y * sy, f.width * sx, f.height * sy);
    }

    const visualSignature = TransitVision.extractSignatureFromSource(source, cropBox);
    const snapshotDataUrl = TransitVision.createThumbnailDataUrl(source, cropBox);

    const resp = await api('/api/scan', {
      method: 'POST',
      body: JSON.stringify({
        source: sourceName,
        passId: features.passIdFromQr,
        visualSignature,
        snapshotDataUrl,
        personName: features.passIdFromQr ? undefined : 'Camera Detected Passenger',
      }),
    });
    handleIncomingScan(resp);
  }

  // Trigger scan from Simulator or Wallet
  async function performScan(scanPayload) {
    const resp = await api('/api/scan', {
      method: 'POST',
      body: JSON.stringify(scanPayload),
    });
    handleIncomingScan(resp);
    return resp;
  }

  // Conductor action (issue ticket / flag / dismiss)
  async function performConductorAction(action, ticketType = 'single_ride', customName = null) {
    const scanId = state.activeAlertScan && !state.activeAlertScan.resolved
      ? state.activeAlertScan.id
      : null;

    const passengerName = customName
      || (state.activeAlertScan ? state.activeAlertScan.personName : 'Walk-in Passenger');

    const resp = await api('/api/tickets', {
      method: 'POST',
      body: JSON.stringify({ scanId, action, ticketType, passengerName }),
    });

    if (resp.ticket) {
      TransitAudio.playTicketPrint();
      showReceipt(resp.ticket);
      showToast('valid', `Ticket Issued: ${resp.ticket.id}`, `${resp.ticket.ticketLabel} ($${Number(resp.ticket.amount).toFixed(2)}) for ${resp.ticket.passengerName}`);
    } else {
      showToast('expired', `Alert Updated`, `Marked as ${action}`);
    }

    await refreshState();
  }

  async function refreshState() {
    const data = await api('/api/state');
    state.busConfig = data.busConfig;
    state.passes = data.passes;
    state.scanEvents = data.scanEvents;
    state.tickets = data.tickets;
    state.stats = data.stats;
    for (const ev of state.scanEvents) state.seenScanIds.add(ev.id);

    if (state.busConfig) {
      $('busHeaderMeta').textContent = `Route ${state.busConfig.routeCode} • ${state.busConfig.routeName} • ${state.busConfig.busNumber}`;
    }

    renderTelemetry();
    renderConductorMachine();
    renderWallet();
    renderRegistry();
  }

  function connectSSE() {
    const es = new EventSource('/api/events');
    const chip = $('etmConnectionChip');

    es.addEventListener('connected', () => {
      chip.textContent = '● SSE Synced';
    });

    es.addEventListener('scan_alert', (e) => {
      const payload = JSON.parse(e.data);
      handleIncomingScan(payload);
    });

    es.addEventListener('conductor_action', (e) => {
      const payload = JSON.parse(e.data);
      if (payload.stats) state.stats = payload.stats;
      if (payload.scanEvent) {
        const idx = state.scanEvents.findIndex((s) => s.id === payload.scanEvent.id);
        if (idx >= 0) state.scanEvents[idx] = payload.scanEvent;
        if (state.activeAlertScan && state.activeAlertScan.id === payload.scanEvent.id) {
          state.activeAlertScan = payload.scanEvent;
        }
      }
      renderTelemetry();
      renderConductorMachine();
      renderRegistry();
    });

    es.addEventListener('pass_updated', () => {
      refreshState().catch(() => {});
    });

    es.addEventListener('demo_reset', () => {
      state.seenScanIds.clear();
      state.activeAlertScan = null;
      refreshState().catch(() => {});
    });

    es.onerror = () => {
      chip.textContent = '○ Reconnecting...';
    };
  }

  // Initialization & Event Bindings
  async function init() {
    await refreshState();
    connectSSE();

    // Clock in ETM
    setInterval(() => {
      $('etmClock').textContent = new Date().toLocaleTimeString();
    }, 1000);
    $('etmClock').textContent = new Date().toLocaleTimeString();

    // Bus Camera Simulator
    const sim = new BusCameraSimulator($('busCameraCanvas'), {
      getPasses: () => state.passes,
      onAutoScan: (scanReq) => performScan(scanReq),
    });

    // Navigation Tabs
    document.querySelectorAll('.nav-tab').forEach((btn) => {
      btn.addEventListener('click', () => switchTab(btn.dataset.tab));
    });

    // Camera Mode Switch
    document.querySelectorAll('.mode-btn').forEach((btn) => {
      btn.addEventListener('click', () => switchCameraMode(btn.dataset.camMode));
    });

    // Audio Toggle
    $('btnSoundToggle').addEventListener('click', () => {
      const next = !TransitAudio.isEnabled();
      TransitAudio.setEnabled(next);
      $('soundIcon').textContent = next ? '🔊' : '🔇';
      $('btnSoundToggle').querySelector('.btn-label').textContent = next ? 'Audio On' : 'Muted';
      $('btnSoundToggle').setAttribute('aria-pressed', String(next));
    });

    // Reset Demo
    $('btnResetDemo').addEventListener('click', async () => {
      await api('/api/reset-demo', { method: 'POST' });
      state.seenScanIds.clear();
      state.activeAlertScan = null;
      $('etmLatestReceipt').classList.add('hidden');
      await refreshState();
      showToast('valid', 'Demo Reset', 'Seeded passes and boarding history restored.');
    });

    // Simulator Controls
    $('btnSpawnValid').addEventListener('click', () => sim.spawnPassenger('valid'));
    $('btnSpawnNoPass').addEventListener('click', () => sim.spawnPassenger('no_pass'));
    $('btnSpawnExpired').addEventListener('click', () => sim.spawnPassenger('expired'));
    $('btnSpawnCrowd').addEventListener('click', () => sim.spawnCrowd(3));
    $('chkAutoStream').addEventListener('change', (e) => sim.setAutoStream(e.target.checked));

    // Webcam Controls
    $('btnStartWebcam').addEventListener('click', startWebcam);
    $('btnStopWebcam').addEventListener('click', stopWebcam);
    $('btnWebcamScanNow').addEventListener('click', () => {
      if (state.webcamStream) scanImageOrVideoFrame($('webcamVideo'), 'webcam');
    });
    $('chkWebcamAutoScan').addEventListener('change', (e) => {
      if (e.target.checked && state.webcamStream) startWebcamAutoLoop();
      else clearInterval(state.webcamAutoTimer);
    });

    const handleTestPhotoUpload = async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        const img = await TransitVision.loadImageFromFile(file);
        await scanImageOrVideoFrame(img, 'webcam');
      } catch (err) {
        showToast('no_pass', 'Photo Scan Error', err.message);
      } finally {
        e.target.value = '';
      }
    };
    $('inputTestPhoto').addEventListener('change', handleTestPhotoUpload);
    $('inputTestPhotoBar').addEventListener('change', handleTestPhotoUpload);

    // Conductor ETM Actions
    $('btnIssueSingleTicket').addEventListener('click', () => performConductorAction('ticket_issued', 'single_ride'));
    $('btnIssueDayPass').addEventListener('click', () => performConductorAction('ticket_issued', 'day_pass'));
    $('btnFlagEvasion').addEventListener('click', () => performConductorAction('flagged'));
    $('btnDismissAlert').addEventListener('click', () => performConductorAction('dismissed'));
    $('btnCloseReceipt').addEventListener('click', () => $('etmLatestReceipt').classList.add('hidden'));

    $('btnQuickWalkInTicket').addEventListener('click', () => {
      performConductorAction('ticket_issued', 'single_ride', 'Walk-in Cash Passenger');
    });

    $('formConductorManualScan').addEventListener('submit', async (e) => {
      e.preventDefault();
      const raw = $('inputManualPassId').value.trim();
      if (!raw) return;
      await performScan({ passId: raw, source: 'conductor_etm' });
      $('inputManualPassId').value = '';
    });

    // Wallet Controls
    $('selectWalletPass').addEventListener('change', (e) => {
      state.selectedWalletPassId = e.target.value;
      renderWallet();
    });

    $('btnSimulateTapBoard').addEventListener('click', () => {
      const pass = state.passes.find((p) => p.id === state.selectedWalletPassId);
      if (!pass) return;
      switchTab('split');
      switchCameraMode('simulator');
      sim.spawnPassenger('specific', pass);
    });

    $('btnSimulateNfc').addEventListener('click', async () => {
      const pass = state.passes.find((p) => p.id === state.selectedWalletPassId);
      if (!pass) return;
      await performScan({ passId: pass.id, source: 'nfc_tap' });
    });

    // Enroll New Pass Photo Upload & Webcam Modal
    $('enrollPhotoFile').addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        const img = await TransitVision.loadImageFromFile(file);
        state.enrollPhotoDataUrl = TransitVision.createThumbnailDataUrl(img);
        state.enrollSignature = TransitVision.extractSignatureFromSource(img);
        $('enrollPhotoPreview').innerHTML = `<img src="${state.enrollPhotoDataUrl}" alt="Passenger preview" />`;
      } catch (err) {
        showToast('no_pass', 'Invalid Photo', err.message);
      } finally {
        e.target.value = '';
      }
    });

    $('btnEnrollClearPhoto').addEventListener('click', () => {
      state.enrollPhotoDataUrl = null;
      state.enrollSignature = null;
      $('enrollPhotoPreview').innerHTML = '<span>No photo selected (avatar will be used)</span>';
    });

    const closeEnrollModal = () => {
      if (state.enrollWebcamStream) {
        state.enrollWebcamStream.getTracks().forEach((t) => t.stop());
        state.enrollWebcamStream = null;
      }
      $('enrollVideo').srcObject = null;
      $('enrollWebcamModal').classList.add('hidden');
    };

    $('btnEnrollWebcamCapture').addEventListener('click', async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
        state.enrollWebcamStream = stream;
        $('enrollVideo').srcObject = stream;
        await $('enrollVideo').play();
        $('enrollWebcamModal').classList.remove('hidden');
      } catch (err) {
        showToast('no_pass', 'Webcam Unavailable', err.message);
      }
    });

    $('btnSnapEnrollPhoto').addEventListener('click', () => {
      const video = $('enrollVideo');
      state.enrollPhotoDataUrl = TransitVision.createThumbnailDataUrl(video);
      state.enrollSignature = TransitVision.extractSignatureFromSource(video);
      $('enrollPhotoPreview').innerHTML = `<img src="${state.enrollPhotoDataUrl}" alt="Captured preview" />`;
      closeEnrollModal();
    });

    $('btnCloseEnrollModal').addEventListener('click', closeEnrollModal);
    $('btnCancelEnrollModal').addEventListener('click', closeEnrollModal);

    // Enroll Form Submit
    $('formEnrollPass').addEventListener('submit', async (e) => {
      e.preventDefault();
      const holderName = $('enrollName').value.trim();
      if (!holderName) return;
      const palette = ['#0284c7', '#7c3aed', '#059669', '#db2777', '#ea580c'];
      const color = palette[Math.floor(Math.random() * palette.length)];

      const created = await api('/api/passes', {
        method: 'POST',
        body: JSON.stringify({
          holderName,
          phone: $('enrollPhone').value.trim(),
          tier: $('enrollTier').value,
          zones: $('enrollZones').value.trim(),
          avatarColor: color,
          jacketColor: color,
          photoDataUrl: state.enrollPhotoDataUrl,
          visualSignature: state.enrollSignature,
        }),
      });

      state.selectedWalletPassId = created.pass.id;
      state.enrollPhotoDataUrl = null;
      state.enrollSignature = null;
      $('formEnrollPass').reset();
      $('enrollPhotoPreview').innerHTML = '<span>No photo selected (avatar will be used)</span>';
      await refreshState();
      showToast('valid', 'Digital Pass Issued', `${created.pass.holderName} (${created.pass.id}) synced to bus scanners.`);
    });

    // Registry Search & Actions
    $('inputSearchRegistry').addEventListener('input', renderRegistry);

    $('registryPassesBody').addEventListener('click', async (e) => {
      const btn = e.target.closest('button[data-pass-action]');
      if (!btn) return;
      const passId = btn.dataset.passId;
      const action = btn.dataset.passAction;

      if (action === 'delete') {
        await api(`/api/passes/${encodeURIComponent(passId)}`, { method: 'DELETE' });
      } else {
        const statusMap = { activate: 'active', expire: 'expired', suspend: 'suspended' };
        await api(`/api/passes/${encodeURIComponent(passId)}`, {
          method: 'PATCH',
          body: JSON.stringify({ status: statusMap[action] }),
        });
      }
      await refreshState();
    });
  }

  document.addEventListener('DOMContentLoaded', init);
})();
