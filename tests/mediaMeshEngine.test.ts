import assert from 'node:assert/strict';
import http from 'node:http';
import { test } from 'node:test';
import express from 'express';
import {
  PeerMeshHandshake,
  SignalingRoomManager,
  buildGltfScene,
  compileVideoTimeline,
  synthesizeAvatarVisemes,
  type SignedPeerManifest,
} from '../server/mediaMeshEngine.js';
import { mediaMeshRoutes } from '../server/routes/mediaMeshEngine.js';

async function withServer(
  run: (baseUrl: string) => Promise<void>,
): Promise<void> {
  const app = express();
  app.use(express.json());
  app.use(mediaMeshRoutes(new SignalingRoomManager()));

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    await run(baseUrl);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
  }
}

test('compileVideoTimeline generates CMX 3600 EDL, SRT subtitles, timecodes, and non-executed FFmpeg template', () => {
  const compiled = compileVideoTimeline({
    title: 'Launch Trailer',
    fps: 24,
    clips: [
      { id: 'clip-1', label: 'Opening Shot', durationSec: 4.5, transition: 'fade', audioText: 'Welcome to U1.' },
      { id: 'clip-2', label: 'Product Reveal', durationSec: 6.0, transition: 'dissolve', audioText: 'Built for privacy.' },
      { id: 'clip-3', label: 'End Slate', durationSec: 2.0, transition: 'cut' },
    ],
  });

  assert.equal(compiled.executed, false);
  assert.equal(compiled.clipCount, 3);
  assert.equal(compiled.totalDurationSec, 12.5);
  assert.equal(compiled.totalTimecode, '00:00:12:12');

  assert.ok(compiled.edlText.includes('TITLE: Launch Trailer'));
  assert.ok(compiled.edlText.includes('FCM: NON-DROP FRAME'));
  assert.ok(compiled.edlText.includes('001  CLIP-1'));
  assert.ok(compiled.edlText.includes('* FROM CLIP NAME: Opening Shot'));

  assert.ok(compiled.srtText.includes('1\n00:00:00,000 --> 00:00:04,500\nWelcome to U1.'));
  assert.ok(compiled.srtText.includes('2\n00:00:04,500 --> 00:00:10,500\nBuilt for privacy.'));
  assert.ok(!compiled.srtText.includes('End Slate'));

  assert.ok(compiled.ffmpegCommandTemplate.startsWith('ffmpeg '));
  assert.ok(compiled.ffmpegCommandTemplate.includes('concat=n=3:v=1:a=1[vout][aout]'));
});

test('buildGltfScene produces a valid glTF 2.0 JSON asset with deduplicated PBR materials', () => {
  const built = buildGltfScene({
    name: 'Studio Stage',
    nodes: [
      { name: 'HeroCube', translation: [0, 1, 0], scale: [2, 2, 2], colorHex: '#ff8000' },
      { name: 'AccentSphere', translation: [3, 0, -1], colorHex: '#00aaff' },
      { name: 'SecondCube', translation: [-2, 0, 0], colorHex: 'FF8000' },
    ],
  });

  const parsed = JSON.parse(built.jsonText) as typeof built.gltf;
  assert.equal(parsed.asset.version, '2.0');
  assert.equal(parsed.scene, 0);
  assert.equal(parsed.scenes[0].name, 'Studio Stage');
  assert.deepEqual(parsed.scenes[0].nodes, [0, 1, 2]);
  assert.equal(parsed.nodes.length, 3);
  assert.deepEqual(parsed.nodes[0].translation, [0, 1, 0]);
  assert.deepEqual(parsed.nodes[0].scale, [2, 2, 2]);
  // Two unique colors -> 2 materials
  assert.equal(parsed.materials.length, 2);
  assert.equal(parsed.materials[0].pbrMetallicRoughness.baseColorFactor[0], 1);
  assert.equal(parsed.nodes[0].extras?.materialIndex, parsed.nodes[2].extras?.materialIndex);
});

