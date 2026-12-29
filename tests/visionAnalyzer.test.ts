import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzePixelFrame,
  createLiveSessionState,
  detectLiveMediaCapabilities,
  generateSamplePixelFrame,
  reduceLiveSessionState,
  type PixelFrameInput,
} from '../src/lib/visionAnalyzer';

function makeSolidFrame(
  width: number,
  height: number,
  r: number,
  g: number,
  b: number,
  a = 255,
): PixelFrameInput {
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i += 1) {
    rgba[i * 4] = r;
    rgba[i * 4 + 1] = g;
    rgba[i * 4 + 2] = b;
    rgba[i * 4 + 3] = a;
  }
  return { width, height, rgba };
}

function paintRect(
  frame: PixelFrameInput,
  rx: number,
  ry: number,
  rw: number,
  rh: number,
  r: number,
  g: number,
  b: number,
) {
  for (let y = ry; y < ry + rh; y += 1) {
    for (let x = rx; x < rx + rw; x += 1) {
      if (x < 0 || y < 0 || x >= frame.width || y >= frame.height) continue;
      const idx = (y * frame.width + x) * 4;
      frame.rgba[idx] = r;
      frame.rgba[idx + 1] = g;
      frame.rgba[idx + 2] = b;
      frame.rgba[idx + 3] = 255;
    }
  }
}

describe('analyzePixelFrame', () => {
  it('classifies solid dark, balanced, and bright frames accurately', () => {
    const dark = analyzePixelFrame(makeSolidFrame(24, 24, 15, 18, 22));
    assert.equal(dark.exposure, 'underexposed');
    assert.ok(dark.brightness < 0.12);
    assert.equal(dark.rmsContrast, 0);
    assert.equal(dark.sharpnessScore, 0);
    assert.equal(dark.objects.length, 0);

    const mid = analyzePixelFrame(makeSolidFrame(24, 24, 128, 128, 128));
    assert.equal(mid.exposure, 'balanced');
    assert.ok(mid.brightness > 0.45 && mid.brightness < 0.55);

    const bright = analyzePixelFrame(makeSolidFrame(24, 24, 242, 246, 250));
    assert.equal(bright.exposure, 'overexposed');
    assert.ok(bright.brightness > 0.9);
  });

  it('distinguishes high-contrast crisp edges from flat and blurred gradients', () => {
    const flat = analyzePixelFrame(makeSolidFrame(40, 40, 120, 120, 120));

    // Smooth blurry horizontal gradient ramp
    const ramp = makeSolidFrame(40, 40, 0, 0, 0);
    for (let y = 0; y < 40; y += 1) {
      for (let x = 0; x < 40; x += 1) {
        const v = Math.round((x / 39) * 255);
        const idx = (y * 40 + x) * 4;
        ramp.rgba[idx] = v;
        ramp.rgba[idx + 1] = v;
        ramp.rgba[idx + 2] = v;
        ramp.rgba[idx + 3] = 255;
      }
    }
    const blurry = analyzePixelFrame(ramp);

    // High-contrast crisp checkerboard / grid edges
    const checker = makeSolidFrame(40, 40, 0, 0, 0);
    for (let y = 0; y < 40; y += 1) {
      for (let x = 0; x < 40; x += 1) {
        const v = ((Math.floor(x / 2) + Math.floor(y / 2)) % 2 === 0) ? 255 : 0;
        const idx = (y * 40 + x) * 4;
        checker.rgba[idx] = v;
        checker.rgba[idx + 1] = v;
        checker.rgba[idx + 2] = v;
        checker.rgba[idx + 3] = 255;
      }
    }
    const sharp = analyzePixelFrame(checker);

    assert.equal(flat.sharpnessScore, 0);
    assert.equal(flat.blurClass, 'blurry');
    assert.ok(blurry.sharpnessScore < 0.08, `expected blurry ramp < 0.08, got ${blurry.sharpnessScore}`);
    assert.equal(blurry.blurClass, 'blurry');
    assert.ok(
      sharp.sharpnessScore > blurry.sharpnessScore * 5,
      `expected sharp (${sharp.sharpnessScore}) >> blurry (${blurry.sharpnessScore})`,
    );
    assert.equal(sharp.blurClass, 'sharp');
    assert.ok(sharp.rmsContrast > 0.45);
  });

  it('extracts top dominant color swatches sorted by coverage', () => {
    // 60x40 = 2400 px
    // 50% red (#ff0000), 25% green (#00ff00), 15% blue (#0000ff), 10% yellow (#ffff00)
    const frame = makeSolidFrame(60, 40, 255, 0, 0);
    paintRect(frame, 30, 0, 30, 20, 0, 255, 0); // 600 px = 25%
    paintRect(frame, 30, 20, 18, 20, 0, 0, 255); // 360 px = 15%
    paintRect(frame, 48, 20, 12, 20, 255, 255, 0); // 240 px = 10%

    const res = analyzePixelFrame(frame);
    assert.equal(res.dominantPalette.length, 4);
    assert.equal(res.dominantPalette[0].hex, '#ff0000');
    assert.equal(res.dominantPalette[0].percent, 50);
    assert.equal(res.dominantPalette[1].hex, '#00ff00');
    assert.equal(res.dominantPalette[1].percent, 25);
    assert.equal(res.dominantPalette[2].hex, '#0000ff');
    assert.equal(res.dominantPalette[2].percent, 15);
    assert.equal(res.dominantPalette[3].hex, '#ffff00');
    assert.equal(res.dominantPalette[3].percent, 10);
  });

  it('detects 2 distinct foreground objects on a neutral background with accurate bounding boxes', () => {
    // 100x80 neutral gray background (#808080)
    const frame = makeSolidFrame(100, 80, 128, 128, 128);

    // Object 1 (larger, wide): red rectangle at (10, 12), size 32x16 (512 px = 6.4%)
    paintRect(frame, 10, 12, 32, 16, 220, 38, 38);
    // Object 2 (smaller, tall): bright cyan pillar at (68, 24), size 12x36 (432 px = 5.4%)
    paintRect(frame, 68, 24, 12, 36, 14, 165, 233);

    const res = analyzePixelFrame(frame);
    assert.equal(res.backgroundHex, '#808080');
    assert.equal(res.objects.length, 2);

    const [first, second] = res.objects;
    assert.equal(first.id, 'obj-1');
    assert.equal(first.x, 10);
    assert.equal(first.y, 12);
    assert.equal(first.width, 32);
    assert.equal(first.height, 16);
    assert.equal(first.shapeHint, 'wide');
    assert.equal(first.dominantHex, '#dc2626');
    assert.ok(Math.abs(first.areaRatio - 512 / 8000) < 0.001);

    assert.equal(second.id, 'obj-2');
    assert.equal(second.x, 68);
    assert.equal(second.y, 24);
    assert.equal(second.width, 12);
    assert.equal(second.height, 36);
    assert.equal(second.shapeHint, 'tall');
    assert.equal(second.dominantHex, '#0ea5e9');
    assert.ok(Math.abs(second.areaRatio - 432 / 8000) < 0.001);
  });

  it('analyzes generateSamplePixelFrame with 3 distinct salient objects and validates bad inputs', () => {
    const sample = generateSamplePixelFrame(160, 100);
    const analysis = analyzePixelFrame(sample);
    assert.equal(analysis.objects.length, 3);
    assert.ok(analysis.dominantPalette.length >= 4);
    assert.throws(
      () => analyzePixelFrame({ width: 0, height: 10, rgba: [] }),
      /Invalid frame dimensions/,
    );
    assert.throws(
      () => analyzePixelFrame({ width: 10, height: 10, rgba: [0, 0, 0, 255] }),
      /RGBA buffer too short/,
    );
  });
});

