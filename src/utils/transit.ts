import { BusRoute, BusRuntimeState, OccupancyLevel, ScheduleDirection, StopPoint } from '../types/transit';

export function getOrderedStops(route: BusRoute, direction: ScheduleDirection): StopPoint[] {
  return direction === 'morning' ? route.stops : [...route.stops].reverse();
}

export function getSegmentDistanceKm(
  stops: StopPoint[],
  fromIdx: number,
  toIdx: number
): number {
  const a = stops[Math.max(0, Math.min(stops.length - 1, fromIdx))];
  const b = stops[Math.max(0, Math.min(stops.length - 1, toIdx))];
  return Math.max(0.4, Math.abs(b.distanceFromStartKm - a.distanceFromStartKm));
}

export function getRemainingDistanceToStopKm(
  route: BusRoute,
  state: BusRuntimeState,
  targetStopIndex: number
): number {
  const stops = getOrderedStops(route, state.direction);
  if (targetStopIndex <= state.currentStopIndex) {
    return 0;
  }
  const currentSegDist = getSegmentDistanceKm(stops, state.currentStopIndex, state.currentStopIndex + 1);
  let remaining = currentSegDist * (1 - state.segmentProgress);
  for (let i = state.currentStopIndex + 1; i < targetStopIndex; i++) {
    remaining += getSegmentDistanceKm(stops, i, i + 1);
  }
  return Math.max(0, remaining);
}

export function getEtaMinutesToStop(
  route: BusRoute,
  state: BusRuntimeState,
  targetStopIndex: number
): number {
  if (!state.tripActive && state.status === 'Parked at Campus') {
    return 0;
  }
  if (targetStopIndex <= state.currentStopIndex) {
    return 0;
  }
  const distKm = getRemainingDistanceToStopKm(route, state, targetStopIndex);
  const effectiveSpeed =
    state.status === 'Breakdown'
      ? 12
      : Math.max(16, state.speedKmh > 5 ? state.speedKmh : route.avgSpeedKmh * 0.78);
  const stopsRemaining = Math.max(0, targetStopIndex - state.currentStopIndex - 1);
  const travelMins = (distKm / effectiveSpeed) * 60;
  const dwellMins = stopsRemaining * 0.7;
  return Math.max(1, Math.round(travelMins + dwellMins + state.delayMinutes));
}

export function getOccupancyLevel(passengers: number, capacity: number): OccupancyLevel {
  const ratio = passengers / Math.max(1, capacity);
  if (ratio >= 0.85) return 'Full';
  if (ratio >= 0.45) return 'Moderate';
  return 'Low';
}

export function getScheduledTime(stop: StopPoint, direction: ScheduleDirection): string {
  return direction === 'morning' ? stop.morningTime : stop.eveningTime;
}

export function formatRelativeTime(timestamp: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  if (diffSec < 60) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  return `${diffHr}h ago`;
}

/**
 * Generates a smooth rounded SVG path connecting stop points using
 * quadratic Bezier corners so it looks like a crisp transit schematic.
 */
export function buildRoundedRoutePath(stops: StopPoint[], radius = 26): string {
  if (stops.length === 0) return '';
  if (stops.length === 1) return `M ${stops[0].x} ${stops[0].y}`;
  if (stops.length === 2) return `M ${stops[0].x} ${stops[0].y} L ${stops[1].x} ${stops[1].y}`;

  let d = `M ${stops[0].x} ${stops[0].y}`;

  for (let i = 1; i < stops.length - 1; i++) {
    const prev = stops[i - 1];
    const curr = stops[i];
    const next = stops[i + 1];

    const v1x = prev.x - curr.x;
    const v1y = prev.y - curr.y;
    const len1 = Math.hypot(v1x, v1y);

    const v2x = next.x - curr.x;
    const v2y = next.y - curr.y;
    const len2 = Math.hypot(v2x, v2y);

    const r = Math.min(radius, len1 * 0.4, len2 * 0.4);
    const p1x = curr.x + (v1x / len1) * r;
    const p1y = curr.y + (v1y / len1) * r;
    const p2x = curr.x + (v2x / len2) * r;
    const p2y = curr.y + (v2y / len2) * r;

    d += ` L ${p1x.toFixed(1)} ${p1y.toFixed(1)} Q ${curr.x} ${curr.y} ${p2x.toFixed(1)} ${p2y.toFixed(1)}`;
  }

  const last = stops[stops.length - 1];
  d += ` L ${last.x} ${last.y}`;
  return d;
}

/** Computes exact point + heading tangent along a quadratic-rounded route polyline. */
export function interpolateBusPosition(
  stops: StopPoint[],
  fromIdx: number,
  progress: number
): { x: number; y: number; heading: number } {
  const safeFrom = Math.max(0, Math.min(stops.length - 1, fromIdx));
  const safeTo = Math.min(stops.length - 1, safeFrom + 1);
  const a = stops[safeFrom];
  const b = stops[safeTo];
  const t = Math.max(0, Math.min(1, progress));
  const x = a.x + (b.x - a.x) * t;
  const y = a.y + (b.y - a.y) * t;
  const heading = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
  return { x, y, heading };
}

export function getStatusColorClasses(status: BusRuntimeState['status']): {
  text: string;
  bg: string;
  dot: string;
} {
  switch (status) {
    case 'On Time':
      return {
        text: 'text-emerald-700 dark:text-emerald-400',
        bg: 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200/80 dark:border-emerald-800/60',
        dot: 'bg-emerald-500',
      };
    case 'Approaching':
      return {
        text: 'text-blue-700 dark:text-blue-400',
        bg: 'bg-blue-50 dark:bg-blue-950/50 border-blue-200/80 dark:border-blue-800/60',
        dot: 'bg-blue-500',
      };
    case 'Delayed':
      return {
        text: 'text-amber-700 dark:text-amber-400',
        bg: 'bg-amber-50 dark:bg-amber-950/50 border-amber-200/80 dark:border-amber-800/60',
        dot: 'bg-amber-500',
      };
    case 'Breakdown':
      return {
        text: 'text-rose-700 dark:text-rose-400',
        bg: 'bg-rose-50 dark:bg-rose-950/50 border-rose-200/80 dark:border-rose-800/60',
        dot: 'bg-rose-500',
      };
    case 'Parked at Campus':
    default:
      return {
        text: 'text-slate-600 dark:text-slate-300',
        bg: 'bg-slate-100 dark:bg-slate-800/70 border-slate-200 dark:border-slate-700',
        dot: 'bg-slate-400',
      };
  }
}

export function getOccupancyColorClasses(level: OccupancyLevel): string {
  switch (level) {
    case 'Low':
      return 'text-emerald-700 dark:text-emerald-400';
    case 'Moderate':
      return 'text-amber-700 dark:text-amber-400';
    case 'Full':
      return 'text-rose-700 dark:text-rose-400';
  }
}
