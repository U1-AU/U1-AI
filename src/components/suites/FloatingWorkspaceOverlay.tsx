import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {
  ArrowUpRight,
  Download,
  ExternalLink,
  GripHorizontal,
  Layers,
  MapPin,
  Maximize2,
  Minimize2,
  PenTool,
  Radio,
  RefreshCw,
  Square,
  Trash2,
  Undo2,
  Wifi,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  AdaptiveMediaController,
  ADAPTIVE_MEDIA_LADDER,
  readBrowserNetworkTelemetry,
  type AdaptiveMediaTier,
  type AdaptiveMediaTransition,
  type EffectiveConnectionType,
  type NetworkMediaTelemetry,
} from '../../lib/adaptiveMedia';
import {
  createTouchGestureController,
  isAccessibleTouchTarget,
  MIN_TOUCH_TARGET_PX,
  type Point2D,
} from '../../lib/touchGestures';
import {
  UnifiedSessionManager,
  type PopoutPanel,
  type UnifiedSessionState,
  type WorkspaceMode,
} from '../../lib/unifiedSession';

export type AnnotationTool = 'pen' | 'arrow' | 'rectangle' | 'text-pin';

interface PenAnnotation {
  kind: 'pen';
  color: string;
  width: number;
  points: Point2D[];
}

interface ArrowAnnotation {
  kind: 'arrow';
  color: string;
  width: number;
  start: Point2D;
  end: Point2D;
}

interface RectAnnotation {
  kind: 'rectangle';
  color: string;
  width: number;
  start: Point2D;
  end: Point2D;
}

interface TextPinAnnotation {
  kind: 'text-pin';
  color: string;
  point: Point2D;
  label: string;
  index: number;
}

type AnnotationItem = PenAnnotation | ArrowAnnotation | RectAnnotation | TextPinAnnotation;

const ANNOTATION_COLORS = ['#38bdf8', '#22c55e', '#f59e0b', '#f43f5e', '#e2e8f0'] as const;
const CANVAS_WIDTH = 560;
const CANVAS_HEIGHT = 280;

function drawArrow(
  ctx: CanvasRenderingContext2D,
  start: Point2D,
  end: Point2D,
  color: string,
  width: number,
) {
  const headLength = Math.max(10, width * 4);
  const angle = Math.atan2(end.y - start.y, end.x - start.x);

  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  ctx.beginPath();
  ctx.moveTo(start.x, start.y);
  ctx.lineTo(end.x, end.y);
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(end.x, end.y);
  ctx.lineTo(
    end.x - headLength * Math.cos(angle - Math.PI / 6),
    end.y - headLength * Math.sin(angle - Math.PI / 6),
  );
  ctx.lineTo(
    end.x - headLength * Math.cos(angle + Math.PI / 6),
    end.y - headLength * Math.sin(angle + Math.PI / 6),
  );
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function renderAnnotations(
  canvas: HTMLCanvasElement | null,
  items: AnnotationItem[],
  draft: AnnotationItem | null,
) {
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.clearRect(0, 0, canvas.width, canvas.height);

  // Subtle dark slate grid background for crisp PNG exports
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.strokeStyle = 'rgba(148, 163, 184, 0.12)';
  ctx.lineWidth = 1;
  for (let x = 28; x < canvas.width; x += 28) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, canvas.height);
    ctx.stroke();
  }
  for (let y = 28; y < canvas.height; y += 28) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(canvas.width, y);
    ctx.stroke();
  }

  const all = draft ? [...items, draft] : items;
  for (const item of all) {
    if (item.kind === 'pen') {
      if (item.points.length < 2) continue;
      ctx.save();
      ctx.strokeStyle = item.color;
      ctx.lineWidth = item.width;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(item.points[0].x, item.points[0].y);
      for (let i = 1; i < item.points.length; i += 1) {
        ctx.lineTo(item.points[i].x, item.points[i].y);
      }
      ctx.stroke();
      ctx.restore();
    } else if (item.kind === 'arrow') {
      drawArrow(ctx, item.start, item.end, item.color, item.width);
    } else if (item.kind === 'rectangle') {
      ctx.save();
      ctx.strokeStyle = item.color;
      ctx.lineWidth = item.width;
      ctx.strokeRect(
        item.start.x,
        item.start.y,
        item.end.x - item.start.x,
        item.end.y - item.start.y,
      );
      ctx.restore();
    } else if (item.kind === 'text-pin') {
      ctx.save();
      ctx.fillStyle = item.color;
      ctx.beginPath();
      ctx.arc(item.point.x, item.point.y, 11, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#0f172a';
      ctx.font = 'bold 11px system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(item.index), item.point.x, item.point.y + 0.5);

      const text = item.label.trim();
      if (text) {
        ctx.font = '600 12px system-ui, -apple-system, sans-serif';
        const metrics = ctx.measureText(text);
        const padX = 8;
        const boxW = metrics.width + padX * 2;
        const boxH = 22;
        const bx = Math.min(canvas.width - boxW - 6, item.point.x + 15);
        const by = Math.max(6, item.point.y - boxH / 2);

        ctx.fillStyle = 'rgba(15, 23, 42, 0.92)';
        ctx.strokeStyle = item.color;
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.roundRect(bx, by, boxW, boxH, 6);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = '#f8fafc';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(text, bx + padX, by + boxH / 2);
      }
      ctx.restore();
    }
  }
}

