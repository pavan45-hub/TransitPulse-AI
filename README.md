# TransitPulse AI — Digital Bus Pass & Auto-Boarding Scanner

A full-stack web application for **digital bus passes**, **automated bus entrance passenger scanning**, and **real-time conductor ticket machine notifications**.

## Key Features

- **Bus Entrance Optical & Pass Scanner (`Split Command` & `Bus Door Camera` views)**
  - **Bus Door Simulator**: Animated HTML5 `<canvas>` bus doorway scanner where boarding passengers walk through the optical detection zone, automatically triggering pass verification (`PASS VERIFIED`, `NO PASS DETECTED`, or `PASS EXPIRED / SUSPENDED`).
  - **Live Webcam + QR / Visual Biometric Mode**: Uses WebRTC (`getUserMedia`), Chrome's `BarcodeDetector` / `FaceDetector` APIs (with fallback visual descriptor matching), and passenger photo upload testing.
- **Conductor Handheld Ticket Machine (`ETM-09`)**
  - Real-time synchronization with the bus door camera over **Server-Sent Events (`/api/events`)**.
  - Instant visual flash, toast notification, and Web Audio chime/alert whenever a boarding passenger has no valid pass.
  - One-tap actions to issue a **Single Ride Ticket ($2.50)** or **24-Hour Day Pass ($5.00)** with an instant digital receipt, flag fare evasion, or verify passes manually by Pass ID / NFC tap.
- **Passenger Digital Bus Pass Wallet & Enrollment**
  - Interactive digital pass card with holographic sheen, live scannable pure-JS QR code, pass tier, route zones, and validity dates.
  - Enroll new passengers with webcam snapshot or uploaded face photo for visual matching.
- **Pass Registry & Boarding Audit Log**
  - Toggle pass statuses (`Active`, `Expired`, `Suspended`) in real time and inspect timestamped camera and conductor logs.

## Tech Stack

- **Backend**: Zero-dependency Node.js HTTP + Server-Sent Events (SSE) server (`server.js`) with atomic JSON persistence (`data/store.json`, auto-seeded on first startup).
- **Frontend**: Vanilla HTML5, CSS3, ES6+ JavaScript, HTML5 Canvas, WebRTC, and Web Audio API.
- **Tests**: Node.js built-in test runner (`node --test tests/server.test.js`).

## Getting Started

```bash
npm install   # optional (zero runtime dependencies)
npm start     # starts server on http://localhost:3456
```

Run tests:

```bash
npm test
```
