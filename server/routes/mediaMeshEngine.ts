import express, { type Router } from 'express';
import { z } from 'zod';
import {
  PeerMeshHandshake,
  SignalingRoomManager,
  buildGltfScene,
  compileVideoTimeline,
  synthesizeAvatarVisemes,
  type SignedPeerManifest,
} from '../mediaMeshEngine.js';

const videoTimelineSchema = z.object({
  title: z.string().trim().min(1).max(200),
  fps: z.number().finite().positive().max(240).optional(),
  clips: z
    .array(
      z.object({
        id: z.string().trim().min(1).max(80),
        label: z.string().trim().min(1).max(200),
        durationSec: z.number().finite().positive().max(86400),
        transition: z.enum(['cut', 'fade', 'dissolve']).optional(),
        audioText: z.string().max(2000).optional(),
      }),
    )
    .min(1)
    .max(500),
});

const vec3Schema = z.tuple([z.number().finite(), z.number().finite(), z.number().finite()]);

const gltfSceneSchema = z.object({
  name: z.string().trim().min(1).max(160),
  nodes: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(120),
        translation: vec3Schema.optional(),
        scale: vec3Schema.optional(),
        colorHex: z
          .string()
          .trim()
          .regex(/^#?[0-9a-fA-F]{6}$/, 'colorHex must be a 6-digit hex color')
          .optional(),
      }),
    )
    .min(1)
    .max(500),
});

const avatarVisemesSchema = z.object({
  text: z.string().min(1).max(4000),
  wpm: z.number().finite().min(40).max(400).optional(),
  mood: z.enum(['neutral', 'happy', 'focused', 'alert']).optional(),
});

const createRoomSchema = z.object({
  id: z.string().trim().min(1).max(120).optional(),
  name: z.string().trim().min(1).max(160).optional(),
  maxPeers: z.number().int().min(2).max(128).optional(),
  peers: z.array(z.string().trim().min(1).max(120)).max(32).optional(),
});

const signalActionSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('join'),
    peerId: z.string().trim().min(1).max(120),
    metadata: z.record(z.string(), z.string()).optional(),
  }),
  z.object({
    action: z.literal('leave'),
    peerId: z.string().trim().min(1).max(120),
  }),
  z.object({
    action: z.literal('drain'),
    peerId: z.string().trim().min(1).max(120),
  }),
  z.object({
    action: z.literal('send'),
    fromPeerId: z.string().trim().min(1).max(120),
    toPeerId: z.string().trim().min(1).max(120),
    type: z.enum(['offer', 'answer', 'ice-candidate']),
    payload: z.record(z.string(), z.unknown()),
  }),
]);

const signedManifestSchema = z.object({
  version: z.literal('1.0'),
  peerId: z.string().trim().min(1).max(120),
  displayName: z.string().trim().min(1).max(160),
  capabilities: z.array(z.string().trim().min(1).max(80)).max(64),
  optIn: z.literal(true),
  bindAddress: z.string().trim().min(1).max(120),
  loopbackOnly: z.boolean(),
  issuedAt: z.number().finite(),
  expiresAt: z.number().finite(),
  nonce: z.string().min(1).max(128),
  algorithm: z.literal('HMAC-SHA256'),
  signatureHex: z.string().min(1).max(128),
});

const handshakeSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('create'),
    peerId: z.string().trim().min(1).max(120),
    displayName: z.string().trim().min(1).max(160),
    capabilities: z.array(z.string().trim().min(1).max(80)).max(64),
    sharedSecret: z.string().min(8).max(256),
    optIn: z.boolean(),
    bindAddress: z.string().trim().min(1).max(120).optional(),
    ttlSec: z.number().finite().positive().max(86400).optional(),
  }),
  z.object({
    action: z.literal('verify'),
    manifest: signedManifestSchema,
    sharedSecret: z.string().min(8).max(256),
  }),
]);

export function mediaMeshRoutes(
  signalingManager: SignalingRoomManager = new SignalingRoomManager(),
): Router {
  const router = express.Router();

  router.post('/api/media-mesh/video/timeline', (req, res) => {
    const parsed = videoTimelineSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid video timeline payload.' });
      return;
    }

    try {
      const compiled = compileVideoTimeline(parsed.data);
      res.json(compiled);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post('/api/media-mesh/3d/gltf', (req, res) => {
    const parsed = gltfSceneSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid glTF scene payload.' });
      return;
    }

    try {
      const result = buildGltfScene(parsed.data);
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post('/api/media-mesh/avatar/visemes', (req, res) => {
    const parsed = avatarVisemesSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid avatar visemes payload.' });
      return;
    }

    try {
      const result = synthesizeAvatarVisemes(parsed.data);
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post('/api/media-mesh/signaling/rooms', (req, res) => {
    const parsed = createRoomSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid signaling room payload.' });
      return;
    }

    try {
      let room = signalingManager.createRoom({
        id: parsed.data.id,
        name: parsed.data.name,
        maxPeers: parsed.data.maxPeers,
      });
      if (parsed.data.peers) {
        for (const peerId of parsed.data.peers) {
          room = signalingManager.joinRoom(room.id, peerId);
        }
      }
      res.status(201).json({ room });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post('/api/media-mesh/signaling/rooms/:id/signal', (req, res) => {
    const roomId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    const rawBody = (req.body ?? {}) as Record<string, unknown>;
    const normalizedBody =
      rawBody.action === undefined && rawBody.fromPeerId !== undefined
        ? { action: 'send', ...rawBody }
        : rawBody;

    const parsed = signalActionSchema.safeParse(normalizedBody);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid signaling payload.' });
      return;
    }

    try {
      const data = parsed.data;
      if (data.action === 'join') {
        const room = signalingManager.joinRoom(roomId, data.peerId, data.metadata);
        res.json({ room });
        return;
      }
      if (data.action === 'leave') {
        const room = signalingManager.leaveRoom(roomId, data.peerId);
        res.json({ room });
        return;
      }
      if (data.action === 'drain') {
        const signals = signalingManager.drainSignals(roomId, data.peerId);
        res.json({ roomId, peerId: data.peerId, signals });
        return;
      }
      const signal = signalingManager.enqueueSignal(roomId, {
        fromPeerId: data.fromPeerId,
        toPeerId: data.toPeerId,
        type: data.type,
        payload: data.payload,
      });
      res.status(201).json({ signal });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post('/api/media-mesh/p2p/handshake', (req, res) => {
    const parsed = handshakeSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid P2P handshake payload.' });
      return;
    }

    try {
      const data = parsed.data;
      if (data.action === 'create') {
        const manifest = PeerMeshHandshake.createManifest({
          peerId: data.peerId,
          displayName: data.displayName,
          capabilities: data.capabilities,
          sharedSecret: data.sharedSecret,
          optIn: data.optIn,
          bindAddress: data.bindAddress,
          ttlSec: data.ttlSec,
        });
        res.status(201).json({ manifest });
        return;
      }

      const verification = PeerMeshHandshake.verifyHandshake(
        data.manifest as SignedPeerManifest,
        data.sharedSecret,
      );
      res.json({ verification });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  return router;
}
