# HatchSense.io: Smart Egg Incubator Management System

A full-stack IoT web application for monitoring and controlling a smart egg incubator. An ESP32 with an SHT31 sensor sends temperature, humidity and water-level readings to a REST API. The API stores everything in Supabase, runs the automatic control logic, raises alerts, and serves a responsive React dashboard.

**Live demo:** https://hatchsense.netlify.app (click **Instant Demo Login**)
**Live API:** https://hatchsense.onrender.com/api/health

> The API runs on a free Render instance that sleeps after about 15 minutes of inactivity. The first request after a long idle can take up to 50 seconds.

---

## Features

| Area | What it does |
|---|---|
| **Login and registration** | Supabase Auth through the API. Empty fields show a warning. **Instant Demo Login** signs in as the Operator demo account. |
| **Live dashboard** | Live temperature and humidity chart, water-level tracking, incubation day, estimated hatch date, actuator states, recent alerts, 21-day stage guide. |
| **Alerts and warnings** | Abnormal temperature, humidity drift, low water level and sensor faults. Alerts resolve automatically when readings return to normal, or manually. |
| **Historical records** | Stored readings (1 hour, 24 hours, 7 days), device event log, CSV export. |
| **Manual control** | Heating bulb, ventilation fan, humidifier and servo tray angle. Available only in Manual mode. |
| **Auto temperature control** | Bulb turns on below the minimum limit. Fan turns on above the maximum limit. Both switch off at the midpoint. |
| **Auto humidity control** | Humidifier turns on when humidity is too low and water is available. Day 18+ (lockdown) raises the target to 65-70%. |
| **Responsive design** | Sidebar on desktop, bottom tab bar on phones. |
| **Simulator** | Built-in ESP32 simulator so the site works with no hardware. It stops once real telemetry arrives. |

---

## Architecture

```
ESP32 + SHT31 ──HTTPS──┐
                       ▼
React website ──► Express REST API ──► Supabase (PostgreSQL + Auth)
 (Netlify)          (Render)
```

| Layer | Technology | Hosting |
|---|---|---|
| Database and auth | Supabase (PostgreSQL, Row Level Security) | Supabase |
| REST API | Node.js, Express, Zod | Render |
| Website | React, Vite, Tailwind CSS, Recharts | Netlify |

---

## Project structure

```
hatchsense/
├── client/                  React website
│   ├── public/_redirects    SPA redirect for Netlify
│   └── src/
│       ├── pages/           Auth, Dashboard, Controls, Alerts, History
│       ├── components/      Layout, UI components
│       ├── api.js           API helper and polling hook
│       └── auth.jsx         Auth context
├── server/                  Express REST API
│   └── src/
│       ├── routes/          auth.js, api.js, device.js
│       ├── services/        control.js, provision.js, simulator.js
│       ├── middleware.js    Token and device-key checks
│       └── index.js
├── supabase/schema.sql      Database schema
└── README.md
```

---

## Run it locally

### Prerequisites
- Node.js 18+ (nodejs.org)
- A free Supabase account (supabase.com)
- VS Code and Git (optional but recommended)

### 1. Create the Supabase database
1. Create a project in Supabase. Use a strong database password and keep it safe.
2. Under **Data access**, keep **Enable Data API** checked, and check **Grant API access to new tables automatically** and **Enable RLS on new tables automatically**.
3. Open **SQL Editor > New query**, paste `supabase/schema.sql`, and click **Run**.
4. In **Table Editor**, confirm these 8 tables exist: `profiles`, `devices`, `setpoints`, `actuator_states`, `batches`, `readings`, `device_events`, `alerts`.
5. Open **Project Settings > API Keys** and copy the Project URL, the publishable key (or anon key) and the secret key (or service_role key).

### 2. Start the API
```bash
cd server
cp .env.example .env     # on Windows, copy the file and rename it to .env
npm install
npm run dev              # http://localhost:4000
```

Fill in `server/.env`:

