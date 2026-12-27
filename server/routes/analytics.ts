import express from 'express';
import { analyticsCsv, analyticsReport, clearAnalytics, isRange } from '../analytics.js';

export const analyticsRoutes = express.Router();

analyticsRoutes.get('/api/analytics', (req, res) => {
  res.json(analyticsReport(isRange(req.query.range) ? req.query.range : '30'));
});

analyticsRoutes.get('/api/analytics.csv', (_req, res) => {
  res.attachment('u1-analytics.csv').type('text/csv').send(analyticsCsv());
});

analyticsRoutes.delete('/api/analytics', (_req, res) => {
  clearAnalytics();
  res.json({ ok: true });
});
