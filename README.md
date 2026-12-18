# TwinCare

### A living digital twin for a real tomato plant.

TwinCare turns sensor readings into a real-time view of plant health. A 3D tomato plant, live measurements, growth-stage context, trends, and care recommendations come together in a responsive dashboard built for desktop and phone.

> **See the plant. Read the signals. Know what to do next.**

<p align="center">
  <img alt="TwinCare logo" src="dashboard-nextjs-v2/public/logo-4k.png" width="180" />
</p>

## What it does

| Live dashboard                                                                    | Plant digital twin                                             | Decisions, not just data                                                                 |
| --------------------------------------------------------------------------------- | -------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| Tracks soil moisture, temperature, humidity, and light from the connected device. | Animates a 3D plant using its growth stage and health signals. | Surfaces health status, trends, stress alerts, history, and stage-aware recommendations. |

- **Live and demo views:** the live dashboard uses sensor data; the separately labelled Demo view uses its own reference timeline.
- **Growth-aware analysis:** planting date and observed growth stage help put readings in context.
- **Plant-care assistant:** ask a question about the plant and get an answer informed by current readings. Requires an Anthropic API key.
- **Phone pairing:** pair a phone or tablet with a one-time QR code instead of sharing an open dashboard URL.
- **Responsive interface:** desktop and phone layouts keep the plant and its readings close at hand.

## How the system fits together

```mermaid
flowchart LR
    S[ESP32 + plant sensors] --> I[AWS IoT Core]
    I --> D[(DynamoDB)]
    D --> A[Analysis Lambdas]
    A --> D
    D --> G[API Gateway + read-only API Lambda]
    G --> R[Next.js server relay]
    R --> U[TwinCare dashboard]
    U --> P[3D twin, trends, alerts, recommendations]
    U -. optional plant-care question .-> C[Anthropic API]
    U -. optional plant settings .-> M[AWS Systems Manager]
```

The dashboard reads through the API layer; it does not connect to DynamoDB directly. The analysis and trend functions are in [`lambda/`](lambda/). The web application is in [`dashboard-nextjs-v2/`](dashboard-nextjs-v2/).

## Run locally

**Requirements:** Node.js 20 or newer and npm. Live readings also require a reachable TwinCare API.

```bash
cd dashboard-nextjs-v2
npm ci
cp .env.example .env.local
```

Set `API_BASE_URL` in `.env.local` to the deployed TwinCare API base URL. Set `NEXT_PUBLIC_DEVICE_ID` if your device uses a different ID; it defaults to `TwinCare-ESP32`. The optional API key belongs in `TWINCARE_API_KEY` and is sent by the server relay, not exposed to the browser.

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). Without a configured live API, live readings will be unavailable; the Demo tab remains available for exploring the reference experience.

## Optional integrations

All settings below are server-side unless explicitly named `NEXT_PUBLIC_*`. Keep `.env.local` private and never commit credentials.

| Capability                                   | Configuration                                                                                                                                                                   |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Live sensor data                             | `API_BASE_URL` (required for live data), optional `TWINCARE_API_KEY` and `NEXT_PUBLIC_DEVICE_ID`                                                                                |
| Save planting date and observed stage to AWS | `AWS_REGION`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`; use an IAM identity restricted to the TwinCare SSM parameters. Without these, settings stay local to the dashboard. |
| Ask about the plant                          | `ANTHROPIC_API_KEY`; optional `ANTHROPIC_MODEL`                                                                                                                                 |
| Owner sign-in                                | Run `npm run auth:setup` to create a Google Authenticator TOTP secret in `.env.local`. No secret means login is disabled.                                                       |
| CAPTCHA on sign-in                           | Configure both `NEXT_PUBLIC_RECAPTCHA_SITE_KEY` and `RECAPTCHA_SECRET_KEY`                                                                                                      |
| Pairing limits                               | `TWINCARE_MAX_DEVICES` (default 3) and `TWINCARE_MAX_SESSIONS` (default 3)                                                                                                      |

See [`dashboard-nextjs-v2/.env.example`](dashboard-nextjs-v2/.env.example) for the complete variable list.

## Pair a phone or tablet

The computer running the dashboard is the owner device. For pairing outside your local Wi-Fi network:

1. Install [Cloudflare Tunnel (`cloudflared`)](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/) on the owner computer. A Cloudflare account is not required for the quick tunnel.
2. Start the dashboard, ideally with `npm run build && npm start`.
3. In another terminal, run `npm run share`. Open the printed `trycloudflare.com` address on the owner computer.
4. Open the device-pairing control, show its QR code, scan it with the phone, then confirm pairing.

Pairing codes are single-use and expire after two minutes. Each paired browser receives its own protected cookie, and the owner can revoke paired devices. Without the tunnel, pairing works only on the same local network. The quick-tunnel address changes each time it is started; only use the supported `cloudflared` flow for remote pairing.

## Checks

Run these from `dashboard-nextjs-v2/`:

```bash
npm test
npm run lint
npm run build
```

`npm test` runs the unit suites for the sync engine, analysis rules, demo timeline, outlook, history, trends, authentication, pairing, live state, and forecasting.

## Project map

```text
dashboard-nextjs-v2/   Next.js dashboard, API routes, and unit tests
lambda/                Python analysis and trend Lambda handlers
poster/                Project poster and presentation material
```

## Built with

Next.js · React · TypeScript · Three.js · Chart.js · AWS IoT · DynamoDB · AWS Lambda

---

**TwinCare** — a clearer picture of what your plant needs.
