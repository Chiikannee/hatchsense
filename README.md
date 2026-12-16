# HatchSense.io: An IoT-Based Smart Egg Incubator with Real-Time Monitoring and Automated Control

HatchSense is a smart egg incubator system. An ESP32 with a DHT11 sensor measures temperature and humidity, while a float switch reports water availability. A web application shows the readings live, controls the bulb, fan and humidifier automatically (or manually), warns the user when something goes wrong, and keeps a history of everything.

- **Live website:** https://hatchsense.netlify.app (click **Instant Demo Login**)
- **Live API health check:** https://hatchsense.onrender.com/api/health

> The API runs on a free Render instance that sleeps after about 15 minutes without visits. The first request after a long idle can take up to 50 seconds, and the built-in simulator pauses while it sleeps. Open the site a minute before a demo.

## Contents
1. [What HatchSense does](#1-what-hatchsense-does)
2. [How it works](#2-how-hatchsense-works)
3. [Try it yourself](#3-try-it-yourself-for-teammates)
4. [Run your own copy](#4-run-your-own-copy)
5. [Deploy it online](#5-deploy-it-online)
6. [Forgot password setup](#6-forgot-password-setup)
7. [REST API](#7-rest-api)
8. [Connecting a real ESP32](#8-connecting-a-real-esp32)
9. [Project structure](#9-project-structure)
10. [Recent changes](#10-recent-changes)
11. [Security notes](#11-security-notes)
12. [Troubleshooting](#12-troubleshooting)

---

## 1. What HatchSense does

| Feature | Description |
|---|---|
| Login and registration | Create an account or sign in. Empty fields show a warning. **Instant Demo Login** signs in as the Operator demo account. |
| Forgot password | A reset link is emailed to the user, who then sets a new password. |
| Live dashboard | Live temperature and humidity chart, water level, incubation day, estimated hatch date, actuator states, recent alerts, 21-day stage guide. |
| Alerts and warnings | High or low temperature, humidity drift, low water, sensor fault. Alerts resolve on their own when readings return to normal, or manually. |
| Historical records | Charts for 1 hour, 24 hours and 7 days, a readings table, a device event log, and CSV export. |
| Manual control | Bulb, fan and humidifier, available only in Manual mode. |
| Auto temperature control | Bulb and fan respond to the configured minimum and maximum temperature. |
| Auto humidity control | The humidifier turns on when humidity is too low. |
| Mobile friendly | Sidebar on desktop, tab bar at the top on phones, scrolling page titles on narrow screens. |
| Simulator | A built-in fake ESP32 so the website works before any hardware is connected. |

---

## 2. How HatchSense works

### 2.1 The big picture

```
 ESP32 + DHT11 sensor + float switch + relays    React website (Netlify)
        |  (Wi-Fi, HTTPS)                      |  (HTTPS, token)
        v                                      v
     Express REST API (Render)  <-------------+
        |
        v
  Supabase (PostgreSQL database + user accounts)
```

| Part | What it does | Where it runs |
|---|---|---|
| **ESP32 incubator** | Reads temperature, humidity and water availability, sends them to the API, and switches the bulb, fan and humidifier as told. | The incubator |
| **Express API** | Checks who is calling, stores readings, decides what the bulb, fan and humidifier should do, raises alerts, and serves data to the website. | Render |
| **Supabase** | Stores accounts and all data (readings, settings, alerts, events). | Supabase cloud |
| **React website** | The dashboard people use. It asks the API for data every few seconds. | Netlify |

The browser never talks to the database directly. Everything goes through the API, and the secret database key exists only on the API server.

### 2.2 The life of one reading

This is the main loop. It runs every few seconds (every 3 seconds for the simulator).

1. The device (or the simulator) produces a reading: temperature, humidity, water level.
2. The API receives it (`POST /api/device/telemetry` for a real ESP32).
3. The API loads the incubator's settings, its current relay states, and the current batch.
4. **Sanity check:** if temperature or humidity is missing or impossible (for example below -10 °C or above 60 °C), it is treated as a **sensor fault**. Nothing is saved, all relays are switched off for safety, and a Sensor Fault alert is raised.
5. Otherwise the reading is saved to the `readings` table, and the incubator's "last seen" time is updated.
6. **Auto control** runs (only if the mode is AUTO, see 2.3).
7. Any change to a relay is saved and logged as a device event ("Heating bulb turned ON").
8. **Alert check** runs (see 2.4). New problems create alerts. Problems that have disappeared are marked resolved.
9. The API replies with the mode, the relay commands, the settings, and whether the batch is in lockdown, so the ESP32 can apply them.
10. The website asks the API for fresh data every 3 to 4 seconds and redraws the charts and cards.

### 2.3 Automatic control rules

The server uses hysteresis and a 30-second relay hold time to avoid rapid
switching. The fan also runs for 20 seconds every minute when the chamber is
warm enough to circulate air, but it stays off while the heater is required.

Settings default to 37.2 to 37.8 °C and 50 to 60 % humidity. Users can change them on the **Controls** page.

| Situation | What happens |
|---|---|
| Temperature below the minimum | Bulb ON, fan OFF |
| Temperature above the maximum | Bulb OFF, fan ON |
| Temperature back at the midpoint of the range | Bulb or fan switches OFF (this stops them flickering on and off) |
| Normal temperature with no cooling demand | Fan runs briefly every minute to circulate air |
| Humidity below the minimum and water is available (above 10 %) | Humidifier ON |
| Humidity reaches the midpoint of its range, or water runs out | Humidifier OFF |
| **Lockdown (day 18 onward)** | The humidity target rises to 65 to 70 % |
| **Sensor fault** | Bulb, fan and humidifier all switch OFF |
| **Manual mode** | Auto control pauses. The user switches devices by hand. A sensor fault still forces a safe shutdown. |

### 2.4 Alerts

| Alert | Severity | Raised when |
|---|---|---|
| High Temperature | Critical | more than 0.5 °C above the maximum limit |
| Low Temperature | Critical | more than 0.5 °C below the minimum limit |
| Humidity Drift | Warning | more than 5 % outside the humidity range |
| Low Water Level | Critical | reservoir below 20 % |
| Sensor Fault | Critical | the sensor reading is missing or impossible |

Only one active alert per type exists at a time (the database enforces this), so the list never fills with repeats. When readings return to normal, the alert resolves itself. Users can also resolve alerts by hand.

### 2.5 Incubation tracking

Each incubator has a **batch** (species, egg count, start date, total days). The dashboard computes the current day from the start date, the estimated hatch date (start date plus total days), and the stage:

- Days 1 to 17: active incubation
- Day 18: lockdown begins and the humidity target rises
- Days 19 to 21: hatching window

The batch can be edited on the Controls page (species, eggs, current day, total days).

### 2.6 Accounts and security

- **Register:** the API creates the user in Supabase Auth and automatically sets up a new incubator for them with default settings. A Device ID can be entered, or one is generated.
- **Login:** the API checks the password with Supabase and returns a token. The website stores it and sends it with every request. The API verifies it on every call.
- **Each user only sees their own incubator.**
- **Instant Demo Login:** signs in to a shared Operator account. The first time, it creates the account together with 24 hours of sample history and an incubator already at day 14.
- **Forgot password:** see section 6.
- **ESP32 devices** do not use user logins. Each incubator has its own secret **API key**, sent in the `x-api-key` header.

### 2.7 The simulator

When no real ESP32 is connected, the API creates fake readings every 3 seconds using a simple physics model: the bulb warms the chamber, the fan cools it and removes humidity, the humidifier raises humidity and uses water, and a little random noise is added. Because the control rules run on these readings, switching limits or modes behaves like the real thing.

On the Controls page, **Simulator Test Tools** let you trigger a low water level, refill the tank, or simulate a sensor fault to see the alerts. The first time a real ESP32 sends data, the simulator switches itself off for that incubator and the test tools disappear.

### 2.8 What each page shows

| Page | What you can do |
|---|---|
| **Live Dashboard** | See current temperature, humidity, water level, incubation day and hatch date, a live chart, relay states, recent alerts, and the stage guide. |
| **Controls and Automation** | Switch between Auto and Manual, toggle the bulb, fan and humidifier, change temperature and humidity limits, edit the batch, and use the simulator tools. |
| **Alerts and Warnings** | Filter Active, Resolved or All, resolve alerts one by one or all at once. |
| **Historical Records** | Choose 1 hour, 24 hours or 7 days, see temperature and humidity charts, a readings table, the device event log, and export CSV. |

---

## 3. Try it yourself (for teammates)

### Fastest way: use the live website (no setup)
1. Open https://hatchsense.netlify.app.
2. Click **Instant Demo Login**. The first login can take up to a minute while the server wakes up.
3. Walk through the checklist below.

### Test checklist
1. **Dashboard:** numbers and the chart change every few seconds.
2. **Controls, Auto mode:** set the **Temp max** below the current temperature and save. The fan should turn on and a new event should appear in History.
3. **Controls, humidity:** raise the **Humidity min** above the current value and save. The humidifier should turn on.
4. **Controls, Manual mode:** switch to Manual and toggle the bulb, fan and humidifier.
5. **Alerts:** press **Simulate low water**, then **Simulate sensor fault** on the Controls page and open **Alerts**. Press **Refill tank** and **Clear sensor fault** and watch the alerts resolve.
6. **History:** switch between 1 hour, 24 hours and 7 days, view the event log, and export the CSV.
7. **Phone:** open the site on a phone. The tabs are at the top and long page titles scroll.
8. **Register:** sign out, create a new account with your own email, and check that you get an empty dashboard of your own.

> Demo account note: the shared Operator account cannot have its password changed, so everyone can keep using Instant Demo Login.

---

## 4. Run your own copy

Use this if you want your own database and your own running copy on your computer.

### Prerequisites
- Node.js 18 or newer (nodejs.org, LTS version)
- Git and VS Code
- A free Supabase account (supabase.com)
- Access to this repository (the owner must invite you as a collaborator if it is private)

### Step 1: Get the code
```bash
git clone https://github.com/<owner>/hatchsense.git
cd hatchsense
```
Open the `hatchsense` folder in VS Code (**File > Open Folder**). Make sure the folder you open contains `client`, `server` and `supabase`.

### Step 2: Create your Supabase project
1. In Supabase click **New project**. Name it, generate and save a database password, and pick the region nearest you (Southeast Asia (Singapore) for the Philippines).
2. In **Data access**, keep **Enable Data API** checked, and also check **Grant API access to new tables automatically** and **Enable RLS on new tables automatically**.
3. When the project is ready, open **SQL Editor > New query**, paste all of `supabase/schema.sql`, and click **Run**. You should see "Success. No rows returned".
4. In **Table Editor**, check for 8 tables: `profiles`, `devices`, `setpoints`, `actuator_states`, `batches`, `readings`, `device_events`, `alerts`.
5. Open **Project Settings > API Keys** and copy: the Project URL, the publishable (or anon) key, and the secret (or service_role) key.

If you left the "Grant API access" box unchecked, also run this in the SQL Editor:
```sql
grant usage on schema public to service_role;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
```

### Step 3: Configure the API
In the `server` folder, copy `.env.example` and rename the copy to `.env`. Fill it in:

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

No spaces around `=`, no quotation marks. Never share or commit this file.

### Step 4: Start the API (Terminal 1)
```bash
cd server
npm install
npm run dev
```
You should see `HatchSense API listening on http://localhost:4000` and `Simulator running (every 3s)`.

### Step 5: Start the website (Terminal 2)
Open a second terminal with the **+** icon:
```bash
cd client
npm install
npm run dev
```
Open **http://localhost:5173** and click **Instant Demo Login**. Keep both terminals open while you use the site.

### Testing on your phone (same Wi-Fi)
Run the website with `npm run dev -- --host`, find your computer's IPv4 address with `ipconfig`, and open `http://<that-address>:5173` on the phone. Allow the firewall prompt if Windows shows one.

---

## 5. Deploy it online

Deploy in this order. The website needs the API's address.

### Step 1: Put the code on GitHub
1. The project root needs a `.gitignore` containing:
   ```
   node_modules
   .env
   dist
   ```
2. In VS Code open **Source Control**, click **Initialize Repository**, commit, and **Publish to GitHub**.
3. Check the repository: there must be **no `.env` file** and no `node_modules` folder.

### Step 2: API on Render
1. Create a **Web Service** from the GitHub repo.
2. Settings: **Root Directory** `server`, **Build Command** `npm install`, **Start Command** `npm start`, **Instance type** Free.
3. Add these environment variables (do not add `PORT`):

   | Key | Value |
   |---|---|
   | `SUPABASE_URL` | your Supabase project URL |
   | `SUPABASE_ANON_KEY` | publishable (anon) key |
   | `SUPABASE_SERVICE_ROLE_KEY` | secret (service_role) key |
   | `DEMO_EMAIL` | `operator@hatchsense.io` |
   | `DEMO_PASSWORD` | the same password as your local `.env` |
   | `ENABLE_SIMULATOR` | `true` |
   | `CLIENT_ORIGIN` | your Netlify URL (set after step 3) |

4. Deploy, then open `https://<your-service>.onrender.com/api/health`. It should show `{"ok":true,...}`.

### Step 3: Website on Netlify
1. Choose **Import from Git** and pick the repo.
2. **Base directory** `client`, **Build command** `npm run build`, **Publish directory** `client/dist`.
3. Add the environment variable `VITE_API_URL` = `https://<your-service>.onrender.com/api` (ends in `/api`, no trailing slash). Set it **before** the first build.
4. Deploy. In **Share**, set the site to **Public** so others can open it.
5. The file `client/public/_redirects` (`/*  /index.html  200`) prevents a 404 when a page such as `/alerts` is refreshed.

### Step 4: Connect them
In Render, set `CLIENT_ORIGIN` to the exact Netlify URL (no trailing slash, no `/login`). Save and let it redeploy.

### Updating the live site
Edit the code, then in VS Code **Source Control** commit and **Sync Changes**. Render and Netlify redeploy automatically.

---

## 6. Forgot password setup

### How it works
1. On the Sign In screen the user clicks **Forgot password?** and enters their email.
2. The API asks Supabase to send a reset email. The reply is always the same, whether or not the email has an account, so nobody can discover which emails are registered.
3. The user opens the link in the email. It leads to `/reset-password` on the website.
4. The page asks for a new password twice (at least 6 characters). The API checks that the reset link is still valid, then updates the password.
5. The user goes back to Sign In. Reset links work once and expire after a short time.

The shared demo account is excluded, so Instant Demo Login always keeps working.

### Required Supabase settings
1. In Supabase go to **Authentication > URL Configuration**.
2. Set **Site URL** to your website, for example `https://hatchsense.netlify.app`.
3. Under **Redirect URLs**, add `https://hatchsense.netlify.app/reset-password` and `http://localhost:5173/reset-password`.
4. Save.

### Sending emails to everyone
Supabase's built-in email service is only for testing. It sends to a limited number of addresses (members of your Supabase organization) and allows only a few emails per hour. To email any user, add your own email provider under **Authentication > Emails > SMTP Settings** (for example Resend or Brevo). For testing, register with your own email address.

---

## 7. REST API

### Website endpoints
Send `Authorization: Bearer <access token>` on every request except the auth routes.

| Method | Path | Purpose |
|---|---|---|
| POST | `/api/auth/register` | Create account and incubator |
| POST | `/api/auth/login` | Sign in |
| POST | `/api/auth/demo` | Instant demo login (Operator) |
| POST | `/api/auth/forgot-password` | Email a reset link |
| POST | `/api/auth/reset-password` | Set a new password using the emailed token |
| GET | `/api/auth/me` | Profile and linked device |
| GET | `/api/dashboard` | Latest reading, settings, actuators, batch, alerts |
| GET | `/api/readings?range=live\|1h\|24h\|7d` | Chart data |
| GET | `/api/readings/recent?limit=50` | Readings table |
| GET | `/api/readings/export.csv?range=24h` | CSV export |
| GET | `/api/controls` | Mode, settings, actuator states |
| PUT | `/api/controls/mode` | `{ "mode": "AUTO" or "MANUAL" }` |
| PUT | `/api/controls/actuators` | Manual relay commands (Manual mode only) |
| PUT | `/api/controls/setpoints` | Temperature and humidity limits, turn interval |
| PUT | `/api/batch` | Species, eggs, current day, total days |
| GET | `/api/alerts?status=ACTIVE\|RESOLVED\|ALL` | Alert list |
| PATCH | `/api/alerts/:id/resolve` | Resolve one alert |
| POST | `/api/alerts/resolve-all` | Resolve all active alerts |
| GET | `/api/events` | Device event log |
| POST | `/api/simulate` | Test actions (only while the simulator is active) |

### Device endpoints
Send `x-api-key: <device api_key>`. The key is returned by `GET /api/auth/me`.

| Method | Path | Purpose |
|---|---|---|
| POST | `/api/device/telemetry` | Send a reading. The reply contains the mode, relay commands, settings and lockdown flag. |
| GET | `/api/device/commands` | Poll the latest mode and relay commands |
| PUT | `/api/device/mode` | Change AUTO/MANUAL mode from the device buttons |
| PUT | `/api/device/actuators` | Change actuator states from the device buttons in MANUAL mode |

---

## 8. Connecting a real ESP32

1. Sign in on the website, then call `GET /api/auth/me` to read your incubator's `api_key`.
2. In the ESP32 firmware, read the DHT11 and water sensor every few seconds and send:
   ```json
   POST /api/device/telemetry
   Header: x-api-key: <your key>
   { "temperature": 37.5, "humidity": 55.2, "water_level": 78 }
   ```
3. Read the reply and apply it to the pins:
   ```json
   { "mode": "AUTO",
     "actuators": { "heater": true, "fan": false, "humidifier": false },
     "lockdown": false,
     "setpoints": { "temp_min": 37.2, "temp_max": 37.8, "humid_min": 50, "humid_max": 60 } }
   ```
4. If the DHT11 fails, send `null` for temperature or humidity. The server raises a Sensor Fault alert and all relays switch off.
5. After the first real reading arrives, the simulator turns off for that incubator.

---

## 9. Project structure

```
hatchsense/
├── client/                      React website (Vite, Tailwind, Recharts)
│   ├── public/_redirects        Keeps page refreshes working on Netlify
│   └── src/
│       ├── pages/               Auth, ResetPassword, Dashboard, Controls, Alerts, History
│       ├── components/          Layout (sidebar, top tabs, scrolling title), ui
│       ├── api.js               API helper and polling hook
│       └── auth.jsx             Login state
├── server/                      Express REST API
│   └── src/
│       ├── routes/              auth.js, api.js, device.js
│       ├── services/            control.js (auto control and alerts), simulator.js, provision.js
│       ├── middleware.js        Token and device key checks
│       └── index.js
├── supabase/schema.sql          Database tables and security rules
├── .gitignore
└── README.md
```

### Database tables

| Table | Purpose |
|---|---|
| `profiles` | User names, linked to Supabase Auth |
| `devices` | Incubators, API keys, mode, last seen, simulated flag |
| `setpoints` | Temperature and humidity limits, turn interval |
| `actuator_states` | Bulb, fan and humidifier state |
| `batches` | Species, egg count, start date, total days |
| `readings` | Temperature, humidity and water-level history |
| `device_events` | Relay and system event log |
| `alerts` | Active and resolved alerts |

---

## 10. Recent changes

- **Palette:** green, sky blue, red, cream, off-white and navy.
- **Sign-in:** fields start blank. Signing in with empty fields shows a warning and red field outlines. **Instant Demo Login** is the only way to skip the form.
- **Forgot password:** new link on Sign In, new `/reset-password` page, and two new API routes.
- **Mobile layout:** the tab bar moved to the top of the screen so it is never covered by Netlify's floating badge.
- **Scrolling page titles:** long titles scroll sideways on narrow screens instead of being cut off. The Auto Mode badge no longer wraps.
- **Batch label:** shows "Batch #1" since this is the first batch.
- **Hosting:** Supabase for data, Render for the API, Netlify for the website, deployed from GitHub.

---

## 11. Security notes

- **Never commit `.env`.** The `.gitignore` excludes it.
- The **secret (service_role) key** gives full access to the database. Keep it only in `server/.env` and in Render's environment variables. Never put it in the React code, screenshots or chats.
- If a secret key is ever exposed, create a new one in Supabase (**Project Settings > API Keys**), delete the old one, and update `.env` and Render.
- Every user is limited to their own incubator, and every table has Row Level Security enabled.
- Browsers may only call the API from the origins listed in `CLIENT_ORIGIN`.
- Use your own `DEMO_PASSWORD`, and keep it identical locally and on Render if both use the same Supabase project.

---

## 12. Troubleshooting

| Problem | Cause and fix |
|---|---|
| `cd server` fails, or `npm install` can't find `package.json` | The terminal is in the wrong folder. Open the folder that contains `client` and `server`. |
| `npm` is not recognized | Install Node.js (LTS), then restart VS Code. |
| `Cannot read properties of null (reading 'heater')` right after the first login | Harmless. The simulator ran a moment before the new incubator's rows existed. |
| "Incorrect email or password" on Instant Demo Login | The demo account already exists with a different password. Delete `operator@hatchsense.io` under Supabase **Authentication > Users**, or make `DEMO_PASSWORD` the same everywhere. |
| "Failed to fetch" or a CORS error | `CLIENT_ORIGIN` on Render does not exactly match the website URL, or Render is still redeploying. |
| Login or pages load very slowly | The free Render instance is waking up. Wait up to 50 seconds. |
| 404 when refreshing a page | `client/public/_redirects` is missing. |
| Changed `VITE_API_URL` but nothing changed | It is fixed at build time. Trigger a new Netlify deploy. |
| Permission denied errors from Supabase | Run the three `grant` lines from section 4, step 2. |
| Reset email never arrives | Check spam. Make sure the redirect URLs are set (section 6). Supabase's built-in email only reaches your organization members, so set up SMTP for other users. |
| Reset link says "invalid or expired" | Links work once and expire quickly. Request a new one. |
| Tabs hidden or title cut off on a phone | Update to the latest `Layout.jsx` and `index.css`, then hard-refresh. |
