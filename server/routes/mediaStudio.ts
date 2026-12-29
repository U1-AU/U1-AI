import express, { type Router } from 'express';
import { z } from 'zod';
import {
  applyCubeLutTrilinear,
  buildChordProgression,
  generateCubeLut,
  generateMidiBase64,
  generateProceduralWorld,
  gradeRgbPixel,
  parseCubeLut,
  synthesizeWavBase64,
  type ColorGradeParams,
  type RgbTriplet,
} from '../mediaStudio.js';

const rgbTripletSchema = z.tuple([
  z.number().finite().min(0).max(1),
  z.number().finite().min(0).max(1),
  z.number().finite().min(0).max(1),
]);

const scalarOrRgbSchema = z.union([z.number().finite(), rgbTripletSchema]);

const colorGradeParamsSchema = z.object({
  exposure: z.number().finite().min(-10).max(10).optional(),
  temperature: z.number().finite().min(-2).max(2).optional(),
  tint: z.number().finite().min(-2).max(2).optional(),
  contrast: z.number().finite().min(0).max(5).optional(),
  saturation: z.number().finite().min(0).max(5).optional(),
  lift: scalarOrRgbSchema.optional(),
  gamma: scalarOrRgbSchema.optional(),
  gain: scalarOrRgbSchema.optional(),
});

const colorGradeRequestSchema = colorGradeParamsSchema.extend({
  params: colorGradeParamsSchema.optional(),
  samples: z.array(rgbTripletSchema).min(1).max(256).optional(),
  generateLut: z.boolean().optional(),
  lutTitle: z.string().trim().min(1).max(120).optional(),
  lutSize: z.number().int().min(2).max(33).optional(),
});

const lutParseRequestSchema = z.object({
  cubeText: z.string().min(1).max(2_000_000),
  sample: rgbTripletSchema.optional(),
  samples: z.array(rgbTripletSchema).min(1).max(256).optional(),
});

const noteEventSchema = z.object({
  midi: z.number().finite().min(0).max(127),
  startBeat: z.number().finite().min(0).max(256),
  durationBeats: z.number().finite().positive().max(64),
  velocity: z.number().finite().min(0).max(127).optional(),
});

const audioSynthesizeRequestSchema = z.object({
  rootMidi: z.number().int().min(24).max(96).optional(),
  scale: z.enum(['major', 'minor', 'dorian', 'pentatonic']).optional(),
  bars: z.number().int().min(1).max(16).optional(),
  bpm: z.number().finite().min(40).max(240).optional(),
  waveform: z.enum(['sine', 'triangle', 'sawtooth', 'square']).optional(),
  sampleRate: z.number().int().min(8000).max(44100).optional(),
  ticksPerBeat: z.number().int().min(48).max(960).optional(),
  notes: z.array(noteEventSchema).min(1).max(512).optional(),
});

const worldGenerateRequestSchema = z.object({
  seed: z.number().finite().optional(),
  width: z.number().int().min(1).max(64).optional(),
  height: z.number().int().min(1).max(64).optional(),
  scale: z.number().finite().min(1).max(64).optional(),
  seaLevel: z.number().finite().min(0.05).max(0.9).optional(),
});

const DEFAULT_COLOR_SAMPLES: RgbTriplet[] = [
  [0, 0, 0],
  [0.25, 0.25, 0.25],
  [0.5, 0.5, 0.5],
  [0.8, 0.4, 0.2],
  [1, 1, 1],
];

export function mediaStudioRoutes(): Router {
  const router = express.Router();

  router.post('/api/media-studio/color/grade', (req, res) => {
    const parsed = colorGradeRequestSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid colour grade payload.' });
      return;
    }

    const { params, samples, generateLut, lutTitle, lutSize, ...flatGrade } = parsed.data;
    const mergedParams: ColorGradeParams = {
      ...flatGrade,
      ...(params ?? {}),
    };
    const inputSamples = samples ?? DEFAULT_COLOR_SAMPLES;
    const gradedSamples = inputSamples.map((input) => ({
      input,
      output: gradeRgbPixel(input, mergedParams),
    }));

    try {
      const shouldGenerateLut = generateLut ?? (lutTitle !== undefined || lutSize !== undefined);
      const lut = shouldGenerateLut
        ? generateCubeLut(mergedParams, { title: lutTitle, size: lutSize })
        : undefined;

      res.json({
        params: mergedParams,
        gradedSamples,
        ...(lut ? { lut } : {}),
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post('/api/media-studio/color/lut-parse', (req, res) => {
    const parsed = lutParseRequestSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid .cube LUT payload.' });
      return;
    }

    try {
      const lut = parseCubeLut(parsed.data.cubeText);
      const sample: RgbTriplet = parsed.data.sample ?? [0.5, 0.5, 0.5];
      const lookup = {
        input: sample,
        output: applyCubeLutTrilinear(lut, sample),
      };
      const lookups = parsed.data.samples?.map((input) => ({
        input,
        output: applyCubeLutTrilinear(lut, input),
      }));

      res.json({
        title: lut.title,
        size: lut.size,
        entryCount: lut.entryCount,
        domainMin: lut.domainMin,
        domainMax: lut.domainMax,
        lookup,
        ...(lookups ? { lookups } : {}),
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post('/api/media-studio/audio/synthesize', (req, res) => {
    const parsed = audioSynthesizeRequestSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid audio synthesis payload.' });
      return;
    }

    const { rootMidi, scale, bars, bpm, waveform, sampleRate, ticksPerBeat, notes } = parsed.data;
    const progression = buildChordProgression({ rootMidi, scale, bars, bpm });
    const activeNotes = notes ?? progression.notes;
    const activeBpm = bpm ?? progression.bpm;

    const wav = synthesizeWavBase64({
      notes: activeNotes,
      bpm: activeBpm,
      waveform,
      sampleRate,
    });

    const midi = generateMidiBase64({
      notes: activeNotes,
      bpm: activeBpm,
      ticksPerBeat,
    });

    res.json({
      progression,
      wav,
      midi,
    });
  });

  router.post('/api/media-studio/world/generate', (req, res) => {
    const parsed = worldGenerateRequestSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid world generation payload.' });
      return;
    }

    const world = generateProceduralWorld({
      seed: parsed.data.seed ?? 42,
      width: parsed.data.width,
      height: parsed.data.height,
      scale: parsed.data.scale,
      seaLevel: parsed.data.seaLevel,
    });

    res.json(world);
  });

  return router;
}
