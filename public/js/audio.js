/**
 * Web Audio API synthesizer for Bus Door Scanner & Conductor Machine audio alerts.
 */
(function (global) {
  let ctx = null;
  let enabled = true;

  function ensureContext() {
    if (!enabled) return null;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    if (!ctx) ctx = new AudioCtx();
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    return ctx;
  }

  function playTone(freq, startOffset, duration, type = 'sine', gainPeak = 0.14) {
    const audio = ensureContext();
    if (!audio) return;
    const now = audio.currentTime + startOffset;
    const osc = audio.createOscillator();
    const gain = audio.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(gainPeak, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain);
    gain.connect(audio.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  function playValid() {
    playTone(659.25, 0, 0.12, 'triangle', 0.14);
    playTone(987.77, 0.1, 0.18, 'triangle', 0.16);
  }

  function playNoPassAlert() {
    playTone(340, 0, 0.14, 'sawtooth', 0.12);
    playTone(260, 0.16, 0.22, 'sawtooth', 0.14);
  }

  function playWarning() {
    playTone(440, 0, 0.13, 'square', 0.09);
    playTone(392, 0.15, 0.16, 'square', 0.09);
  }

  function playTicketPrint() {
    playTone(880, 0, 0.07, 'sine', 0.1);
    playTone(1174, 0.08, 0.09, 'sine', 0.1);
  }

  function setEnabled(next) {
    enabled = Boolean(next);
  }

  function isEnabled() {
    return enabled;
  }

  global.TransitAudio = {
    playValid,
    playNoPassAlert,
    playWarning,
    playTicketPrint,
    setEnabled,
    isEnabled,
  };
})(window);