```
PORT=4000
CLIENT_ORIGIN=http://localhost:5173
SUPABASE_URL=https://YOUR-PROJECT.supabase.co
SUPABASE_ANON_KEY=your-publishable-key
SUPABASE_SERVICE_ROLE_KEY=your-secret-key
DEMO_EMAIL=operator@hatchsense.io
DEMO_PASSWORD=choose-your-own-password
ENABLE_SIMULATOR=true
```

### 3. Start the website
```bash
cd client
npm install
npm run dev              # http://localhost:5173 (proxies /api to :4000)
```

Open http://localhost:5173 and click **Instant Demo Login**.

---

## Deploy it online

Deploy in this order: the website needs the API's address.

### Step 1: Push the code to GitHub
1. Make sure a `.gitignore` in the project root contains:
   ```
   node_modules
   .env
   dist
   ```
   This keeps secret keys and large folders out of GitHub.
2. In VS Code, open the project folder, then **Source Control > Initialize Repository**, commit, and **Publish to GitHub** (private repository is fine).
3. Check the repo: there must be no `.env` file and no `node_modules` folder.

### Step 2: Deploy the API on Render
1. Create a **Web Service** from your GitHub repo.
2. Settings:
   - **Root Directory:** `server`
   - **Build Command:** `npm install`
   - **Start Command:** `npm start`
   - **Instance type:** Free
3. Add these environment variables (do not set `PORT`; Render sets it):

   | Key | Value |
   |---|---|
   | `SUPABASE_URL` | Your Supabase project URL |
   | `SUPABASE_ANON_KEY` | Publishable (anon) key |
   | `SUPABASE_SERVICE_ROLE_KEY` | Secret (service_role) key |
   | `DEMO_EMAIL` | `operator@hatchsense.io` |
   | `DEMO_PASSWORD` | Your demo password |
   | `ENABLE_SIMULATOR` | `true` |
   | `CLIENT_ORIGIN` | Your Netlify URL (set it after Step 3) |

4. Deploy, then open `https://<your-service>.onrender.com/api/health`. It should return `{"ok":true,...}`.

### Step 3: Deploy the website on Netlify
1. Choose **Import from Git** and pick the repo.
2. Build settings:
   - **Base directory:** `client`
   - **Build command:** `npm run build`
   - **Publish directory:** `client/dist`
3. Add the environment variable (before the first build):
   - `VITE_API_URL` = `https://<your-service>.onrender.com/api`
4. Deploy. In the **Share** panel, set the site to **Public** so others can open it.
5. The file `client/public/_redirects` contains `/*  /index.html  200`. It prevents 404 errors when refreshing pages such as `/alerts`.

### Step 4: Connect the two
In Render, set `CLIENT_ORIGIN` to your exact Netlify URL (for example `https://hatchsense.netlify.app`, with no trailing slash). Save and let Render redeploy.

### Updating the live site
Edit the code, then in VS Code **Source Control** commit and **Sync Changes**. Netlify and Render redeploy automatically.

---

## REST API

### Website endpoints
Header: `Authorization: Bearer <access token>` (except the auth routes).

| Method | Path | Purpose |
|---|---|---|
| POST | `/api/auth/register` | Create account and incubator |
| POST | `/api/auth/login` | Sign in |
| POST | `/api/auth/demo` | Instant demo login (Operator) |
| GET | `/api/auth/me` | Profile and linked device |
| GET | `/api/dashboard` | Latest reading, setpoints, actuators, batch, alerts |
| GET | `/api/readings?range=live\|1h\|24h\|7d` | Chart data |
| GET | `/api/readings/recent?limit=50` | Readings table |
| GET | `/api/readings/export.csv?range=24h` | CSV export |
| GET | `/api/controls` | Mode, setpoints, actuator states |
| PUT | `/api/controls/mode` | `{ "mode": "AUTO" \| "MANUAL" }` |
| PUT | `/api/controls/actuators` | Manual relay and servo commands |
| PUT | `/api/controls/setpoints` | Temperature and humidity limits |
| PUT | `/api/batch` | Species, egg count, current day |
| GET | `/api/alerts?status=ACTIVE\|RESOLVED\|ALL` | Alert list |
| PATCH | `/api/alerts/:id/resolve` | Resolve one alert |
| POST | `/api/alerts/resolve-all` | Resolve all active alerts |
| GET | `/api/events` | Device event log |
| POST | `/api/simulate` | Test actions while the simulator is active |