test('synthesizeAvatarVisemes maps phonemes to timed viseme keyframes and renders safe pure SVG', () => {
  const result = synthesizeAvatarVisemes({
    text: 'Hello there, five maps bloom!',
    wpm: 160,
    mood: 'happy',
  });

  assert.equal(result.mood, 'happy');
  assert.ok(result.keyframes.length > 10);
  assert.ok(result.totalDurationMs > 0);
  assert.ok(result.visemeCounts.TH >= 1);
  assert.ok(result.visemeCounts.FV >= 1);
  assert.ok(result.visemeCounts.MBP >= 1);
  assert.ok(result.visemeCounts.AA >= 1);
  assert.ok(result.visemeCounts.EE >= 1);
  assert.ok(result.visemeCounts.OO >= 1);
  assert.ok(result.visemeCounts.sil >= 1);

  // Verify monotonic non-overlapping keyframe timing
  for (let i = 1; i < result.keyframes.length; i++) {
    assert.equal(result.keyframes[i].startMs, result.keyframes[i - 1].endMs);
  }

  // Verify safe pure SVG
  assert.ok(result.svgPreview.startsWith('<svg xmlns="http://www.w3.org/2000/svg"'));
  assert.ok(result.svgPreview.endsWith('</svg>'));
  assert.ok(!/<script/i.test(result.svgPreview));
  assert.ok(!/on\w+\s*=/i.test(result.svgPreview));
  assert.ok(!/<foreignObject/i.test(result.svgPreview));
});

test('SignalingRoomManager manages peers and SDP/ICE signal queues in memory', () => {
  const manager = new SignalingRoomManager();
  const room = manager.createRoom({ id: 'call-1', name: 'Design Sync', maxPeers: 4 });
  assert.equal(room.id, 'call-1');

  manager.joinRoom('call-1', 'alice', { role: 'host' });
  manager.joinRoom('call-1', 'bob', { role: 'guest' });

  const offer = manager.enqueueSignal('call-1', {
    fromPeerId: 'alice',
    toPeerId: 'bob',
    type: 'offer',
    payload: { sdp: 'v=0\r\no=- 123 2 IN IP4 127.0.0.1' },
  });
  assert.equal(offer.type, 'offer');

  manager.enqueueSignal('call-1', {
    fromPeerId: 'alice',
    toPeerId: 'bob',
    type: 'ice-candidate',
    payload: { candidate: 'candidate:1 1 UDP 2122252543 127.0.0.1 54321 typ host' },
  });

  assert.equal(manager.peekSignals('call-1', 'bob').length, 2);
  const drained = manager.drainSignals('call-1', 'bob');
  assert.equal(drained.length, 2);
  assert.equal(drained[0].type, 'offer');
  assert.equal(drained[1].type, 'ice-candidate');
  assert.equal(manager.drainSignals('call-1', 'bob').length, 0);

  manager.leaveRoom('call-1', 'bob');
  assert.throws(
    () =>
      manager.enqueueSignal('call-1', {
        fromPeerId: 'alice',
        toPeerId: 'bob',
        type: 'offer',
        payload: {},
      }),
    /not in room/i,
  );
});

test('PeerMeshHandshake enforces opt-in, loopback-safe default, HMAC-SHA256 verification, and tamper rejection', () => {
  const secret = 'super-secret-lan-mesh-key-2026';
  const now = 1_750_000_000_000;

  assert.throws(
    () =>
      PeerMeshHandshake.createManifest({
        peerId: 'node-a',
        displayName: 'Mac Studio',
        capabilities: ['gpu-inference'],
        sharedSecret: secret,
        optIn: false,
      }),
    /opt-in/i,
  );

  const manifest = PeerMeshHandshake.createManifest(
    {
      peerId: 'node-a',
      displayName: 'Mac Studio',
      capabilities: ['gpu-inference', 'audio-relay'],
      sharedSecret: secret,
      optIn: true,
      ttlSec: 120,
    },
    now,
  );

  assert.equal(manifest.bindAddress, '127.0.0.1');
  assert.equal(manifest.loopbackOnly, true);
  assert.equal(manifest.algorithm, 'HMAC-SHA256');

  const ok = PeerMeshHandshake.verifyHandshake(manifest, secret, now + 10_000);
  assert.equal(ok.valid, true);
  assert.equal(ok.loopbackOnly, true);

  // Tampered capabilities must fail HMAC verification
  const tampered: SignedPeerManifest = {
    ...manifest,
    capabilities: [...manifest.capabilities, 'admin-root'],
  };
  const badTamper = PeerMeshHandshake.verifyHandshake(tampered, secret, now + 10_000);
  assert.equal(badTamper.valid, false);
  assert.match(badTamper.reason ?? '', /mismatch/i);

  // Wrong secret must fail
  const badSecret = PeerMeshHandshake.verifyHandshake(manifest, 'wrong-secret-key-9999', now + 10_000);
  assert.equal(badSecret.valid, false);

  // Expired manifest must fail
  const expired = PeerMeshHandshake.verifyHandshake(manifest, secret, now + 130_000);
  assert.equal(expired.valid, false);
  assert.match(expired.reason ?? '', /expired/i);
});

