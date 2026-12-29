import assert from 'node:assert/strict';
import http from 'node:http';
import { test } from 'node:test';
import express from 'express';
import {
  applyCubeLutTrilinear,
  buildChordProgression,
  generateCubeLut,
  generateMidiBase64,
  generateProceduralWorld,
  gradeRgbPixel,
  parseCubeLut,
  synthesizeWavBase64,
  type RgbTriplet,
} from '../server/mediaStudio.js';
import { mediaStudioRoutes } from '../server/routes/mediaStudio.js';

function assertRgbClose(actual: RgbTriplet, expected: RgbTriplet, epsilon = 1e-4): void {
  for (let i = 0; i < 3; i++) {
    assert.ok(
      Math.abs(actual[i] - expected[i]) <= epsilon,
      `Channel ${i}: expected ${expected[i]} (±${epsilon}), got ${actual[i]}`,
    );
  }
}

test('gradeRgbPixel preserves identity, brightens with exposure, yields Rec.709 grayscale at saturation=0, and clamps [0,1]', () => {
  const sample: RgbTriplet = [0.25, 0.5, 0.75];

  // Identity params preserve RGB exactly
  assert.deepEqual(gradeRgbPixel(sample, {}), sample);
  assert.deepEqual(
    gradeRgbPixel(sample, {
      exposure: 0,
      temperature: 0,
      tint: 0,
      contrast: 1,
      saturation: 1,
      lift: 0,
      gamma: 1,
      gain: 1,
    }),
    sample,
  );

  // Positive exposure brightens (+1 EV = 2x) and clamps to 1.0
  const brightened = gradeRgbPixel([0.2, 0.3, 0.6], { exposure: 1 });
  assertRgbClose(brightened, [0.4, 0.6, 1.0], 1e-6);

  // Negative exposure darkens (-1 EV = 0.5x)
  const darkened = gradeRgbPixel([0.4, 0.6, 0.8], { exposure: -1 });
  assertRgbClose(darkened, [0.2, 0.3, 0.4], 1e-6);

  // Saturation = 0 produces Rec.709 grayscale (R === G === B)
  const gray = gradeRgbPixel([0.8, 0.3, 0.1], { saturation: 0 });
  const expectedLuma = 0.2126 * 0.8 + 0.7152 * 0.3 + 0.0722 * 0.1;
  assertRgbClose(gray, [expectedLuma, expectedLuma, expectedLuma], 1e-6);
  assert.equal(gray[0], gray[1]);
  assert.equal(gray[1], gray[2]);

  // Contrast preserves 0.5 pivot and expands away from it
  assertRgbClose(gradeRgbPixel([0.5, 0.5, 0.5], { contrast: 1.8 }), [0.5, 0.5, 0.5], 1e-6);
  const highContrast = gradeRgbPixel([0.25, 0.5, 0.75], { contrast: 1.5 });
  assert.ok(highContrast[0] < 0.25);
  assert.ok(highContrast[2] > 0.75);

  // Warm temperature boosts red relative to blue
  const warm = gradeRgbPixel([0.5, 0.5, 0.5], { temperature: 0.8 });
  assert.ok(warm[0] > warm[2]);

  // Lift/gamma/gain clamping stays within [0, 1]
  const clamped = gradeRgbPixel([0.9, 0.1, 0.5], { lift: -0.5, gain: 3.0, gamma: 2.0 });
  for (const ch of clamped) {
    assert.ok(ch >= 0 && ch <= 1);
  }
});

