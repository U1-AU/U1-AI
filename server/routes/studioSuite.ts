import express from 'express';
import { z } from 'zod';
import {
  checkSafeHtmlPreview,
  defaultArtifactStore,
  UnsafeArtifactPreviewError,
  type VersionedArtifactStore,
} from '../artifactStore.js';
import { CodeIndexer } from '../codeIndex.js';
import {
  buildClaimSourceMatrix,
  exportResearchReportMarkdown,
  formatApaCitation,
  formatBibtexCitation,
  generateMermaidRepoDiagram,
  IncompleteCitationError,
} from '../researchProvenance.js';
import { store } from '../store.js';

const createArtifactSchema = z.object({
  title: z.string().trim().min(1).max(200),
  kind: z.enum(['html', 'svg', 'markdown', 'code']),
  language: z.string().trim().max(40).optional(),
  content: z.string().max(1_000_000),
  note: z.string().trim().max(400).optional(),
  enforceSafePreview: z.boolean().optional(),
});

const reviseArtifactSchema = z.object({
  content: z.string().max(1_000_000),
  note: z.string().trim().max(400).optional(),
  enforceSafePreview: z.boolean().optional(),
});

const restoreArtifactSchema = z.object({
  targetVersion: z.number().int().min(1),
});

const previewCheckSchema = z.object({
  kind: z.enum(['html', 'svg', 'markdown', 'code']),
  content: z.string().max(1_000_000),
  strictNoInlineHandlers: z.boolean().optional(),
});

const citationSchema = z.object({
  id: z.string().max(80).optional(),
  authors: z.array(z.string()).optional(),
  year: z.number().optional(),
  title: z.string().optional(),
  venue: z.string().optional(),
  url: z.string().optional(),
  doi: z.string().optional(),
});

const reportSchema = z.object({
  title: z.string().min(1).max(300),
  summary: z.string().max(20_000),
  claims: z
    .array(
      z.object({
        id: z.string().min(1).max(80),
        statement: z.string().min(1).max(2000),
        supportingSourceIds: z.array(z.string()),
        contradictingSourceIds: z.array(z.string()).optional(),
      }),
    )
    .max(200),
  sources: z
    .array(
      z.object({
        id: z.string().min(1).max(80),
        authors: z.array(z.string().min(1)).min(1),
        year: z.number().int(),
        title: z.string().min(1),
        venue: z.string().optional(),
        url: z.string().optional(),
        doi: z.string().optional(),
      }),
    )
    .max(200),
});

const diagramSchema = z.object({
  workspaceRoot: z.string().min(1).max(500).optional(),
  maxNodes: z.number().int().min(2).max(200).optional(),
  direction: z.enum(['LR', 'TD']).optional(),
  prefixFilter: z.string().max(200).optional(),
});

export function createStudioSuiteRoutes(options: {
  artifacts?: VersionedArtifactStore;
  defaultRoot?: () => string;
} = {}): express.Router {
  const router = express.Router();
  const artifacts = options.artifacts ?? defaultArtifactStore;
  const getRoot = options.defaultRoot ?? (() => store.getProjectRoot());

  router.get('/api/studio-suite/artifacts', (_req, res) => {
    res.json({ artifacts: artifacts.list() });
  });

  router.post('/api/studio-suite/artifacts', (req, res) => {
    const parsed = createArtifactSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid artifact payload.' });
      return;
    }
    try {
      const artifact = artifacts.create(parsed.data);
      res.status(201).json({ artifact });
    } catch (err) {
      if (err instanceof UnsafeArtifactPreviewError) {
        res.status(422).json({ error: err.message, violations: err.violations });
        return;
      }
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.get('/api/studio-suite/artifacts/:id', (req, res) => {
    const found = artifacts.get(req.params.id);
    if (!found) {
      res.status(404).json({ error: 'Artifact not found.' });
      return;
    }
    res.json({ artifact: found });
  });

  router.post('/api/studio-suite/artifacts/:id/revise', (req, res) => {
    const parsed = reviseArtifactSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid revision payload.' });
      return;
    }
    try {
      const artifact = artifacts.revise(
        req.params.id,
        parsed.data.content,
        parsed.data.note,
        parsed.data.enforceSafePreview ?? true,
      );
      res.json({ artifact });
    } catch (err) {
      if (err instanceof UnsafeArtifactPreviewError) {
        res.status(422).json({ error: err.message, violations: err.violations });
        return;
      }
      const msg = err instanceof Error ? err.message : String(err);
      res.status(msg.includes('not found') ? 404 : 400).json({ error: msg });
    }
  });

  router.post('/api/studio-suite/artifacts/:id/restore', (req, res) => {
    const parsed = restoreArtifactSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'targetVersion is required.' });
      return;
    }
    try {
      const artifact = artifacts.restore(req.params.id, parsed.data.targetVersion);
      res.json({ artifact });
    } catch (err) {
      res.status(404).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.get('/api/studio-suite/artifacts/:id/diff', (req, res) => {
    const fromVersion = Number(req.query.from);
    const toVersion = Number(req.query.to);
    if (!Number.isInteger(fromVersion) || !Number.isInteger(toVersion)) {
      res.status(400).json({ error: 'Integer query params "from" and "to" are required.' });
      return;
    }
    try {
      res.json({ patch: artifacts.diff(req.params.id, fromVersion, toVersion) });
    } catch (err) {
      res.status(404).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post('/api/studio-suite/preview-check', (req, res) => {
    const parsed = previewCheckSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid preview check.' });
      return;
    }
    res.json(
      checkSafeHtmlPreview(
        parsed.data.content,
        parsed.data.kind,
        parsed.data.strictNoInlineHandlers ?? true,
      ),
    );
  });

  router.post('/api/studio-suite/citations/format', (req, res) => {
    const parsed = citationSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid citation payload.' });
      return;
    }
    try {
      res.json({
        apa: formatApaCitation(parsed.data),
        bibtex: formatBibtexCitation(parsed.data),
      });
    } catch (err) {
      if (err instanceof IncompleteCitationError) {
        res.status(422).json({ error: err.message, missingFields: err.missingFields });
        return;
      }
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post('/api/studio-suite/research/report', (req, res) => {
    const parsed = reportSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid research report payload.' });
      return;
    }
    try {
      const matrix = buildClaimSourceMatrix(parsed.data.claims, parsed.data.sources);
      const markdown = exportResearchReportMarkdown(parsed.data);
      res.json({ matrix, markdown });
    } catch (err) {
      if (err instanceof IncompleteCitationError) {
        res.status(422).json({ error: err.message, missingFields: err.missingFields });
        return;
      }
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post('/api/studio-suite/repo-diagram', (req, res) => {
    const parsed = diagramSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid diagram request.' });
      return;
    }
    try {
      const root = parsed.data.workspaceRoot || getRoot();
      const indexer = new CodeIndexer(root);
      indexer.sync();
      res.json(
        generateMermaidRepoDiagram(indexer, {
          maxNodes: parsed.data.maxNodes,
          direction: parsed.data.direction,
          prefixFilter: parsed.data.prefixFilter,
        }),
      );
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  return router;
}

export const studioSuiteRoutes = createStudioSuiteRoutes();