export interface FloatingWorkspacePanelProps {
  activeConversationId?: string | null;
  onModeSync?: (mode: WorkspaceMode) => void;
}

export function FloatingWorkspacePanel({
  activeConversationId = null,
  onModeSync,
}: FloatingWorkspacePanelProps = {}) {
  // 1. Unified Session & Multi-Window Manager
  const sessionRef = useRef<UnifiedSessionManager | null>(null);
  const [sessionState, setSessionState] = useState<UnifiedSessionState>(() => ({
    activeConversationId,
    activeMode: 'mission',
    draftPreview: '',
    openWindows: {},
    updatedAt: 0,
    updatedBy: 'local',
  }));
  const [popoutStatus, setPopoutStatus] = useState<string>('');

  useEffect(() => {
    const manager = new UnifiedSessionManager({
      panel: 'mission',
      label: 'Mission Suites',
      autoHeartbeat: true,
    });
    sessionRef.current = manager;
    if (activeConversationId && !manager.getState().activeConversationId) {
      manager.updateSession({ activeConversationId });
    }
    setSessionState(manager.getState());

    const unsubscribe = manager.subscribe((next, meta) => {
      setSessionState(next);
      if (meta.source !== 'local' && onModeSync) {
        onModeSync(next.activeMode);
      }
    });

    return () => {
      unsubscribe();
      manager.dispose();
      sessionRef.current = null;
    };
  }, [activeConversationId, onModeSync]);

  const openWindowsList = useMemo(
    () => Object.values(sessionState.openWindows).sort((a, b) => b.lastSeenAt - a.lastSeenAt),
    [sessionState.openWindows],
  );

  const handleModeChange = (mode: WorkspaceMode) => {
    sessionRef.current?.updateSession({ activeMode: mode });
    onModeSync?.(mode);
  };

  const handleDraftChange = (draftPreview: string) => {
    sessionRef.current?.updateSession({ draftPreview });
  };

  const handleLaunchPopout = (panel: PopoutPanel) => {
    const res = sessionRef.current?.openPopout(panel);
    if (!res) return;
    if (res.ok) {
      setPopoutStatus(`Opened ${panel} pop-out (${res.url})`);
    } else if (res.blocked) {
      setPopoutStatus(`Pop-out blocked: ${res.reason ?? 'Allow pop-ups for this origin.'}`);
    } else {
      setPopoutStatus(res.reason ?? 'Unable to open pop-out window.');
    }
  };

  // 2. Draggable Floating Mini-Window Overlay State
  const [floatingOpen, setFloatingOpen] = useState(false);
  const [floatingMinimized, setFloatingMinimized] = useState(false);
  const [floatingPos, setFloatingPos] = useState<Point2D>({ x: 24, y: 84 });
  const dragOriginRef = useRef<{ pointerId: number; offsetX: number; offsetY: number } | null>(null);

  useEffect(() => {
    if (!floatingOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setFloatingOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [floatingOpen]);

  const onDragHeaderDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button')) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragOriginRef.current = {
      pointerId: e.pointerId,
      offsetX: e.clientX - floatingPos.x,
      offsetY: e.clientY - floatingPos.y,
    };
  };

  const onDragHeaderMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragOriginRef.current || dragOriginRef.current.pointerId !== e.pointerId) return;
    const maxX = typeof window !== 'undefined' ? Math.max(12, window.innerWidth - 360) : 800;
    const maxY = typeof window !== 'undefined' ? Math.max(12, window.innerHeight - 120) : 600;
    const nextX = Math.max(12, Math.min(maxX, e.clientX - dragOriginRef.current.offsetX));
    const nextY = Math.max(12, Math.min(maxY, e.clientY - dragOriginRef.current.offsetY));
    setFloatingPos({ x: nextX, y: nextY });
  };

  const onDragHeaderUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (dragOriginRef.current?.pointerId === e.pointerId) {
      dragOriginRef.current = null;
    }
  };

  // 3. Live Interactive HTML5 <canvas> Annotation Pad + Touch Gesture Pinch Zoom
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [tool, setTool] = useState<AnnotationTool>('pen');
  const [color, setColor] = useState<string>(ANNOTATION_COLORS[0]);
  const [strokeWidth, setStrokeWidth] = useState<number>(3);
  const [pinLabel, setPinLabel] = useState<string>('Check here');
  const [annotations, setAnnotations] = useState<AnnotationItem[]>([]);
  const [draftAnnotation, setDraftAnnotation] = useState<AnnotationItem | null>(null);
  const [canvasScale, setCanvasScale] = useState<number>(1);
  const [lastGestureNote, setLastGestureNote] = useState<string>('Ready for touch/pointer gestures');
  const [exportNote, setExportNote] = useState<string>('');
  const drawingPointerRef = useRef<number | null>(null);

  const gestureController = useMemo(
    () =>
      createTouchGestureController({
        onPinch: (res) => {
          setCanvasScale(res.scale);
          setLastGestureNote(`Pinch zoom ${res.scale.toFixed(2)}x${res.clamped ? ' (clamped)' : ''}`);
        },
        onSwipe: (res) => {
          setLastGestureNote(`Detected ${res.gesture} (${Math.round(res.distance)}px)`);
        },
      }),
    [],
  );

  const touchTargetAudit = useMemo(
    () => isAccessibleTouchTarget({ width: MIN_TOUCH_TARGET_PX, height: MIN_TOUCH_TARGET_PX }),
    [],
  );

  useEffect(() => {
    renderAnnotations(canvasRef.current, annotations, draftAnnotation);
  }, [annotations, draftAnnotation]);

  const toCanvasPoint = useCallback((e: ReactPointerEvent<HTMLCanvasElement>): Point2D => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    const scaleX = rect.width > 0 ? canvas.width / rect.width : 1;
    const scaleY = rect.height > 0 ? canvas.height / rect.height : 1;
    return {
      x: Math.max(0, Math.min(canvas.width, (e.clientX - rect.left) * scaleX)),
      y: Math.max(0, Math.min(canvas.height, (e.clientY - rect.top) * scaleY)),
    };
  }, []);

  const onCanvasPointerDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    gestureController.onPointerDown({
      pointerId: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      timestamp: e.timeStamp || Date.now(),
      pointerType: e.pointerType,
    });

    if (gestureController.getState().activePointerCount > 1) {
      drawingPointerRef.current = null;
      setDraftAnnotation(null);
      return;
    }

    e.currentTarget.setPointerCapture(e.pointerId);
    const pt = toCanvasPoint(e);

    if (tool === 'text-pin') {
      const nextIndex = annotations.filter((item) => item.kind === 'text-pin').length + 1;
      const pin: TextPinAnnotation = {
        kind: 'text-pin',
        color,
        point: pt,
        label: pinLabel || `Pin ${nextIndex}`,
        index: nextIndex,
      };
      setAnnotations((prev) => [...prev, pin]);
      return;
    }

    drawingPointerRef.current = e.pointerId;
    if (tool === 'pen') {
      setDraftAnnotation({ kind: 'pen', color, width: strokeWidth, points: [pt] });
    } else if (tool === 'arrow') {
      setDraftAnnotation({ kind: 'arrow', color, width: strokeWidth, start: pt, end: pt });
    } else if (tool === 'rectangle') {
      setDraftAnnotation({ kind: 'rectangle', color, width: strokeWidth, start: pt, end: pt });
    }
  };

  const onCanvasPointerMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    gestureController.onPointerMove({
      pointerId: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      timestamp: e.timeStamp || Date.now(),
      pointerType: e.pointerType,
    });

    if (drawingPointerRef.current !== e.pointerId || !draftAnnotation) return;
    const pt = toCanvasPoint(e);

    if (draftAnnotation.kind === 'pen') {
      setDraftAnnotation({ ...draftAnnotation, points: [...draftAnnotation.points, pt] });
    } else if (draftAnnotation.kind === 'arrow' || draftAnnotation.kind === 'rectangle') {
      setDraftAnnotation({ ...draftAnnotation, end: pt });
    }
  };

  const finishCanvasStroke = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    gestureController.onPointerUp({
      pointerId: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      timestamp: e.timeStamp || Date.now(),
      pointerType: e.pointerType,
    });

    if (drawingPointerRef.current === e.pointerId) {
      drawingPointerRef.current = null;
      if (draftAnnotation) {
        setAnnotations((prev) => [...prev, draftAnnotation]);
        setDraftAnnotation(null);
      }
    }
  };

  const cancelCanvasStroke = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    gestureController.onPointerCancel(e.pointerId);
    if (drawingPointerRef.current === e.pointerId) {
      drawingPointerRef.current = null;
      setDraftAnnotation(null);
    }
  };

  const handleUndoAnnotation = () => {
    setAnnotations((prev) => prev.slice(0, -1));
  };

  const handleClearAnnotations = () => {
    setAnnotations([]);
    setDraftAnnotation(null);
    setExportNote('');
  };

  const handleExportPng = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    try {
      const dataUrl = canvas.toDataURL('image/png');
      const link = document.createElement('a');
      link.download = `u1-annotation-${Date.now()}.png`;
      link.href = dataUrl;
      link.click();
      setExportNote(`Exported PNG (${annotations.length} annotations).`);
    } catch (err) {
      setExportNote(err instanceof Error ? err.message : 'PNG export unavailable.');
    }
  };

  const adjustScale = (delta: number) => {
    const next = gestureController.setScale(canvasScale + delta);
    setCanvasScale(next);
  };

  // 4. Live Adaptive Audio/Video Quality Profile Inspector
  const mediaControllerRef = useRef<AdaptiveMediaController | null>(null);
  if (!mediaControllerRef.current) {
    mediaControllerRef.current = new AdaptiveMediaController({
      initialTier: 'balanced',
      downgradeSamples: 2,
      upgradeSamples: 3,
      cooldownMs: 2_500,
    });
  }

  const [telemetry, setTelemetry] = useState<NetworkMediaTelemetry>(() =>
    readBrowserNetworkTelemetry(),
  );
  const [lastTransition, setLastTransition] = useState<AdaptiveMediaTransition>(() => {
    const ctrl = mediaControllerRef.current!;
    return {
      timestamp: Date.now(),
      changed: false,
      previousTier: ctrl.getProfile().tier,
      currentTier: ctrl.getProfile().tier,
      targetTier: ctrl.getProfile().tier,
      profile: ctrl.getProfile(),
      status: 'stable',
      pendingSamples: 0,
      requiredSamples: 0,
    };
  });
  const [manualTier, setManualTier] = useState<AdaptiveMediaTier | 'auto'>('auto');

  const sampleAdaptiveMedia = (nextTelemetry: NetworkMediaTelemetry = telemetry) => {
    const ctrl = mediaControllerRef.current;
    if (!ctrl) return;
    const transition = ctrl.ingest(nextTelemetry);
    setLastTransition(transition);
  };

  const handleManualTierChange = (value: AdaptiveMediaTier | 'auto') => {
    setManualTier(value);
    const ctrl = mediaControllerRef.current;
    if (!ctrl) return;
    if (value === 'auto') {
      ctrl.setManualOverride(null);
      setLastTransition(ctrl.ingest(telemetry));
    } else {
      const profile = ctrl.setManualOverride(value);
      setLastTransition({
        timestamp: Date.now(),
        changed: true,
        previousTier: lastTransition.currentTier,
        currentTier: profile.tier,
        targetTier: profile.tier,
        profile,
        status: 'manual-override',
        pendingSamples: 0,
        requiredSamples: 0,
      });
    }
  };

  const mediaTone =
    lastTransition.profile.tier === 'ultra' || lastTransition.profile.tier === 'high'
      ? 'good'
      : lastTransition.profile.tier === 'balanced'
        ? 'accent'
        : lastTransition.profile.tier === 'low-bandwidth'
          ? 'warn'
          : 'bad';

  return (
    <>
      <article className="mc-card">
        <header className="mc-card-head">
          <div className="mc-card-title">
            <Layers size={16} aria-hidden="true" />
            <h3>Floating Workspace, Multi-Window &amp; Live Annotations</h3>
          </div>
          <button
            type="button"
            className="mc-btn mc-btn-primary"
            style={{ minWidth: MIN_TOUCH_TARGET_PX, minHeight: MIN_TOUCH_TARGET_PX }}
            onClick={() => setFloatingOpen((v) => !v)}
          >
            <ExternalLink size={14} aria-hidden="true" />
            {floatingOpen ? 'Close Floating Window' : 'Open Floating Window'}
          </button>
        </header>

        <p className="mc-hint">
          Unified cross-tab session continuity, same-origin multi-window pop-outs, touch-accessible
          live canvas annotations, and adaptive audio/video quality control.
        </p>

        {/* Unified Session & Multi-Window Pop-Out Launcher */}
        <div className="mc-form">
          <div className="mc-card-head">
            <span className="mc-badge" data-tone="accent">
              <Radio size={12} aria-hidden="true" />
              {openWindowsList.length || 1} active window{openWindowsList.length === 1 ? '' : 's'}
            </span>
            <span className="mc-badge" data-tone={touchTargetAudit.accessible ? 'good' : 'warn'}>
              Touch targets ≥ {MIN_TOUCH_TARGET_PX}px
            </span>
          </div>

          <div className="mc-grid-stats">
            <label className="mc-field">
              <span>Synced Workspace Mode</span>
              <select
                className="mc-input"
                value={sessionState.activeMode}
                onChange={(e) => handleModeChange(e.target.value as WorkspaceMode)}
              >
                <option value="chat">Chat</option>
                <option value="voice">Voice</option>
                <option value="canvas">Canvas</option>
                <option value="mission">Mission Control</option>
              </select>
            </label>
            <label className="mc-field">
              <span>Shared Draft Preview</span>
              <input
                className="mc-input"
                placeholder="Type to sync across open tabs…"
                value={sessionState.draftPreview}
                onChange={(e) => handleDraftChange(e.target.value)}
              />
            </label>
          </div>

          <div className="mc-actions">
            <button
              type="button"
              className="mc-btn"
              style={{ minHeight: MIN_TOUCH_TARGET_PX }}
              onClick={() => handleLaunchPopout('mission')}
            >
              <ExternalLink size={14} aria-hidden="true" />
              Pop-out Mission Control
            </button>
            <button
              type="button"
              className="mc-btn"
              style={{ minHeight: MIN_TOUCH_TARGET_PX }}
              onClick={() => handleLaunchPopout('canvas')}
            >
              <ExternalLink size={14} aria-hidden="true" />
              Pop-out Canvas
            </button>
            <button
              type="button"
              className="mc-btn"
              style={{ minHeight: MIN_TOUCH_TARGET_PX }}
              onClick={() => handleLaunchPopout('voice')}
            >
              <ExternalLink size={14} aria-hidden="true" />
              Pop-out Voice
            </button>
          </div>

          {popoutStatus && (
            <div className="mc-callout" role="status">
              <strong>Multi-Window Launcher</strong>
              <span>{popoutStatus}</span>
            </div>
          )}
        </div>

        {/* Live Interactive HTML5 Canvas Annotation Pad */}
        <div className="mc-form">
          <div className="mc-card-head">
            <span className="mc-card-title" style={{ fontSize: 13 }}>
              <PenTool size={14} aria-hidden="true" />
              Live Annotation Pad ({annotations.length})
            </span>
            <span className="mc-hint">{lastGestureNote}</span>
          </div>

          <div className="mc-actions" role="toolbar" aria-label="Annotation tools">
            {(
              [
                { id: 'pen', label: 'Pen', icon: PenTool },
                { id: 'arrow', label: 'Arrow', icon: ArrowUpRight },
                { id: 'rectangle', label: 'Rect', icon: Square },
                { id: 'text-pin', label: 'Text Pin', icon: MapPin },
              ] as const
            ).map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                className={`mc-btn ${tool === id ? 'mc-btn-primary' : ''}`}
                style={{ minWidth: MIN_TOUCH_TARGET_PX, minHeight: MIN_TOUCH_TARGET_PX }}
                onClick={() => setTool(id)}
              >
                <Icon size={14} aria-hidden="true" />
                {label}
              </button>
            ))}

            <button
              type="button"
              className="mc-btn"
              style={{ minWidth: MIN_TOUCH_TARGET_PX, minHeight: MIN_TOUCH_TARGET_PX }}
              disabled={annotations.length === 0}
              onClick={handleUndoAnnotation}
              title="Undo last annotation"
            >
              <Undo2 size={14} aria-hidden="true" />
              Undo
            </button>
            <button
              type="button"
              className="mc-btn"
              style={{ minWidth: MIN_TOUCH_TARGET_PX, minHeight: MIN_TOUCH_TARGET_PX }}
              disabled={annotations.length === 0}
              onClick={handleClearAnnotations}
              title="Clear all annotations"
            >
              <Trash2 size={14} aria-hidden="true" />
              Clear
            </button>
            <button
              type="button"
              className="mc-btn"
              style={{ minWidth: MIN_TOUCH_TARGET_PX, minHeight: MIN_TOUCH_TARGET_PX }}
              onClick={handleExportPng}
              title="Export canvas as PNG"
            >
              <Download size={14} aria-hidden="true" />
              PNG
            </button>
          </div>

          <div className="mc-actions" style={{ alignItems: 'center' }}>
            {ANNOTATION_COLORS.map((swatch) => (
              <button
                key={swatch}
                type="button"
                aria-label={`Select color ${swatch}`}
                onClick={() => setColor(swatch)}
                style={{
                  width: 28,
                  height: 28,
                  borderRadius: 999,
                  background: swatch,
                  border: color === swatch ? '2px solid #ffffff' : '1px solid rgba(255,255,255,0.25)',
                  cursor: 'pointer',
                }}
              />
            ))}
            <label className="mc-field" style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <span>Stroke</span>
              <input
                className="mc-input"
                type="number"
                min={1}
                max={12}
                value={strokeWidth}
                onChange={(e) => setStrokeWidth(Math.max(1, Math.min(12, Number(e.target.value) || 2)))}
                style={{ width: 64 }}
              />
            </label>
            {tool === 'text-pin' && (
              <label className="mc-field" style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <span>Pin label</span>
                <input
                  className="mc-input"
                  value={pinLabel}
                  onChange={(e) => setPinLabel(e.target.value)}
                  placeholder="Callout text"
                  style={{ width: 140 }}
                />
              </label>
            )}
            <button
              type="button"
              className="mc-btn mc-btn-sm"
              aria-label="Zoom out canvas"
              onClick={() => adjustScale(-0.25)}
            >
              <ZoomOut size={13} aria-hidden="true" />
            </button>
            <span className="mc-badge">{Math.round(canvasScale * 100)}%</span>
            <button
              type="button"
              className="mc-btn mc-btn-sm"
              aria-label="Zoom in canvas"
              onClick={() => adjustScale(0.25)}
            >
              <ZoomIn size={13} aria-hidden="true" />
            </button>
          </div>

          <div
            style={{
              overflow: 'auto',
              borderRadius: 10,
              border: '1px solid var(--line-strong)',
              background: '#0f172a',
              maxHeight: 320,
            }}
          >
            <canvas
              ref={canvasRef}
              width={CANVAS_WIDTH}
              height={CANVAS_HEIGHT}
              onPointerDown={onCanvasPointerDown}
              onPointerMove={onCanvasPointerMove}
              onPointerUp={finishCanvasStroke}
              onPointerCancel={cancelCanvasStroke}
              style={{
                display: 'block',
                width: `${Math.round(100 * canvasScale)}%`,
                maxWidth: 'none',
                height: 'auto',
                touchAction: 'none',
                cursor: tool === 'text-pin' ? 'cell' : 'crosshair',
              }}
            />
          </div>

          {exportNote && (
            <div className="mc-callout" data-tone="good">
              <strong>Canvas Export</strong>
              <span>{exportNote}</span>
            </div>
          )}
        </div>

        {/* Live Adaptive Audio/Video Quality Profile Inspector */}
        <div className="mc-form">
          <div className="mc-card-head">
            <span className="mc-card-title" style={{ fontSize: 13 }}>
              <Wifi size={14} aria-hidden="true" />
              Adaptive Media Quality Ladder
            </span>
            <span className="mc-badge" data-tone={mediaTone}>
              {lastTransition.profile.tier.toUpperCase()} · {lastTransition.status}
            </span>
          </div>

          <div className="mc-grid-stats">
            <div className="mc-stat">
              <span className="mc-stat-label">Audio Profile</span>
              <span className="mc-stat-value">
                {(lastTransition.profile.audioSampleRate / 1000).toFixed(0)} kHz ·{' '}
                {lastTransition.profile.audioBitrateKbps} kbps · {lastTransition.profile.chunkMs} ms
              </span>
            </div>
            <div className="mc-stat">
              <span className="mc-stat-label">Video Profile</span>
              <span className="mc-stat-value">
                {lastTransition.profile.videoEnabled
                  ? `${lastTransition.profile.videoWidth}×${lastTransition.profile.videoHeight} @ ${lastTransition.profile.videoFps} fps`
                  : 'Disabled (Audio-Only)'}
              </span>
            </div>
          </div>

          <div className="mc-grid-stats">
            <label className="mc-field">
              <span>Link Type</span>
              <select
                className="mc-input"
                value={telemetry.effectiveType ?? '4g'}
                onChange={(e) =>
                  setTelemetry((prev) => ({
                    ...prev,
                    effectiveType: e.target.value as EffectiveConnectionType,
                  }))
                }
              >
                <option value="4g">4g</option>
                <option value="3g">3g</option>
                <option value="2g">2g</option>
                <option value="slow-2g">slow-2g</option>
              </select>
            </label>
            <label className="mc-field">
              <span>Downlink (Mbps)</span>
              <input
                className="mc-input"
                type="number"
                step="0.5"
                min="0"
                value={telemetry.downlinkMbps ?? 10}
                onChange={(e) =>
                  setTelemetry((prev) => ({
                    ...prev,
                    downlinkMbps: Number(e.target.value) || 0,
                  }))
                }
              />
            </label>
            <label className="mc-field">
              <span>RTT (ms)</span>
              <input
                className="mc-input"
                type="number"
                min="0"
                value={telemetry.rttMs ?? 50}
                onChange={(e) =>
                  setTelemetry((prev) => ({
                    ...prev,
                    rttMs: Number(e.target.value) || 0,
                  }))
                }
              />
            </label>
            <label className="mc-field">
              <span>Packet Loss (%)</span>
              <input
                className="mc-input"
                type="number"
                step="0.5"
                min="0"
                max="100"
                value={telemetry.packetLossPct ?? 0}
                onChange={(e) =>
                  setTelemetry((prev) => ({
                    ...prev,
                    packetLossPct: Number(e.target.value) || 0,
                  }))
                }
              />
            </label>
            <label className="mc-field">
              <span>Quality Override</span>
              <select
                className="mc-input"
                value={manualTier}
                onChange={(e) => handleManualTierChange(e.target.value as AdaptiveMediaTier | 'auto')}
              >
                <option value="auto">Auto (Hysteresis)</option>
                {ADAPTIVE_MEDIA_LADDER.map((tier) => (
                  <option key={tier} value={tier}>
                    {tier}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="mc-actions">
            <label className="mc-badge" style={{ cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={Boolean(telemetry.saveData)}
                onChange={(e) =>
                  setTelemetry((prev) => ({ ...prev, saveData: e.target.checked }))
                }
              />
              Save-Data
            </label>
            <button
              type="button"
              className="mc-btn mc-btn-primary"
              onClick={() => sampleAdaptiveMedia()}
            >
              <RefreshCw size={14} aria-hidden="true" />
              Apply Telemetry Sample
            </button>
            <button
              type="button"
              className="mc-btn"
              onClick={() => {
                const live = readBrowserNetworkTelemetry();
                setTelemetry(live);
                sampleAdaptiveMedia(live);
              }}
            >
              Read Browser Network
            </button>
          </div>

          <div className="mc-callout">
            <strong>{lastTransition.profile.label}</strong>
            <span>
              {lastTransition.profile.reason}
              {lastTransition.pendingSamples > 0
                ? ` · Hysteresis ${lastTransition.pendingSamples}/${lastTransition.requiredSamples} toward ${lastTransition.targetTier}`
                : ''}
            </span>
          </div>
        </div>
      </article>

      {/* Draggable Floating Mini-Window Overlay */}
      {floatingOpen && (
        <aside
          role="dialog"
          aria-label="Floating U1 Workspace Mini-Window"
          style={{
            position: 'fixed',
            left: floatingPos.x,
            top: floatingPos.y,
            width: 340,
            zIndex: 9999,
            borderRadius: 14,
            border: '1px solid var(--line-strong)',
            background: 'var(--panel-raised)',
            boxShadow: '0 20px 48px rgba(0, 0, 0, 0.42)',
            overflow: 'hidden',
          }}
        >
          <div
            onPointerDown={onDragHeaderDown}
            onPointerMove={onDragHeaderMove}
            onPointerUp={onDragHeaderUp}
            onPointerCancel={onDragHeaderUp}
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
              padding: '10px 12px',
              borderBottom: floatingMinimized ? 'none' : '1px solid var(--line)',
              cursor: 'grab',
              userSelect: 'none',
              touchAction: 'none',
              background: 'var(--well)',
            }}
          >
            <div className="mc-card-title" style={{ fontSize: 13 }}>
              <GripHorizontal size={15} aria-hidden="true" />
              <span>U1 Floating Mini-Window</span>
            </div>
            <div style={{ display: 'flex', gap: 6 }}>
              <button
                type="button"
                className="mc-btn mc-btn-sm"
                aria-label={floatingMinimized ? 'Expand floating window' : 'Minimize floating window'}
                onClick={() => setFloatingMinimized((m) => !m)}
              >
                {floatingMinimized ? <Maximize2 size={12} /> : <Minimize2 size={12} />}
              </button>
              <button
                type="button"
                className="mc-btn mc-btn-sm"
                aria-label="Close floating window"
                onClick={() => setFloatingOpen(false)}
              >
                <X size={12} />
              </button>
            </div>
          </div>

          {!floatingMinimized && (
            <div style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div className="mc-card-head">
                <span className="mc-badge" data-tone="accent">
                  Mode: {sessionState.activeMode}
                </span>
                <span className="mc-badge" data-tone={mediaTone}>
                  Media: {lastTransition.profile.tier}
                </span>
              </div>

              <label className="mc-field">
                <span>Quick Synced Note</span>
                <input
                  className="mc-input"
                  value={sessionState.draftPreview}
                  onChange={(e) => handleDraftChange(e.target.value)}
                  placeholder="Synced across all open windows…"
                />
              </label>

              <div className="mc-actions">
                {(['chat', 'voice', 'canvas', 'mission'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    className={`mc-btn mc-btn-sm ${sessionState.activeMode === m ? 'mc-btn-primary' : ''}`}
                    onClick={() => handleModeChange(m)}
                  >
                    {m}
                  </button>
                ))}
              </div>

              <div className="mc-hint">
                Connected windows: {openWindowsList.length || 1} · Annotations: {annotations.length}{' '}
                · Audio: {lastTransition.profile.audioBitrateKbps} kbps
              </div>
            </div>
          )}
        </aside>
      )}
    </>
  );
}
