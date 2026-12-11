import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import { ZodError } from 'zod';
import authRoutes from './routes/auth.js';
import deviceRoutes from './routes/device.js';
import apiRoutes from './routes/api.js';
import { requireUser } from './middleware.js';
import { startSimulator } from './services/simulator.js';
import { startMqtt } from './services/mqtt.js';

const app = express();
app.use(cors({ origin: (process.env.CLIENT_ORIGIN || 'http://localhost:5173').split(',') }));
app.use(express.json());

app.get('/api/health', (_req, res) => res.json({ ok: true, time: new Date().toISOString() }));
app.use('/api/auth', authRoutes);          // register / login / demo / me
app.use('/api/device', deviceRoutes);      // ESP32 (x-api-key)
app.use('/api', requireUser, apiRoutes);   // website (Bearer token)

app.use((req, res) => res.status(404).json({ error: `Not found: ${req.method} ${req.path}` }));
app.use((err, _req, res, _next) => {
  if (err instanceof ZodError) return res.status(400).json({ error: err.issues[0].message });
  if (err.status) return res.status(err.status).json({ error: err.message });
  console.error(err);
  res.status(500).json({ error: 'Something went wrong' });
});

const port = process.env.PORT || 4000;
app.listen(port, () => console.log(`HatchSense API listening on http://localhost:${port}`));
if (process.env.ENABLE_SIMULATOR !== 'false') startSimulator();
startMqtt();