test('generateCubeLut, parseCubeLut, and applyCubeLutTrilinear round-trip accurately and validate entry counts', () => {
  const params = {
    exposure: 0.35,
    temperature: 0.2,
    contrast: 1.15,
    saturation: 0.85,
  };
  const generated = generateCubeLut(params, { title: 'Warm Studio Look', size: 9 });

  assert.equal(generated.size, 9);
  assert.equal(generated.entryCount, 9 ** 3);
  assert.ok(generated.cubeText.includes('TITLE "Warm Studio Look"'));
  assert.ok(generated.cubeText.includes('LUT_3D_SIZE 9'));
  assert.ok(generated.cubeText.includes('DOMAIN_MIN 0.0 0.0 0.0'));
  assert.ok(generated.cubeText.includes('DOMAIN_MAX 1.0 1.0 1.0'));

  const parsed = parseCubeLut(generated.cubeText);
  assert.equal(parsed.title, 'Warm Studio Look');
  assert.equal(parsed.size, 9);
  assert.equal(parsed.entryCount, 729);

  // Verify exactness on lattice grid points and accuracy on interior trilinear lookups
  const testColors: RgbTriplet[] = [
    [0, 0, 0],
    [1, 1, 1],
    [0.5, 0.25, 0.75],
    [0.17, 0.63, 0.42],
    [0.83, 0.29, 0.11],
  ];
  for (const rgb of testColors) {
    const direct = gradeRgbPixel(rgb, params);
    const viaLut = applyCubeLutTrilinear(parsed, rgb);
    assertRgbClose(viaLut, direct, 0.015);
  }

  // Identity LUT reproduces arbitrary interior RGB with sub-1e-5 accuracy
  const identityLut = parseCubeLut(generateCubeLut({}, { size: 5 }).cubeText);
  assertRgbClose(applyCubeLutTrilinear(identityLut, [0.37, 0.61, 0.89]), [0.37, 0.61, 0.89], 1e-5);

  // Truncated LUT fails entry count validation
  const truncated = generated.cubeText.split('\n').slice(0, 20).join('\n');
  assert.throws(() => parseCubeLut(truncated), /entry count/i);
});

test('buildChordProgression, synthesizeWavBase64, and generateMidiBase64 produce deterministic valid WAV & MIDI bytes', () => {
  const prog = buildChordProgression({ rootMidi: 60, scale: 'dorian', bars: 2, bpm: 120 });
  assert.equal(prog.chords.length, 2);
  assert.equal(prog.melodyNotes.length, 8);
  assert.ok(prog.notes.length > 8);

  // Determinism check
  const prog2 = buildChordProgression({ rootMidi: 60, scale: 'dorian', bars: 2, bpm: 120 });
  assert.deepEqual(prog, prog2);

  // WAV synthesis verification
  const wav = synthesizeWavBase64({
    notes: prog.notes,
    bpm: 120,
    waveform: 'triangle',
    sampleRate: 22050,
  });
  assert.equal(wav.mimeType, 'audio/wav');
  assert.equal(wav.sampleRate, 22050);
  assert.ok(wav.durationSeconds > 0 && wav.durationSeconds <= 12);

  const wavBuf = Buffer.from(wav.base64, 'base64');
  assert.equal(wavBuf.length, wav.byteLength);
  assert.equal(wavBuf.subarray(0, 4).toString('ascii'), 'RIFF');
  assert.equal(wavBuf.subarray(8, 12).toString('ascii'), 'WAVE');
  assert.equal(wavBuf.subarray(12, 16).toString('ascii'), 'fmt ');
  assert.equal(wavBuf.readUInt16LE(20), 1); // PCM
  assert.equal(wavBuf.readUInt16LE(22), 1); // Mono
  assert.equal(wavBuf.readUInt32LE(24), 22050); // SampleRate
  assert.equal(wavBuf.readUInt16LE(34), 16); // BitsPerSample
  assert.equal(wavBuf.subarray(36, 40).toString('ascii'), 'data');
  const dataSize = wavBuf.readUInt32LE(40);
  assert.equal(44 + dataSize, wavBuf.length);

  // Confirm non-silent PCM energy
  let sumSq = 0;
  const sampleCount = dataSize / 2;
  for (let i = 0; i < sampleCount; i++) {
    const s = wavBuf.readInt16LE(44 + i * 2) / 32768;
    sumSq += s * s;
  }
  const rms = Math.sqrt(sumSq / sampleCount);
  assert.ok(rms > 0.02, `Expected audible RMS energy > 0.02, got ${rms}`);

  // Duration & sampleRate abuse caps
  const cappedWav = synthesizeWavBase64({
    notes: [{ midi: 69, startBeat: 0, durationBeats: 200, velocity: 0.9 }],
    bpm: 60,
    sampleRate: 96000,
  });
  assert.equal(cappedWav.sampleRate, 44100);
  assert.ok(cappedWav.durationSeconds <= 12);

  // MIDI verification
  const midi = generateMidiBase64({ notes: prog.notes, bpm: 120, ticksPerBeat: 480 });
  assert.equal(midi.mimeType, 'audio/midi');
  assert.ok(midi.trackEvents >= prog.notes.length * 2 + 2);

  const midiBuf = Buffer.from(midi.base64, 'base64');
  assert.equal(midiBuf.length, midi.byteLength);
  assert.equal(midiBuf.subarray(0, 4).toString('ascii'), 'MThd');
  assert.equal(midiBuf.readUInt32BE(4), 6); // Header length
  assert.equal(midiBuf.readUInt16BE(8), 0); // Format 0
  assert.equal(midiBuf.readUInt16BE(10), 1); // 1 track
  assert.equal(midiBuf.readUInt16BE(12), 480); // ticksPerBeat
  assert.equal(midiBuf.subarray(14, 18).toString('ascii'), 'MTrk');
  const trackLen = midiBuf.readUInt32BE(18);
  assert.equal(22 + trackLen, midiBuf.length);
  // Track ends with End-of-Track meta event (FF 2F 00)
  assert.deepEqual([...midiBuf.subarray(midiBuf.length - 3)], [0xff, 0x2f, 0x00]);
});