describe('Live Multimodal Session state machine', () => {
  it('reports graceful headless capabilities when navigator.mediaDevices is unavailable', () => {
    const caps = detectLiveMediaCapabilities({ navigator: {}, window: {} });
    assert.equal(caps.hasMediaDevices, false);
    assert.equal(caps.hasCamera, false);
    assert.equal(caps.hasMicrophone, false);
    assert.equal(caps.headless, true);
    assert.ok(typeof caps.fallbackReason === 'string' && caps.fallbackReason.length > 0);

    let state = createLiveSessionState({ capabilities: caps, now: '2026-12-29T00:00:00Z' });
    assert.equal(state.status, 'idle');

    // Hardware-gated camera request gracefully records fallback error without crashing
    state = reduceLiveSessionState(state, {
      type: 'START_CAMERA',
      requireHardware: true,
      at: '2026-12-29T00:00:01Z',
    });
    assert.equal(state.status, 'idle');
    assert.ok(state.lastError && state.lastError.includes('fallback'));
  });

  it('transitions cleanly across listening, camera-active, analyzing, paused, transcript, and frame records', () => {
    const caps = detectLiveMediaCapabilities({
      navigator: { mediaDevices: { getUserMedia: () => Promise.resolve(null) } },
      window: { SpeechRecognition: function MockSR() {} },
    });
    assert.equal(caps.headless, false);
    assert.equal(caps.hasCamera, true);
    assert.equal(caps.hasSpeechRecognition, true);

    let state = createLiveSessionState({ capabilities: caps, now: '2026-12-29T00:00:00Z' });

    state = reduceLiveSessionState(state, { type: 'START_LISTENING', at: '2026-12-29T00:00:01Z' });
    assert.equal(state.status, 'listening');

    state = reduceLiveSessionState(state, {
      type: 'ADD_TRANSCRIPT',
      speaker: 'user',
      text: 'Inspect the desk objects',
      at: '2026-12-29T00:00:02Z',
    });
    assert.equal(state.transcript.length, 1);
    assert.equal(state.transcript[0].text, 'Inspect the desk objects');

    state = reduceLiveSessionState(state, { type: 'START_CAMERA', at: '2026-12-29T00:00:03Z' });
    assert.equal(state.status, 'camera-active');

    state = reduceLiveSessionState(state, { type: 'BEGIN_ANALYSIS', at: '2026-12-29T00:00:04Z' });
    assert.equal(state.status, 'analyzing');

    const analysis = analyzePixelFrame(generateSamplePixelFrame(80, 60));
    state = reduceLiveSessionState(state, {
      type: 'COMPLETE_ANALYSIS',
      label: 'Desk snapshot',
      analysis,
      at: '2026-12-29T00:00:05Z',
    });
    // Returns to camera-active after analysis completes
    assert.equal(state.status, 'camera-active');
    assert.equal(state.analyses.length, 1);
    assert.equal(state.analyses[0].label, 'Desk snapshot');

    state = reduceLiveSessionState(state, { type: 'PAUSE', at: '2026-12-29T00:00:06Z' });
    assert.equal(state.status, 'paused');

    state = reduceLiveSessionState(state, { type: 'RESUME', at: '2026-12-29T00:00:07Z' });
    assert.equal(state.status, 'camera-active');

    state = reduceLiveSessionState(state, { type: 'STOP', at: '2026-12-29T00:00:08Z' });
    assert.equal(state.status, 'idle');

    state = reduceLiveSessionState(state, { type: 'RESET', at: '2026-12-29T00:00:09Z' });
    assert.equal(state.transcript.length, 0);
    assert.equal(state.analyses.length, 0);
    assert.equal(state.startedAt, null);
  });
});
