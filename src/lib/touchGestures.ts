/**
 * Pure Pointer/Touch Gesture Math, Recognizer & Accessibility Target Checks (U1-0330).
 *
 * Covers edge-swipe-right (open sidebar), swipe-left (close sidebar),
 * vertical pull/drag thresholds, pinch-to-zoom clamping (0.5x–3.0x),
 * and WCAG 2.2 / Apple HIG 44x44px minimum touch target validation.
 */

export interface Point2D {
  x: number;
  y: number;
}

export type SwipeGestureKind =
  | 'edge-swipe-right'
  | 'swipe-right'
  | 'swipe-left'
  | 'pull-down'
  | 'pull-up'
  | 'none';

export type SwipeAction =
  | 'open-sidebar'
  | 'close-sidebar'
  | 'pull-refresh'
  | 'dismiss-sheet'
  | 'none';

export interface SwipeSample {
  startX: number;
  startY: number;
  endX: number;
  endY: number;
  durationMs: number;
  pointerType?: string;
}

export interface SwipeConfig {
  minDistancePx?: number;
  edgeZonePx?: number;
  pullThresholdPx?: number;
  maxDurationMs?: number;
  minVelocityPxPerMs?: number;
  axisLockRatio?: number;
}

export interface SwipeResult {
  gesture: SwipeGestureKind;
  action: SwipeAction;
  dx: number;
  dy: number;
  distance: number;
  velocityPxPerMs: number;
  fromLeftEdge: boolean;
}

export interface PinchSample {
  initialPoints: readonly [Point2D, Point2D];
  currentPoints: readonly [Point2D, Point2D];
  baseScale?: number;
}

export interface PinchConfig {
  minScale?: number;
  maxScale?: number;
}

export interface PinchResult {
  scale: number;
  rawScale: number;
  deltaScale: number;
  initialDistance: number;
  currentDistance: number;
  clamped: boolean;
  midpoint: Point2D;
}

export interface TouchTargetRect {
  width: number;
  height: number;
}

export interface TouchTargetCheckResult {
  accessible: boolean;
  width: number;
  height: number;
  minSizePx: number;
  deficitWidth: number;
  deficitHeight: number;
  recommendation: string;
}

export interface TouchPointerInput {
  pointerId: number;
  x: number;
  y: number;
  timestamp: number;
  pointerType?: string;
}

export interface TouchGestureCallbacks {
  onSwipe?: (result: SwipeResult) => void;
  onOpenSidebar?: (result: SwipeResult) => void;
  onCloseSidebar?: (result: SwipeResult) => void;
  onPullDown?: (result: SwipeResult) => void;
  onPullUp?: (result: SwipeResult) => void;
  onPinch?: (result: PinchResult) => void;
}

export interface TouchGestureControllerConfig extends SwipeConfig, PinchConfig {
  initialScale?: number;
}

export interface TouchGestureControllerState {
  activePointerCount: number;
  scale: number;
  lastSwipe: SwipeResult | null;
  lastPinch: PinchResult | null;
}

export interface TouchGestureController {
  onPointerDown(input: TouchPointerInput): void;
  onPointerMove(input: TouchPointerInput): PinchResult | null;
  onPointerUp(input: TouchPointerInput): SwipeResult | null;
  onPointerCancel(pointerId: number): void;
  setScale(scale: number): number;
  reset(): void;
  getState(): TouchGestureControllerState;
}

export const MIN_TOUCH_TARGET_PX = 44;
export const DEFAULT_MIN_PINCH_SCALE = 0.5;
export const DEFAULT_MAX_PINCH_SCALE = 3.0;

const DEFAULT_SWIPE_CONFIG: Required<SwipeConfig> = {
  minDistancePx: 48,
  edgeZonePx: 32,
  pullThresholdPx: 64,
  maxDurationMs: 650,
  minVelocityPxPerMs: 0.15,
  axisLockRatio: 1.35,
};

export function pointDistance(a: Point2D, b: Point2D): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

export function clampScale(
  value: number,
  minScale = DEFAULT_MIN_PINCH_SCALE,
  maxScale = DEFAULT_MAX_PINCH_SCALE,
): number {
  if (!Number.isFinite(value)) return minScale;
  return Math.min(maxScale, Math.max(minScale, value));
}

/**
 * Classifies a pointer/touch drag vector into a semantic swipe or pull gesture.
 */