test('generateProceduralWorld is deterministic, caps dimensions <= 64, and emits safe pure SVG', () => {
  const w1 = generateProceduralWorld({ seed: 1337, width: 32, height: 24, scale: 8, seaLevel: 0.42 });
  const w2 = generateProceduralWorld({ seed: 1337, width: 32, height: 24, scale: 8, seaLevel: 0.42 });
  const w3 = generateProceduralWorld({ seed: 9001, width: 32, height: 24, scale: 8, seaLevel: 0.42 });

  assert.deepEqual(w1, w2);
  assert.notEqual(w1.svgPreview, w3.svgPreview);
  assert.equal(w1.width, 32);
  assert.equal(w1.height, 24);
  assert.equal(w1.tileSummary.totalTiles, 32 * 24);

  const biomeSum = Object.values(w1.biomeCounts).reduce((a, b) => a + b, 0);
  assert.equal(biomeSum, 32 * 24);

  // Safe pure SVG preview checks
  assert.ok(w1.svgPreview.startsWith('<svg '));
  assert.ok(w1.svgPreview.endsWith('</svg>'));
  assert.ok(w1.svgPreview.includes('<rect '));
  assert.ok(!/<script\b/i.test(w1.svgPreview));
  assert.ok(!/\bon\w+=/i.test(w1.svgPreview));
  assert.ok(!/javascript:/i.test(w1.svgPreview));

  // Dimension cap check (> 64 clamped to 64)
  const capped = generateProceduralWorld({ seed: 7, width: 256, height: 128 });
  assert.equal(capped.width, 64);
  assert.equal(capped.height, 64);
  assert.equal(capped.tileSummary.totalTiles, 4096);
});