test('mediaMeshRoutes exposes all REST endpoints with Zod validation', async () => {
  await withServer(async (baseUrl) => {
    // 1. POST /api/media-mesh/video/timeline
    const tlRes = await fetch(`${baseUrl}/api/media-mesh/video/timeline`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Demo Cut',
        fps: 30,
        clips: [{ id: 'c1', label: 'Intro', durationSec: 3, audioText: 'Hello world' }],
      }),
    });
    assert.equal(tlRes.status, 200);
    const tlJson = (await tlRes.json()) as { executed: boolean; edlText: string; srtText: string };
    assert.equal(tlJson.executed, false);
    assert.ok(tlJson.edlText.includes('TITLE: Demo Cut'));
    assert.ok(tlJson.srtText.includes('Hello world'));

    // 2. POST /api/media-mesh/3d/gltf
    const gltfRes = await fetch(`${baseUrl}/api/media-mesh/3d/gltf`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'TestScene',
        nodes: [{ name: 'Box', translation: [1, 2, 3], colorHex: '#336699' }],
      }),
    });
    assert.equal(gltfRes.status, 200);
    const gltfJson = (await gltfRes.json()) as { gltf: { asset: { version: string } } };
    assert.equal(gltfJson.gltf.asset.version, '2.0');

    // 3. POST /api/media-mesh/avatar/visemes
    const visRes = await fetch(`${baseUrl}/api/media-mesh/avatar/visemes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: 'Testing avatar visemes', mood: 'focused' }),
    });
    assert.equal(visRes.status, 200);
    const visJson = (await visRes.json()) as { svgPreview: string; keyframes: unknown[] };
    assert.ok(visJson.svgPreview.startsWith('<svg '));
    assert.ok(visJson.keyframes.length > 0);

    // 4. POST /api/media-mesh/signaling/rooms & /signal
    const roomRes = await fetch(`${baseUrl}/api/media-mesh/signaling/rooms`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: 'r-test', name: 'Standup', peers: ['p1', 'p2'] }),
    });
    assert.equal(roomRes.status, 201);

    const sendSigRes = await fetch(`${baseUrl}/api/media-mesh/signaling/rooms/r-test/signal`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'send',
        fromPeerId: 'p1',
        toPeerId: 'p2',
        type: 'answer',
        payload: { sdp: 'v=0' },
      }),
    });
    assert.equal(sendSigRes.status, 201);

    const drainRes = await fetch(`${baseUrl}/api/media-mesh/signaling/rooms/r-test/signal`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'drain', peerId: 'p2' }),
    });
    assert.equal(drainRes.status, 200);
    const drainJson = (await drainRes.json()) as { signals: Array<{ type: string }> };
    assert.equal(drainJson.signals.length, 1);
    assert.equal(drainJson.signals[0].type, 'answer');

    // 5. POST /api/media-mesh/p2p/handshake (create & verify)
    const secret = 'mesh-route-test-secret-01';
    const createHsRes = await fetch(`${baseUrl}/api/media-mesh/p2p/handshake`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'create',
        peerId: 'peer-1',
        displayName: 'Local Node',
        capabilities: ['webrtc'],
        sharedSecret: secret,
        optIn: true,
      }),
    });
    assert.equal(createHsRes.status, 201);
    const createHsJson = (await createHsRes.json()) as { manifest: SignedPeerManifest };

    const verifyHsRes = await fetch(`${baseUrl}/api/media-mesh/p2p/handshake`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'verify',
        manifest: createHsJson.manifest,
        sharedSecret: secret,
      }),
    });
    assert.equal(verifyHsRes.status, 200);
    const verifyHsJson = (await verifyHsRes.json()) as { verification: { valid: boolean } };
    assert.equal(verifyHsJson.verification.valid, true);

    // Validation rejection returns 400
    const badRes = await fetch(`${baseUrl}/api/media-mesh/3d/gltf`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: '', nodes: [] }),
    });
    assert.equal(badRes.status, 400);
  });
});