export function classifySwipeGesture(
  sample: SwipeSample,
  config: SwipeConfig = {},
): SwipeResult {
  const cfg = { ...DEFAULT_SWIPE_CONFIG, ...config };
  const dx = sample.endX - sample.startX;
  const dy = sample.endY - sample.startY;
  const absX = Math.abs(dx);
  const absY = Math.abs(dy);
  const distance = Math.hypot(dx, dy);
  const safeDuration = Math.max(1, sample.durationMs);
  const velocityPxPerMs = distance / safeDuration;
  const fromLeftEdge = sample.startX >= 0 && sample.startX <= cfg.edgeZonePx;

  const base: SwipeResult = {
    gesture: 'none',
    action: 'none',
    dx,
    dy,
    distance,
    velocityPxPerMs,
    fromLeftEdge,
  };

  if (!Number.isFinite(distance) || sample.durationMs < 0 || sample.durationMs > cfg.maxDurationMs) {
    return base;
  }

  if (velocityPxPerMs < cfg.minVelocityPxPerMs) {
    return base;
  }

  // Horizontal gesture check (axis-locked)
  if (absX >= cfg.minDistancePx && absX >= absY * cfg.axisLockRatio) {
    if (dx > 0) {
      if (fromLeftEdge) {
        return { ...base, gesture: 'edge-swipe-right', action: 'open-sidebar' };
      }
      return { ...base, gesture: 'swipe-right', action: 'none' };
    }
    return { ...base, gesture: 'swipe-left', action: 'close-sidebar' };
  }

  // Vertical pull/drag check (axis-locked)
  if (absY >= cfg.pullThresholdPx && absY >= absX * cfg.axisLockRatio) {
    if (dy > 0) {
      return { ...base, gesture: 'pull-down', action: 'pull-refresh' };
    }
    return { ...base, gesture: 'pull-up', action: 'dismiss-sheet' };
  }

  return base;
}

/**
 * Computes clamped pinch-to-zoom scale (default 0.5x–3.0x) and gesture midpoint.
 */
export function computePinchScale(
  sample: PinchSample,
  config: PinchConfig = {},
): PinchResult {
  const minScale = config.minScale ?? DEFAULT_MIN_PINCH_SCALE;
  const maxScale = config.maxScale ?? DEFAULT_MAX_PINCH_SCALE;
  const baseScale = clampScale(sample.baseScale ?? 1, minScale, maxScale);

  const initialDistance = pointDistance(sample.initialPoints[0], sample.initialPoints[1]);
  const currentDistance = pointDistance(sample.currentPoints[0], sample.currentPoints[1]);
  const midpoint: Point2D = {
    x: (sample.currentPoints[0].x + sample.currentPoints[1].x) / 2,
    y: (sample.currentPoints[0].y + sample.currentPoints[1].y) / 2,
  };

  if (!Number.isFinite(initialDistance) || initialDistance <= 0) {
    return {
      scale: baseScale,
      rawScale: baseScale,
      deltaScale: 0,
      initialDistance: 0,
      currentDistance: Number.isFinite(currentDistance) ? currentDistance : 0,
      clamped: false,
      midpoint,
    };
  }

  const rawScale = baseScale * (currentDistance / initialDistance);
  const scale = clampScale(rawScale, minScale, maxScale);
  const roundedScale = Math.round(scale * 1000) / 1000;

  return {
    scale: roundedScale,
    rawScale,
    deltaScale: Math.round((roundedScale - baseScale) * 1000) / 1000,
    initialDistance,
    currentDistance,
    clamped: scale !== rawScale,
    midpoint,
  };
}

/**
 * Validates WCAG 2.2 / Apple HIG 44x44px minimum touch target dimensions.
 */
export function isAccessibleTouchTarget(
  rect: TouchTargetRect,
  minSizePx = MIN_TOUCH_TARGET_PX,
): TouchTargetCheckResult {
  const width = Number.isFinite(rect.width) ? Math.max(0, rect.width) : 0;
  const height = Number.isFinite(rect.height) ? Math.max(0, rect.height) : 0;
  const targetMin = Number.isFinite(minSizePx) && minSizePx > 0 ? minSizePx : MIN_TOUCH_TARGET_PX;

  const deficitWidth = Math.max(0, targetMin - width);
  const deficitHeight = Math.max(0, targetMin - height);
  const accessible =
    Number.isFinite(rect.width) &&
    Number.isFinite(rect.height) &&
    rect.width >= targetMin &&
    rect.height >= targetMin;

  const recommendation = accessible
    ? `Meets ${targetMin}x${targetMin}px touch target guideline.`
    : `Increase hit area by ${Math.ceil(deficitWidth)}px width and ${Math.ceil(deficitHeight)}px height to reach ${targetMin}x${targetMin}px.`;

  return {
    accessible,
    width,
    height,
    minSizePx: targetMin,
    deficitWidth,
    deficitHeight,
    recommendation,
  };
}

/**
 * Adapter for DOM PointerEvent objects into TouchPointerInput.
 */
export function fromDomPointerEvent(
  event: Pick<PointerEvent, 'pointerId' | 'clientX' | 'clientY' | 'timeStamp' | 'pointerType'>,
): TouchPointerInput {
  return {
    pointerId: event.pointerId,
    x: event.clientX,
    y: event.clientY,
    timestamp: event.timeStamp || Date.now(),
    pointerType: event.pointerType,
  };
}

