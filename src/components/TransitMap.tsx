import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Crosshair,
  Eye,
  EyeOff,
  Maximize2,
  Minus,
  Plus,
} from 'lucide-react';
import { CAMPUS_COORDS, MAP_HEIGHT, MAP_WIDTH } from '../data/routes';
import {
  BusRoute,
  BusRuntimeState,
  ScheduleDirection,
  StopPoint,
  StopSubscription,
} from '../types/transit';
import {
  buildRoundedRoutePath,
  getEtaMinutesToStop,
  getOrderedStops,
} from '../utils/transit';

interface TransitMapProps {
  routes: BusRoute[];
  busStates: Record<string, BusRuntimeState>;
  selectedRouteId: string;
  onSelectRoute: (routeId: string) => void;
  onSelectStop?: (routeId: string, stopId: string) => void;
  showAllRoutes: boolean;
  onToggleShowAllRoutes: () => void;
  direction: ScheduleDirection;
  subscription: StopSubscription | null;
  darkMode: boolean;
  focusTrigger: number;
  selectedStopId?: string | null;
  compact?: boolean;
}

function getLabelAnchorAndOffset(pos: StopPoint['labelPosition']): {
  dx: number;
  dy: number;
  anchor: 'start' | 'middle' | 'end';
} {
  switch (pos) {
    case 'top':
      return { dx: 0, dy: -13, anchor: 'middle' };
    case 'bottom':
      return { dx: 0, dy: 19, anchor: 'middle' };
    case 'left':
      return { dx: -13, dy: 4, anchor: 'end' };
    case 'right':
      return { dx: 13, dy: 4, anchor: 'start' };
    case 'top-left':
      return { dx: -11, dy: -12, anchor: 'end' };
    case 'top-right':
      return { dx: 11, dy: -12, anchor: 'start' };
    case 'bottom-left':
      return { dx: -11, dy: 17, anchor: 'end' };
    case 'bottom-right':
    default:
      return { dx: 11, dy: 17, anchor: 'start' };
  }
}

