# Contributing to YUNO

Thank you for your interest in contributing to **YUNO**!

## Development Setup

1. Fork & clone the repository.
2. Install dependencies (Node.js >= 20):
   ```bash
   npm install
   ```
3. Copy `.env.example` to `.env` if you want to test keyword search with a `YOUTUBE_API_KEY` (never commit `.env`).
4. Build all workspaces:
   ```bash
   npm run build
   ```
5. Run the test suite:
   ```bash
   npm test
   ```
6. Syntax-check the browser extension scripts:
   ```bash
   node --check apps/extension/background.js
   node --check apps/extension/content.js
   node --check apps/extension/popup.js
   node --check apps/extension/screen_bridge.js
   ```

## Guidelines

- Keep **YUNO Core** (`apps/core`) as the single authoritative source of playback session state.
- Keep the **TV surface** (`apps/screen` & `apps/extension`) 100% passive — all active user interactions belong on **YUNO Mobile** (`apps/mobile`).
- Do not bypass YouTube advertisements or extract protected streams.
- Keep commits focused and verify `npm run build` and `npm test` pass before opening a Pull Request.