### ESP32 endpoints
Header: `x-api-key: <device api_key>` (shown by `GET /api/auth/me`).

| Method | Path | Purpose |
|---|---|---|
| POST | `/api/device/telemetry` | Send a reading. Returns the mode, relay commands and setpoints to apply. |
| GET | `/api/device/commands` | Poll the latest mode and relay commands |

Example telemetry request body:

```json
{ "temperature": 37.5, "humidity": 55.2, "water_level": 78 }
```

Send `null` for `temperature` or `humidity` if the SHT31 fails. The server raises a Sensor Fault alert and switches all relays off.

---

## Auto control logic

Implemented in `server/src/services/control.js`.

- **Temperature:** below the minimum limit, bulb ON and fan OFF. Above the maximum, bulb OFF and fan ON. Between the limits, the bulb or fan switches off at the midpoint.
- **Humidity:** below the minimum (and water above 10%), humidifier ON. It switches off at the midpoint.
- **Lockdown (day 18 onward):** humidity target is 65-70%.
- **Safe state:** a sensor fault switches the bulb, fan and humidifier off.
- **Alerts:** High Temperature and Low Temperature (critical), Humidity Drift (warning), Low Water Level below 20% (critical), Sensor Fault (critical).

---

## Database tables

| Table | Purpose |
|---|---|
| `profiles` | User names, linked to Supabase Auth |
| `devices` | Incubators, API keys, operating mode, last seen |
| `setpoints` | Temperature and humidity limits, turn interval |
| `actuator_states` | Bulb, fan, humidifier and servo state |
| `batches` | Species, egg count, start date, total days |
| `readings` | Temperature, humidity and water-level history |
| `device_events` | Actuator and system event log |
| `alerts` | Active and resolved alerts |

Row Level Security is enabled on every table. The API uses the service-role key, which bypasses it.

---

## Connecting a real ESP32

1. Sign in and copy your incubator's `api_key` from `GET /api/auth/me`.
2. Flash the ESP32 to read the SHT31 and the water sensor, then send `POST /api/device/telemetry` with the `x-api-key` header every few seconds.
3. Apply the relay and servo commands from the response.
4. After the first real reading, the built-in simulator turns off for that incubator.

---

## Security notes

- **Never commit `.env`.** The `.gitignore` excludes it.
- The **secret (service_role) key** gives full database access. Keep it only in `server/.env` and in Render's environment variables. Never put it in the React app, in screenshots or in chat.
- If a secret key is ever exposed, create a new one in Supabase (**Project Settings > API Keys**), delete the old one, and update `.env` and Render.
- Use your own `DEMO_PASSWORD`. Keep it the same locally and on Render, because both use the same Supabase project.

---

## Troubleshooting

| Problem | Cause and fix |
|---|---|
| `cd server` fails or `npm install` can't find `package.json` | The terminal is in the wrong folder. Open the folder that contains `client` and `server`. |
| `Cannot read properties of null (reading 'heater')` right after the first login | Harmless. The simulator ran a moment before the incubator rows existed. The latest code skips it. |
| "Incorrect email or password" on Instant Demo Login | The demo account exists with a different password. Delete `operator@hatchsense.io` in Supabase **Authentication > Users**, or make `DEMO_PASSWORD` identical everywhere. |
| "Failed to fetch" or a CORS error | `CLIENT_ORIGIN` on Render does not exactly match the website URL, or Render is still redeploying. |
| Login hangs for a long time | The free Render instance is waking up. Wait up to 50 seconds. |
| 404 when refreshing a page | `client/public/_redirects` is missing. Add it and push. |
| Changed `VITE_API_URL` but nothing changed | It is baked in at build time. Trigger a new Netlify deploy. |
| Permission denied errors from Supabase | Run `schema.sql` again with **Grant API access to new tables automatically** enabled, or grant `service_role` access to the tables. |

---

## Authors

Built as an embedded systems project. Smart egg incubator with ESP32, SHT31, relay-driven heater, fan and humidifier, and a servo egg-turner.