export const TransitMap: React.FC<TransitMapProps> = ({
  routes,
  busStates,
  selectedRouteId,
  onSelectRoute,
  onSelectStop,
  showAllRoutes,
  onToggleShowAllRoutes,
  direction,
  subscription,
  darkMode,
  focusTrigger,
  selectedStopId,
  compact = false,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(1.0);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const dragStartRef = useRef<{ x: number; y: number; panX: number; panY: number } | null>(null);
  const cameraAnimRef = useRef<number | null>(null);
  const cameraStateRef = useRef({ zoom: 1.0, x: 0, y: 0 });
  const [hoveredStop, setHoveredStop] = useState<{ route: BusRoute; stop: StopPoint; idx: number } | null>(null);

  cameraStateRef.current = { zoom, x: pan.x, y: pan.y };

  const animateCameraTo = useCallback((targetZoom: number, targetX: number, targetY: number) => {
    if (cameraAnimRef.current !== null) {
      cancelAnimationFrame(cameraAnimRef.current);
      cameraAnimRef.current = null;
    }
    const startZoom = cameraStateRef.current.zoom;
    const startX = cameraStateRef.current.x;
    const startY = cameraStateRef.current.y;
    const startTime = performance.now();
    const duration = 420;

    const step = (now: number) => {
      const t = Math.min(1, (now - startTime) / duration);
      // easeOutExpo
      const ease = t === 1 ? 1 : 1 - Math.pow(2, -10 * t);
      setZoom(Number((startZoom + (targetZoom - startZoom) * ease).toFixed(3)));
      setPan({
        x: startX + (targetX - startX) * ease,
        y: startY + (targetY - startY) * ease,
      });
      if (t < 1) {
        cameraAnimRef.current = requestAnimationFrame(step);
      } else {
        cameraAnimRef.current = null;
      }
    };
    cameraAnimRef.current = requestAnimationFrame(step);
  }, []);

  useEffect(() => {
    return () => {
      if (cameraAnimRef.current !== null) {
        cancelAnimationFrame(cameraAnimRef.current);
      }
    };
  }, []);

  const selectedRoute = useMemo(
    () => routes.find((r) => r.id === selectedRouteId) ?? routes[0],
    [routes, selectedRouteId]
  );

  // Build static rounded paths for each route
  const routePaths = useMemo(() => {
    const map: Record<string, string> = {};
    for (const r of routes) {
      map[r.id] = buildRoundedRoutePath(r.stops, 28);
    }
    return map;
  }, [routes]);

  // Center map on the currently selected bus smoothly
  const centerOnSelectedBus = useCallback(() => {
    const bus = busStates[selectedRouteId];
    if (!bus) return;
    const targetZoom = 1.52;
    const dx = MAP_WIDTH / 2 - bus.x;
    const dy = MAP_HEIGHT / 2 - bus.y;
    animateCameraTo(targetZoom, dx * 0.9, dy * 0.9);
  }, [busStates, selectedRouteId, animateCameraTo]);

  const resetView = useCallback(() => {
    animateCameraTo(1.0, 0, 0);
  }, [animateCameraTo]);

  // Respond to external center-on-bus triggers
  const lastFocusRef = useRef(focusTrigger);
  useEffect(() => {
    if (focusTrigger !== lastFocusRef.current) {
      lastFocusRef.current = focusTrigger;
      centerOnSelectedBus();
    }
  }, [focusTrigger, centerOnSelectedBus]);

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const target = e.target as Element;
    if (target.closest('[data-interactive="true"]')) return;
    if (cameraAnimRef.current !== null) {
      cancelAnimationFrame(cameraAnimRef.current);
      cameraAnimRef.current = null;
    }
    setDragging(true);
    dragStartRef.current = { x: e.clientX, y: e.clientY, panX: pan.x, panY: pan.y };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!dragging || !dragStartRef.current || !containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    const scaleX = MAP_WIDTH / Math.max(1, rect.width);
    const scaleY = MAP_HEIGHT / Math.max(1, rect.height);
    const scale = Math.max(scaleX, scaleY) / zoom;
    const dx = (e.clientX - dragStartRef.current.x) * scale;
    const dy = (e.clientY - dragStartRef.current.y) * scale;
    setPan({
      x: Math.max(-440, Math.min(440, dragStartRef.current.panX + dx)),
      y: Math.max(-320, Math.min(320, dragStartRef.current.panY + dy)),
    });
  };

  const handlePointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    if (dragging) {
      setDragging(false);
      dragStartRef.current = null;
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore release errors
      }
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (cameraAnimRef.current !== null) {
      cancelAnimationFrame(cameraAnimRef.current);
      cameraAnimRef.current = null;
    }
    const factor = e.deltaY < 0 ? 1.12 : 0.89;
    setZoom((prev) => Math.max(0.85, Math.min(2.6, Number((prev * factor).toFixed(2)))));
  };

  // Dynamic viewBox based on zoom & pan
  const vbWidth = MAP_WIDTH / zoom;
  const vbHeight = MAP_HEIGHT / zoom;
  const vbX = (MAP_WIDTH - vbWidth) / 2 - pan.x;
  const vbY = (MAP_HEIGHT - vbHeight) / 2 - pan.y;

  // Color tokens for light vs dark schematic map
  const colors = darkMode
    ? {
        bg: '#0D1526',
        block: '#131E34',
        roadMinor: '#1B2842',
        roadMajor: '#243452',
        park: '#102A26',
        parkStroke: '#1A443D',
        water: '#0F253D',
        waterEdge: '#1B3A5C',
        campusBg: '#16243D',
        campusBorder: '#3B5884',
        building: '#223556',
        casing: '#0D1526',
        label: '#E2E8F0',
        labelMuted: '#94A3B8',
        labelHalo: '#0D1526',
        district: '#3D5275',
      }
    : {
        bg: '#EEF2F6',
        block: '#E7ECF2',
        roadMinor: '#FFFFFF',
        roadMajor: '#FFFFFF',
        park: '#DDF2E5',
        parkStroke: '#C1E6CF',
        water: '#CFE5F8',
        waterEdge: '#B8D6F0',
        campusBg: '#E6EEF9',
        campusBorder: '#93B4DC',
        building: '#CBD9EC',
        casing: '#EEF2F6',
        label: '#0F172A',
        labelMuted: '#64748B',
        labelHalo: '#FFFFFF',
        district: '#94A3B8',
      };

  const orderedSelectedStops = getOrderedStops(selectedRoute, direction);

  return (
    <div
      ref={containerRef}
      onWheel={handleWheel}
      className={`relative w-full h-full overflow-hidden select-none ${
        darkMode ? 'bg-[#0D1526]' : 'bg-[#EEF2F6]'
      }`}
    >
      <svg
        viewBox={`${vbX.toFixed(1)} ${vbY.toFixed(1)} ${vbWidth.toFixed(1)} ${vbHeight.toFixed(1)}`}
        preserveAspectRatio="xMidYMid slice"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        className={`w-full h-full block touch-none ${dragging ? 'cursor-grabbing' : 'cursor-grab'}`}
        role="img"
        aria-label="Interactive college bus route map"
      >
        <defs>
          <filter id="route-glow" x="-15%" y="-15%" width="130%" height="130%">
            <feGaussianBlur stdDeviation="3.5" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
          <filter id="bus-shadow" x="-30%" y="-30%" width="160%" height="160%">
            <feDropShadow dx="0" dy="2" stdDeviation="2.5" floodColor="#0F172A" floodOpacity={darkMode ? '0.6' : '0.28'} />
          </filter>
        </defs>

        {/* Background city blocks grid */}
        <g aria-hidden="true">
          <rect x="-500" y="-400" width={MAP_WIDTH + 1000} height={MAP_HEIGHT + 800} fill={colors.bg} />

          {/* Madurai green hills / park zones */}
          <path
            d="M 55 465 Q 115 445 145 488 Q 140 532 76 528 Q 36 510 55 465 Z"
            fill={colors.park}
            stroke={colors.parkStroke}
            strokeWidth="1.2"
          />
          <path
            d="M 162 210 Q 222 195 258 238 Q 252 272 195 276 Q 146 255 162 210 Z"
            fill={colors.park}
            stroke={colors.parkStroke}
            strokeWidth="1.2"
          />
          <path
            d="M 852 465 Q 925 452 958 515 Q 942 575 868 565 Q 820 520 852 465 Z"
            fill={colors.park}
            stroke={colors.parkStroke}
            strokeWidth="1.2"
          />

          {/* Teppakulam Tank */}
          <rect
            x="728"
            y="336"
            width="38"
            height="34"
            rx="4"
            fill={colors.water}
            stroke={colors.waterEdge}
            strokeWidth="1.8"
          />

          {/* Vaigai River flowing west-to-east across Madurai */}
          <path
            d="M -120 228 C 80 218, 220 252, 360 246 C 485 240, 560 232, 680 262 C 795 292, 910 342, 1140 368"
            fill="none"
            stroke={colors.waterEdge}
            strokeWidth="24"
            strokeLinecap="round"
          />
          <path
            d="M -120 228 C 80 218, 220 252, 360 246 C 485 240, 560 232, 680 262 C 795 292, 910 342, 1140 368"
            fill="none"
            stroke={colors.water}
            strokeWidth="20"
            strokeLinecap="round"
          />

          {/* Schematic city roads (minor grid) */}
          {Array.from({ length: 13 }).map((_, idx) => {
            const x = -100 + idx * 100;
            return (
              <line
                key={`v-${x}`}
                x1={x}
                y1={-250}
                x2={x}
                y2={MAP_HEIGHT + 250}
                stroke={colors.roadMinor}
                strokeWidth="2"
                strokeOpacity={darkMode ? 0.55 : 0.72}
              />
            );
          })}
          {Array.from({ length: 10 }).map((_, idx) => {
            const y = -120 + idx * 95;
            return (
              <line
                key={`h-${y}`}
                x1={-250}
                y1={y}
                x2={MAP_WIDTH + 250}
                y2={y}
                stroke={colors.roadMinor}
                strokeWidth="2"
                strokeOpacity={darkMode ? 0.55 : 0.72}
              />
            );
          })}

          {/* Major Madurai arterial & Outer Ring Road */}
          <path
            d="M 20 570 Q 300 410 560 358 T 940 165"
            fill="none"
            stroke={colors.roadMajor}
            strokeWidth="5"
            strokeOpacity={darkMode ? 0.6 : 0.92}
          />
          <path
            d="M 380 -80 L 540 340 L 660 690"
            fill="none"
            stroke={colors.roadMajor}
            strokeWidth="5"
            strokeOpacity={darkMode ? 0.55 : 0.88}
          />
          <ellipse
            cx="530"
            cy="340"
            rx="320"
            ry="230"
            fill="none"
            stroke={colors.roadMajor}
            strokeWidth="4"
            strokeDasharray="10 8"
            strokeOpacity={darkMode ? 0.45 : 0.82}
          />

          {/* Subtle Madurai area labels */}
          <text x="64" y="592" fill={colors.district} fontSize="11" fontWeight="600" letterSpacing="1.8" opacity="0.65">
            THIRUNAGAR
          </text>
          <text x="176" y="114" fill={colors.district} fontSize="11" fontWeight="600" letterSpacing="1.8" opacity="0.65">
            ARAPPALAYAM
          </text>
          <text x="770" y="54" fill={colors.district} fontSize="11" fontWeight="600" letterSpacing="1.8" opacity="0.65">
            MATTUTHAVANI
          </text>
          <text x="530" y="624" fill={colors.district} fontSize="11" fontWeight="600" letterSpacing="1.8" opacity="0.65">
            AVANIYAPURAM
          </text>
          <text x="115" y="218" fill={darkMode ? '#4A729B' : '#5E92C2'} fontSize="10" fontWeight="600" letterSpacing="1.6" opacity="0.82">
            VAIGAI RIVER
          </text>
          <text x="786" y="346" fill={colors.district} fontSize="9.5" fontWeight="600" letterSpacing="1.2" opacity="0.65">
            RING RD
          </text>
        </g>

        {/* KLNCE Pottapalayam Campus Precinct */}
        <g aria-label="KLNCE College Campus Pottapalayam">
          <rect
            x={CAMPUS_COORDS.x - 56}
            y={CAMPUS_COORDS.y - 44}
            width="112"
            height="88"
            rx="16"
            fill={colors.campusBg}
            stroke={colors.campusBorder}
            strokeWidth="1.6"
            strokeDasharray="4 3"
          />
          {/* Campus building footprints */}
          <rect x={CAMPUS_COORDS.x - 42} y={CAMPUS_COORDS.y - 30} width="26" height="16" rx="3" fill={colors.building} />
          <rect x={CAMPUS_COORDS.x - 8} y={CAMPUS_COORDS.y - 32} width="32" height="14" rx="3" fill={colors.building} />
          <rect x={CAMPUS_COORDS.x - 40} y={CAMPUS_COORDS.y + 12} width="22" height="18" rx="3" fill={colors.building} />
          <rect x={CAMPUS_COORDS.x + 14} y={CAMPUS_COORDS.y + 14} width="28" height="16" rx="3" fill={colors.building} />
          <text
            x={CAMPUS_COORDS.x}
            y={CAMPUS_COORDS.y + 58}
            textAnchor="middle"
            fill={darkMode ? '#93C5FD' : '#1E40AF'}
            fontSize="10"
            fontWeight="700"
            letterSpacing="0.8"
          >
            KLNCE CAMPUS
          </text>
          <text
            x={CAMPUS_COORDS.x}
            y={CAMPUS_COORDS.y + 70}
            textAnchor="middle"
            fill={colors.labelMuted}
            fontSize="8.5"
            fontWeight="600"
          >
            Pottapalayam · 11 km
          </text>
        </g>

        {/* Route Polylines (underlay casing + colored route stroke) */}
        <g>
          {routes.map((route) => {
            const isSelected = route.id === selectedRouteId;
            const visibleOpacity = isSelected ? 1 : showAllRoutes ? 0.58 : 0.14;
            const pathD = routePaths[route.id];

            return (
              <g
                key={route.id}
                data-interactive="true"
                onClick={() => onSelectRoute(route.id)}
                className="cursor-pointer transition-opacity duration-200"
                style={{ opacity: visibleOpacity }}
              >
                {/* Wider invisible hit target */}
                <path d={pathD} fill="none" stroke="transparent" strokeWidth="22" strokeLinecap="round" strokeLinejoin="round" />
                {/* Contrasting casing */}
                <path
                  d={pathD}
                  fill="none"
                  stroke={colors.casing}
                  strokeWidth={isSelected ? 11.5 : 8}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                {/* Main transit line */}
                <path
                  d={pathD}
                  fill="none"
                  stroke={route.color}
                  strokeWidth={isSelected ? 6 : 4}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  filter={isSelected ? 'url(#route-glow)' : undefined}
                />
              </g>
            );
          })}
        </g>

        {/* Stops for routes */}
        <g>
          {routes.map((route) => {
            const isSelected = route.id === selectedRouteId;
            const shouldRenderStops = isSelected || showAllRoutes;
            if (!shouldRenderStops) return null;

            const busState = busStates[route.id];
            const orderedStops = getOrderedStops(route, direction);

            return orderedStops.map((stop, idx) => {
              // Avoid drawing Campus Gate 4 times on top of itself — draw once when selected or on first route
              if (stop.isCampus && !isSelected && route.id !== routes[0].id) return null;
              if (stop.isCampus && route.id !== selectedRouteId && routes.some((r) => r.id === selectedRouteId)) {
                return null;
              }

              const isCompleted = busState ? idx <= busState.currentStopIndex : false;
              const isSubscribed =
                subscription &&
                subscription.routeId === route.id &&
                subscription.stopId === stop.id &&
                subscription.direction === direction;
              const isHighlightedStop = isSelected && selectedStopId === stop.id;
              const { dx, dy, anchor } = getLabelAnchorAndOffset(stop.labelPosition);

              return (
                <g
                  key={`${route.id}-${stop.id}`}
                  data-interactive="true"
                  className="cursor-pointer"
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelectRoute(route.id);
                    onSelectStop?.(route.id, stop.id);
                  }}
                  onMouseEnter={() => setHoveredStop({ route, stop, idx })}
                  onMouseLeave={() => setHoveredStop(null)}
                  style={{ opacity: isSelected ? 1 : 0.72 }}
                >
                  {/* Subscription alert ring */}
                  {isSubscribed && (
                    <circle
                      cx={stop.x}
                      cy={stop.y}
                      r="11"
                      fill="none"
                      stroke="#2563EB"
                      strokeWidth="2"
                      strokeDasharray="3 2"
                    />
                  )}

                  {/* Selected stop highlight ring */}
                  {isHighlightedStop && (
                    <circle
                      cx={stop.x}
                      cy={stop.y}
                      r="10"
                      fill={route.color}
                      fillOpacity="0.18"
                    />
                  )}

                  {/* Campus hub marker vs regular stop node */}
                  {stop.isCampus ? (
                    <g>
                      <circle
                        cx={stop.x}
                        cy={stop.y}
                        r="11"
                        fill={darkMode ? '#1E293B' : '#0F172A'}
                        stroke={darkMode ? '#E2E8F0' : '#FFFFFF'}
                        strokeWidth="3"
                      />
                      <circle cx={stop.x} cy={stop.y} r="4" fill={darkMode ? '#60A5FA' : '#FFFFFF'} />
                    </g>
                  ) : (
                    <circle
                      cx={stop.x}
                      cy={stop.y}
                      r={isSelected ? 5.8 : 4.2}
                      fill={
                        isSelected && isCompleted
                          ? route.color
                          : darkMode
                          ? '#0F172A'
                          : '#FFFFFF'
                      }
                      stroke={route.color}
                      strokeWidth={isSelected ? 2.8 : 2.2}
                    />
                  )}

                  {/* Stop label — always shown on selected route or zoomed in */}
                  {(isSelected || zoom >= 1.35 || stop.isCampus) && (
                    <text
                      x={stop.x + dx}
                      y={stop.y + dy}
                      textAnchor={anchor}
                      fontSize={stop.isCampus ? '11.5' : '10.5'}
                      fontWeight={stop.isCampus || isSubscribed || isHighlightedStop ? '700' : '600'}
                      fill={
                        stop.isCampus
                          ? colors.label
                          : isSubscribed
                          ? darkMode
                            ? '#60A5FA'
                            : '#1D4ED8'
                          : isSelected && isCompleted
                          ? colors.labelMuted
                          : colors.label
                      }
                      stroke={colors.labelHalo}
                      strokeWidth="3.2"
                      strokeLinejoin="round"
                      paintOrder="stroke"
                    >
                      {stop.isCampus ? 'KLNCE Gate' : stop.name}
                    </text>
                  )}
                </g>
              );
            });
          })}
        </g>

        {/* Live Animated Bus Markers */}
        <g>
          {routes.map((route) => {
            const bus = busStates[route.id];
            if (!bus) return null;
            const isSelected = route.id === selectedRouteId;
            const shortCode = route.code.replace('Route ', '');
            const isMoving = bus.tripActive && !bus.pausedByDriver && bus.status !== 'Parked at Campus' && bus.status !== 'Breakdown';
            const badgeOpacity = isSelected ? 1 : showAllRoutes ? 0.92 : 0.35;

            return (
              <g
                key={`bus-${route.id}`}
                data-interactive="true"
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectRoute(route.id);
                }}
                transform={`translate(${bus.x.toFixed(2)}, ${bus.y.toFixed(2)})`}
                className="cursor-pointer transition-opacity duration-200"
                style={{ opacity: badgeOpacity }}
              >
                {/* Real-time pulsing telemetry ring on active buses */}
                {isMoving && (
                  <circle
                    cx="0"
                    cy="0"
                    r={isSelected ? 16 : 12}
                    fill={bus.status === 'Delayed' ? '#F59E0B' : route.color}
                    opacity="0.45"
                    className="animate-bus-pulse"
                  />
                )}

                {/* Selection outer halo */}
                {isSelected && (
                  <circle
                    cx="0"
                    cy="0"
                    r="20"
                    fill={bus.status === 'Breakdown' ? '#EF4444' : route.color}
                    fillOpacity="0.16"
                    stroke={bus.status === 'Breakdown' ? '#EF4444' : route.color}
                    strokeWidth="1.5"
                    strokeOpacity="0.55"
                  />
                )}

                {/* Directional heading pointer */}
                {isMoving && (
                  <g transform={`rotate(${bus.heading.toFixed(1)})`}>
                    <polygon
                      points="18,0 11,-5 11,5"
                      fill={darkMode ? '#FFFFFF' : '#0F172A'}
                    />
                  </g>
                )}

                {/* Bus circular badge */}
                <circle
                  cx="0"
                  cy="0"
                  r={isSelected ? 13.5 : 11}
                  fill={bus.status === 'Breakdown' ? '#DC2626' : route.color}
                  stroke={darkMode ? '#0F172A' : '#FFFFFF'}
                  strokeWidth="2.8"
                  filter="url(#bus-shadow)"
                />
                <text
                  x="0"
                  y="3.8"
                  textAnchor="middle"
                  fill="#FFFFFF"
                  fontSize={isSelected ? '9.5' : '8.5'}
                  fontWeight="700"
                  fontFamily="JetBrains Mono, monospace"
                >
                  {shortCode}
                </text>

                {/* Live speed chip above the selected bus */}
                {isSelected && (
                  <g transform="translate(0, -28)">
                    <rect
                      x="-29"
                      y="-10"
                      width="58"
                      height="19"
                      rx="6"
                      fill={darkMode ? '#0F172A' : '#FFFFFF'}
                      stroke={darkMode ? '#334155' : '#CBD5E1'}
                      strokeWidth="1.2"
                    />
                    <text
                      x="0"
                      y="3"
                      textAnchor="middle"
                      fill={darkMode ? '#F8FAFC' : '#0F172A'}
                      fontSize="9.5"
                      fontWeight="600"
                      fontFamily="JetBrains Mono, monospace"
                    >
                      {bus.status === 'Breakdown'
                        ? 'HOLD'
                        : bus.status === 'Parked at Campus'
                        ? 'PARKED'
                        : `${Math.round(bus.speedKmh)} km/h`}
                    </text>
                  </g>
                )}
              </g>
            );
          })}
        </g>
      </svg>

      {/* Hovered Stop Tooltip */}
      {hoveredStop && (
        <div className="pointer-events-none absolute top-4 left-4 max-w-[260px] rounded-xl bg-white/95 dark:bg-slate-900/95 backdrop-blur-sm border border-slate-200 dark:border-slate-700 shadow-lg px-3.5 py-2.5 text-xs">
          <div className="flex items-center gap-2 font-semibold text-slate-900 dark:text-slate-100">
            <span
              className="w-2.5 h-2.5 rounded-full shrink-0"
              style={{ backgroundColor: hoveredStop.route.color }}
            />
            <span className="truncate">{hoveredStop.stop.name}</span>
          </div>
          <p className="text-slate-500 dark:text-slate-400 mt-0.5 truncate">
            {hoveredStop.stop.landmark} · {hoveredStop.route.code}
          </p>
          {busStates[hoveredStop.route.id] && (
            <p className="font-mono tabular-nums text-[11px] font-medium text-blue-700 dark:text-blue-400 mt-1">
              {hoveredStop.idx <= busStates[hoveredStop.route.id].currentStopIndex
                ? 'Passed / Departed'
                : `ETA ${getEtaMinutesToStop(hoveredStop.route, busStates[hoveredStop.route.id], hoveredStop.idx)} min · Sched ${
                    direction === 'morning' ? hoveredStop.stop.morningTime : hoveredStop.stop.eveningTime
                  }`}
            </p>
          )}
        </div>
      )}

      {/* Route Legend Pill Bar (Bottom Left on Desktop) */}
      {!compact && (
        <div className="hidden sm:flex items-center gap-1 absolute bottom-4 left-4 max-w-[calc(100%-88px)] overflow-x-auto px-2 py-1.5 rounded-xl bg-white/95 dark:bg-slate-900/95 backdrop-blur-sm border border-slate-200 dark:border-slate-700/80 shadow-sm">
          {routes.map((r) => {
            const active = r.id === selectedRouteId;
            return (
              <button
                key={r.id}
                type="button"
                onClick={() => onSelectRoute(r.id)}
                className={`flex items-center gap-1.5 px-2 py-1 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: r.color }}
                />
                <span className="font-mono tabular-nums">{r.code.replace('Route ', 'R')}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* Top-Right Quick Map Actions */}
      <div className="absolute top-4 right-4 flex flex-col gap-2">
        <button
          type="button"
          onClick={centerOnSelectedBus}
          title="Center Map on Bus"
          className="inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-white/95 dark:bg-slate-900/95 backdrop-blur-sm border border-slate-200 dark:border-slate-700 shadow-sm text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap cursor-pointer"
        >
          <Crosshair className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
          <span className="hidden sm:inline">Center Map on Bus</span>
        </button>

        <button
          type="button"
          onClick={onToggleShowAllRoutes}
          title="Toggle all routes visibility"
          className={`inline-flex items-center gap-2 px-3 py-2 rounded-xl backdrop-blur-sm border shadow-sm text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
            showAllRoutes
              ? 'bg-slate-900 text-white border-slate-900 dark:bg-slate-100 dark:text-slate-900 dark:border-slate-100'
              : 'bg-white/95 dark:bg-slate-900/95 text-slate-800 dark:text-slate-100 border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
          }`}
        >
          {showAllRoutes ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
          <span className="hidden sm:inline">{showAllRoutes ? 'All Routes Shown' : 'Show All Routes'}</span>
        </button>
      </div>

      {/* Bottom-Right Zoom Controls */}
      <div className="absolute bottom-4 right-4 flex flex-col rounded-xl bg-white/95 dark:bg-slate-900/95 backdrop-blur-sm border border-slate-200 dark:border-slate-700 shadow-sm overflow-hidden">
        <button
          type="button"
          onClick={() => animateCameraTo(Math.min(2.6, Number((zoom * 1.24).toFixed(2))), pan.x, pan.y)}
          aria-label="Zoom in"
          className="p-2.5 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 border-b border-slate-200 dark:border-slate-700 transition-colors cursor-pointer"
        >
          <Plus className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={() => animateCameraTo(Math.max(0.85, Number((zoom / 1.24).toFixed(2))), pan.x, pan.y)}
          aria-label="Zoom out"
          className="p-2.5 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 border-b border-slate-200 dark:border-slate-700 transition-colors cursor-pointer"
        >
          <Minus className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={resetView}
          aria-label="Reset map view"
          title="Fit full network"
          className="p-2.5 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
        >
          <Maximize2 className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Subtle Direction Indicator inside Map */}
      {!hoveredStop && orderedSelectedStops.length >= 2 && (
        <div className="hidden lg:flex items-center gap-2 absolute top-4 left-4 px-3 py-1.5 rounded-xl bg-white/90 dark:bg-slate-900/90 backdrop-blur-sm border border-slate-200/80 dark:border-slate-700/80 text-[11px] font-medium text-slate-600 dark:text-slate-300 shadow-sm pointer-events-none whitespace-nowrap">
          <span
            className="w-2 h-2 rounded-full shrink-0"
            style={{ backgroundColor: selectedRoute.color }}
          />
          <span>
            {selectedRoute.code}: {orderedSelectedStops[0].name} → {orderedSelectedStops[orderedSelectedStops.length - 1].name}
          </span>
        </div>
      )}
    </div>
  );
};