interface TrackedPointer {
  pointerId: number;
  startX: number;
  startY: number;
  x: number;
  y: number;
  startTime: number;
  pointerType?: string;
}

/**
 * Stateful, DOM-agnostic pointer/touch gesture controller handling single-pointer
 * swipes/pulls and dual-pointer pinch-to-zoom.
 */
export function createTouchGestureController(
  callbacks: TouchGestureCallbacks = {},
  config: TouchGestureControllerConfig = {},
): TouchGestureController {
  const minScale = config.minScale ?? DEFAULT_MIN_PINCH_SCALE;
  const maxScale = config.maxScale ?? DEFAULT_MAX_PINCH_SCALE;

  const pointers = new Map<number, TrackedPointer>();
  let currentScale = clampScale(config.initialScale ?? 1, minScale, maxScale);
  let pinchAnchor: {
    ids: [number, number];
    initialPoints: [Point2D, Point2D];
    baseScale: number;
  } | null = null;
  let hadMultiTouch = false;
  let lastSwipe: SwipeResult | null = null;
  let lastPinch: PinchResult | null = null;

  const syncPinchAnchor = () => {
    if (pointers.size === 2) {
      const [a, b] = Array.from(pointers.values());
      pinchAnchor = {
        ids: [a.pointerId, b.pointerId],
        initialPoints: [
          { x: a.x, y: a.y },
          { x: b.x, y: b.y },
        ],
        baseScale: currentScale,
      };
      hadMultiTouch = true;
    } else if (pointers.size < 2) {
      pinchAnchor = null;
    }
  };

  return {
    onPointerDown(input: TouchPointerInput): void {
      if (pointers.size === 0) {
        hadMultiTouch = false;
      }
      pointers.set(input.pointerId, {
        pointerId: input.pointerId,
        startX: input.x,
        startY: input.y,
        x: input.x,
        y: input.y,
        startTime: input.timestamp,
        pointerType: input.pointerType,
      });
      syncPinchAnchor();
    },

    onPointerMove(input: TouchPointerInput): PinchResult | null {
      const tracked = pointers.get(input.pointerId);
      if (!tracked) return null;
      tracked.x = input.x;
      tracked.y = input.y;

      if (pinchAnchor && pointers.size >= 2) {
        const p1 = pointers.get(pinchAnchor.ids[0]);
        const p2 = pointers.get(pinchAnchor.ids[1]);
        if (p1 && p2) {
          const result = computePinchScale(
            {
              initialPoints: pinchAnchor.initialPoints,
              currentPoints: [
                { x: p1.x, y: p1.y },
                { x: p2.x, y: p2.y },
              ],
              baseScale: pinchAnchor.baseScale,
            },
            { minScale, maxScale },
          );
          currentScale = result.scale;
          lastPinch = result;
          callbacks.onPinch?.(result);
          return result;
        }
      }
      return null;
    },

    onPointerUp(input: TouchPointerInput): SwipeResult | null {
      const tracked = pointers.get(input.pointerId);
      pointers.delete(input.pointerId);

      if (pointers.size < 2) {
        pinchAnchor = null;
      }

      if (!tracked || hadMultiTouch) {
        if (pointers.size === 0) {
          hadMultiTouch = false;
        }
        return null;
      }

      const result = classifySwipeGesture(
        {
          startX: tracked.startX,
          startY: tracked.startY,
          endX: input.x,
          endY: input.y,
          durationMs: Math.max(0, input.timestamp - tracked.startTime),
          pointerType: tracked.pointerType ?? input.pointerType,
        },
        config,
      );

      if (result.gesture !== 'none') {
        lastSwipe = result;
        callbacks.onSwipe?.(result);
        if (result.action === 'open-sidebar') {
          callbacks.onOpenSidebar?.(result);
        } else if (result.action === 'close-sidebar') {
          callbacks.onCloseSidebar?.(result);
        } else if (result.gesture === 'pull-down') {
          callbacks.onPullDown?.(result);
        } else if (result.gesture === 'pull-up') {
          callbacks.onPullUp?.(result);
        }
      }
      return result;
    },

    onPointerCancel(pointerId: number): void {
      pointers.delete(pointerId);
      if (pointers.size < 2) {
        pinchAnchor = null;
      }
      if (pointers.size === 0) {
        hadMultiTouch = false;
      }
    },

    setScale(scale: number): number {
      currentScale = clampScale(scale, minScale, maxScale);
      return currentScale;
    },

    reset(): void {
      pointers.clear();
      pinchAnchor = null;
      hadMultiTouch = false;
      currentScale = clampScale(config.initialScale ?? 1, minScale, maxScale);
      lastSwipe = null;
      lastPinch = null;
    },

    getState(): TouchGestureControllerState {
      return {
        activePointerCount: pointers.size,
        scale: currentScale,
        lastSwipe,
        lastPinch,
      };
    },
  };
}