test('mediaStudioRoutes Express endpoints validate payloads and serve color, LUT, audio, and world APIs', async (t) => {
  const app = express();
  app.use(express.json({ limit: '4mb' }));
  app.use(mediaStudioRoutes());

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;

  // 1. POST /api/media-studio/color/grade with LUT generation
  const gradeRes = await fetch(`${base}/api/media-studio/color/grade`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      params: { exposure: 0.5, saturation: 0 },
      samples: [[0.4, 0.2, 0.8]],
      generateLut: true,
      lutTitle: 'Monochrome Boost',
      lutSize: 5,
    }),
  });
  assert.equal(gradeRes.status, 200);
  const gradeBody = (await gradeRes.json()) as {
    gradedSamples: Array<{ input: RgbTriplet; output: RgbTriplet }>;
    lut: { title: string; size: number; entryCount: number; cubeText: string };
  };
  assert.equal(gradeBody.gradedSamples.length, 1);
  assert.equal(gradeBody.gradedSamples[0].output[0], gradeBody.gradedSamples[0].output[1]);
  assert.equal(gradeBody.lut.size, 5);
  assert.equal(gradeBody.lut.entryCount, 125);

  // 2. POST /api/media-studio/color/lut-parse round-trip
  const parseRes = await fetch(`${base}/api/media-studio/color/lut-parse`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      cubeText: gradeBody.lut.cubeText,
      sample: [0.4, 0.2, 0.8],
    }),
  });
  assert.equal(parseRes.status, 200);
  const parseBody = (await parseRes.json()) as {
    title: string;
    size: number;
    entryCount: number;
    lookup: { input: RgbTriplet; output: RgbTriplet };
  };
  assert.equal(parseBody.title, 'Monochrome Boost');
  assert.equal(parseBody.size, 5);
  assertRgbClose(parseBody.lookup.output, gradeBody.gradedSamples[0].output, 0.02);

  // Invalid .cube returns 400
  const badLutRes = await fetch(`${base}/api/media-studio/color/lut-parse`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ cubeText: 'LUT_3D_SIZE 3\n0 0 0\n' }),
  });
  assert.equal(badLutRes.status, 400);

  // 3. POST /api/media-studio/audio/synthesize
  const audioRes = await fetch(`${base}/api/media-studio/audio/synthesize`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      rootMidi: 57,
      scale: 'minor',
      bars: 2,
      bpm: 110,
      waveform: 'sine',
      sampleRate: 16000,
    }),
  });
  assert.equal(audioRes.status, 200);
  const audioBody = (await audioRes.json()) as {
    progression: { chords: unknown[]; notes: unknown[] };
    wav: { mimeType: string; sampleRate: number; base64: string };
    midi: { mimeType: string; trackEvents: number; base64: string };
  };
  assert.equal(audioBody.progression.chords.length, 2);
  assert.equal(audioBody.wav.mimeType, 'audio/wav');
  assert.equal(Buffer.from(audioBody.wav.base64, 'base64').subarray(0, 4).toString('ascii'), 'RIFF');
  assert.equal(audioBody.midi.mimeType, 'audio/midi');
  assert.equal(Buffer.from(audioBody.midi.base64, 'base64').subarray(0, 4).toString('ascii'), 'MThd');

  // Invalid scale returns 400
  const badAudioRes = await fetch(`${base}/api/media-studio/audio/synthesize`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ scale: 'locrian' }),
  });
  assert.equal(badAudioRes.status, 400);

  // 4. POST /api/media-studio/world/generate
  const worldRes = await fetch(`${base}/api/media-studio/world/generate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ seed: 2026, width: 24, height: 16, scale: 6, seaLevel: 0.4 }),
  });
  assert.equal(worldRes.status, 200);
  const worldBody = (await worldRes.json()) as {
    seed: number;
    width: number;
    height: number;
    biomeCounts: Record<string, number>;
    svgPreview: string;
  };
  assert.equal(worldBody.seed, 2026);
  assert.equal(worldBody.width, 24);
  assert.equal(worldBody.height, 16);
  assert.equal(Object.values(worldBody.biomeCounts).reduce((a, b) => a + b, 0), 384);
  assert.ok(worldBody.svgPreview.startsWith('<svg '));
  assert.ok(!/<script\b/i.test(worldBody.svgPreview));

  // Oversized width (> 64) rejected by Zod validation
  const badWorldRes = await fetch(`${base}/api/media-studio/world/generate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ seed: 1, width: 128 }),
  });
  assert.equal(badWorldRes.status, 400);
});
