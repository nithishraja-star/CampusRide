import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Bus,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Moon,
  Pause,
  Play,
  Sun,
  Sunrise,
  Sunset,
} from 'lucide-react';
import {
  COLLEGE_ROUTES,
  INITIAL_ALERTS,
  createInitialBusStates,
} from './data/routes';
import {
  AlertSeverity,
  BroadcastAlert,
  BusRuntimeState,
  ScheduleDirection,
  StopSubscription,
  ToastNotification,
} from './types/transit';
import {
  getEtaMinutesToStop,
  getOrderedStops,
  getSegmentDistanceKm,
  interpolateBusPosition,
} from './utils/transit';
import { playArrivalChime } from './utils/audio';
import { TransitMap } from './components/TransitMap';
import { StudentSidebar } from './components/StudentSidebar';
import { ToastContainer } from './components/ToastContainer';

const STORAGE_KEYS = {
  favoriteRoute: 'campusride_favorite_route',
  subscription: 'campusride_stop_subscription',
  sound: 'campusride_sound_enabled',
  dark: 'campusride_dark_mode',
  direction: 'campusride_schedule_direction',
};

function readStorage<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (raw === null) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

type SheetHeight = 'peek' | 'half' | 'full';

export default function App() {
  // Persisted preferences
  const [favoriteRouteId, setFavoriteRouteId] = useState<string>(() =>
    readStorage<string>(STORAGE_KEYS.favoriteRoute, COLLEGE_ROUTES[0].id)
  );
  const [direction, setDirection] = useState<ScheduleDirection>(() =>
    readStorage<ScheduleDirection>(STORAGE_KEYS.direction, 'morning')
  );
  const [darkMode, setDarkMode] = useState<boolean>(() => readStorage<boolean>(STORAGE_KEYS.dark, false));
  const [soundEnabled, setSoundEnabled] = useState<boolean>(() => readStorage<boolean>(STORAGE_KEYS.sound, true));
  const [subscription, setSubscription] = useState<StopSubscription | null>(() =>
    readStorage<StopSubscription | null>(STORAGE_KEYS.subscription, null)
  );

  // Selected state (defaults to user's pinned favorite route)
  const [selectedRouteId, setSelectedRouteId] = useState<string>(() => {
    const saved = readStorage<string>(STORAGE_KEYS.favoriteRoute, COLLEGE_ROUTES[0].id);
    return COLLEGE_ROUTES.some((r) => r.id === saved) ? saved : COLLEGE_ROUTES[0].id;
  });
  const [selectedStopId, setSelectedStopId] = useState<string | null>(null);
  const [showAllRoutes, setShowAllRoutes] = useState(true);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [sheetHeight, setSheetHeight] = useState<SheetHeight>('half');
  const [focusTrigger, setFocusTrigger] = useState(0);

  // Simulation controls
  const [isPlaying, setIsPlaying] = useState(true);
  const [simSpeed, setSimSpeed] = useState<1 | 2 | 5>(1);

  // Live fleet state & alerts
  const [busStates, setBusStates] = useState<Record<string, BusRuntimeState>>(() =>
    createInitialBusStates(readStorage<ScheduleDirection>(STORAGE_KEYS.direction, 'morning'))
  );
  const [alerts] = useState<BroadcastAlert[]>(INITIAL_ALERTS);
  const [toasts, setToasts] = useState<ToastNotification[]>([]);

  // Refs for reading fresh state inside simulation interval
  const subscriptionRef = useRef(subscription);
  subscriptionRef.current = subscription;
  const soundRef = useRef(soundEnabled);
  soundRef.current = soundEnabled;

  // Touch drag support for mobile bottom sheet
  const touchStartYRef = useRef<number | null>(null);

  // Sync Tailwind v4 dark mode class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem(STORAGE_KEYS.dark, JSON.stringify(darkMode));
    } catch {
      // Ignore storage quota errors
    }
  }, [darkMode]);

  // Persist user preferences to localStorage
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.favoriteRoute, JSON.stringify(favoriteRouteId));
    } catch {}
  }, [favoriteRouteId]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.direction, JSON.stringify(direction));
    } catch {}
  }, [direction]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.sound, JSON.stringify(soundEnabled));
    } catch {}
  }, [soundEnabled]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.subscription, JSON.stringify(subscription));
    } catch {}
  }, [subscription]);

  // Toast helper
  const pushToast = useCallback(
    (title: string, message: string, severity: AlertSeverity = 'info', playChime = false) => {
      const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [{ id, title, message, severity, timestamp: Date.now() }, ...prev].slice(0, 4));
      if (playChime && soundRef.current) {
        playArrivalChime();
      }
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 6000);
    },
    []
  );

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  // Switch schedule direction (Morning Pickup <-> Evening Drop) dynamically reversing stop order
  const handleSwitchDirection = useCallback(
    (nextDir: ScheduleDirection) => {
      if (nextDir === direction) return;
      setDirection(nextDir);
      setBusStates((prev) => {
        const updated: Record<string, BusRuntimeState> = {};
        for (const route of COLLEGE_ROUTES) {
          const oldState = prev[route.id];
          const stops = getOrderedStops(route, nextDir);
          const totalSegments = stops.length - 1;
          const reversedIdx = Math.max(0, Math.min(totalSegments - 1, totalSegments - 1 - oldState.currentStopIndex));
          const reversedProgress = Math.max(0, Math.min(1, 1 - oldState.segmentProgress));
          const pos = interpolateBusPosition(stops, reversedIdx, reversedProgress);
          updated[route.id] = {
            ...oldState,
            direction: nextDir,
            currentStopIndex: reversedIdx,
            segmentProgress: reversedProgress,
            dwellSeconds: 0,
            x: pos.x,
            y: pos.y,
            heading: pos.heading,
            status: oldState.status === 'Breakdown' ? 'Breakdown' : oldState.delayMinutes > 0 ? 'Delayed' : 'On Time',
            tripActive: true,
            lastUpdated: Date.now(),
          };
        }
        return updated;
      });
      setSubscription(null);
      setSelectedStopId(null);
      pushToast(
        nextDir === 'morning' ? 'Morning Pickup Schedule' : 'Evening Drop Schedule',
        nextDir === 'morning'
          ? 'Stop order updated: Madurai pickup points heading to KLNCE Pottapalayam.'
          : 'Stop order reversed: departing KLNCE Pottapalayam toward Madurai drop stops.'
      );
    },
    [direction, pushToast]
  );

  // Smooth real-time simulation loop (requestAnimationFrame throttled ~30fps)
  useEffect(() => {
    if (!isPlaying) return;

    let rafId = 0;
    let lastFrameTime = performance.now();
    let lastCommitTime = lastFrameTime;
    const COMMIT_MS = 33;

    const frame = (now: number) => {
      rafId = requestAnimationFrame(frame);
      const elapsed = now - lastCommitTime;
      if (elapsed < COMMIT_MS) return;

      const dtRealSec = Math.min(0.12, (now - lastFrameTime) / 1000);
      lastFrameTime = now;
      lastCommitTime = now;

      const dtSimSec = dtRealSec * simSpeed;
      const pendingToasts: Array<{ title: string; message: string; severity: AlertSeverity; chime: boolean }> = [];
      let triggeredSubStopId: string | null = null;

      setBusStates((prev) => {
        const next: Record<string, BusRuntimeState> = {};

        for (const route of COLLEGE_ROUTES) {
          const state = prev[route.id];
          if (!state || !state.tripActive || state.pausedByDriver || state.status === 'Breakdown') {
            next[route.id] = state;
            continue;
          }

          const stops = getOrderedStops(route, state.direction);
          const lastIdx = stops.length - 1;

          // If parked/finished at terminus, wait a short dwell then loop smoothly from start
          if (state.currentStopIndex >= lastIdx) {
            const newDwell = state.dwellSeconds - dtSimSec;
            if (newDwell > 0) {
              next[route.id] = {
                ...state,
                dwellSeconds: newDwell,
                speedKmh: 0,
                status: 'Parked at Campus',
              };
            } else {
              const startPos = interpolateBusPosition(stops, 0, 0);
              next[route.id] = {
                ...state,
                currentStopIndex: 0,
                segmentProgress: 0,
                dwellSeconds: 1.5,
                speedKmh: 0,
                passengers: state.direction === 'morning' ? 8 : Math.round(route.capacity * 0.85),
                status: 'On Time',
                delayMinutes: 0,
                x: startPos.x,
                y: startPos.y,
                heading: startPos.heading,
                lastUpdated: Date.now(),
              };
            }
            continue;
          }

          // Dwell briefly when arriving at an intermediate stop
          if (state.dwellSeconds > 0) {
            const newDwell = Math.max(0, state.dwellSeconds - dtSimSec);
            next[route.id] = {
              ...state,
              dwellSeconds: newDwell,
              speedKmh: 0,
              status: state.delayMinutes > 0 ? 'Delayed' : 'Approaching',
              lastUpdated: Date.now(),
            };
            continue;
          }

          // Move smoothly along current segment
          const segDistKm = getSegmentDistanceKm(stops, state.currentStopIndex, state.currentStopIndex + 1);
          const baseSpeed = state.delayMinutes > 0 ? route.avgSpeedKmh * 0.68 : route.avgSpeedKmh;
          const decelFactor = state.segmentProgress > 0.82 ? 0.55 : state.segmentProgress < 0.12 ? 0.7 : 1;
          const jitter = Math.sin(Date.now() / 1600 + route.capacity + state.currentStopIndex) * 2.8;
          const targetSpeed = Math.max(12, Math.min(48, baseSpeed * decelFactor + jitter));

          const progressPerSec = (targetSpeed / 3600 / segDistKm) * 14;
          let newProgress = state.segmentProgress + progressPerSec * dtSimSec;
          let newStopIdx = state.currentStopIndex;
          let newDwell = 0;
          let newPassengers = state.passengers;
          let newStatus = state.status;

          if (newProgress >= 1) {
            newStopIdx = Math.min(lastIdx, state.currentStopIndex + 1);
            newProgress = 0;
            newDwell = newStopIdx >= lastIdx ? 8 : 3.2;

            if (newStopIdx >= lastIdx) {
              newPassengers = state.direction === 'morning' ? Math.max(2, Math.round(route.capacity * 0.1)) : 0;
              newStatus = 'Parked at Campus';
            } else {
              const delta = state.direction === 'morning' ? Math.floor(Math.random() * 7) + 2 : -(Math.floor(Math.random() * 7) + 2);
              newPassengers = Math.max(4, Math.min(route.capacity, state.passengers + delta));
              newStatus = state.delayMinutes > 0 ? 'Delayed' : 'On Time';
            }
          } else {
            newStatus =
              state.delayMinutes > 0
                ? 'Delayed'
                : newProgress >= 0.72
                ? 'Approaching'
                : 'On Time';
          }

          const pos = interpolateBusPosition(stops, newStopIdx, newProgress);

          next[route.id] = {
            ...state,
            currentStopIndex: newStopIdx,
            segmentProgress: newProgress,
            dwellSeconds: newDwell,
            speedKmh: newDwell > 0 ? 0 : targetSpeed,
            passengers: newPassengers,
            status: newStatus,
            x: pos.x,
            y: pos.y,
            heading: pos.heading,
            lastUpdated: Date.now(),
          };

          // Check 1-stop-away arrival alert subscription
          const sub = subscriptionRef.current;
          if (sub && !sub.notified && sub.routeId === route.id && sub.direction === state.direction) {
            const targetIdx = stops.findIndex((s) => s.id === sub.stopId);
            if (targetIdx > 0 && newStopIdx === targetIdx - 1) {
              const eta = getEtaMinutesToStop(route, next[route.id], targetIdx);
              triggeredSubStopId = sub.stopId;
              pendingToasts.push({
                title: `${route.code} is 1 stop away!`,
                message: `Approaching ${stops[targetIdx].name} in about ${eta} min. Please head to the pickup point.`,
                severity: 'info',
                chime: true,
              });
            }
          }
        }

        return next;
      });

      if (triggeredSubStopId) {
        setSubscription((prev) =>
          prev && prev.stopId === triggeredSubStopId ? { ...prev, notified: true } : prev
        );
      }

      for (const t of pendingToasts) {
        pushToast(t.title, t.message, t.severity, t.chime);
      }
    };

    rafId = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, simSpeed, pushToast]);

  // Actions
  const handleToggleFavorite = useCallback(
    (routeId: string) => {
      const route = COLLEGE_ROUTES.find((r) => r.id === routeId);
      setFavoriteRouteId(routeId);
      if (route) {
        pushToast('Default route pinned', `${route.code} (${route.name}) will open automatically next time.`);
      }
    },
    [pushToast]
  );

  const handleToggleStopSubscription = useCallback(
    (routeId: string, stopId: string) => {
      const route = COLLEGE_ROUTES.find((r) => r.id === routeId);
      const stop = route?.stops.find((s) => s.id === stopId);
      if (!route || !stop) return;

      if (
        subscription &&
        subscription.routeId === routeId &&
        subscription.stopId === stopId &&
        subscription.direction === direction
      ) {
        setSubscription(null);
        pushToast('Alert removed', `Stopped notifications for ${stop.name}.`);
      } else {
        setSubscription({ routeId, stopId, direction, notified: false });
        pushToast(
          `Alert set for ${stop.name}`,
          `You'll get a notification${soundEnabled ? ' with a chime' : ''} when ${route.code} is 1 stop away.`,
          'info',
          false
        );
      }
    },
    [subscription, direction, soundEnabled, pushToast]
  );

  const handleSelectRoute = useCallback((routeId: string) => {
    setSelectedRouteId(routeId);
    setSelectedStopId(null);
  }, []);

  const handleSelectStop = useCallback((routeId: string, stopId: string) => {
    setSelectedRouteId(routeId);
    setSelectedStopId(stopId);
    setSheetHeight((prev) => (prev === 'peek' ? 'half' : prev));
  }, []);

  const handleCenterOnBus = useCallback(() => {
    setFocusTrigger((n) => n + 1);
  }, []);

  // Quick live summary for the mobile bottom sheet peek handle
  const activeRoute = COLLEGE_ROUTES.find((r) => r.id === selectedRouteId) ?? COLLEGE_ROUTES[0];
  const activeBus = busStates[activeRoute.id];
  const activeOrderedStops = getOrderedStops(activeRoute, direction);
  const activeNextIdx = Math.min(activeOrderedStops.length - 1, activeBus.currentStopIndex + 1);
  const activeNextStop = activeOrderedStops[activeNextIdx];
  const activeNextEta = getEtaMinutesToStop(activeRoute, activeBus, activeNextIdx);

  // Mobile sheet height styles
  const sheetClass =
    sheetHeight === 'peek'
      ? 'h-[86px]'
      : sheetHeight === 'half'
      ? 'h-[52%]'
      : 'h-[88%]';

  const cycleSheetHeight = () => {
    setSheetHeight((prev) => (prev === 'peek' ? 'half' : prev === 'half' ? 'full' : 'peek'));
  };

  return (
    <div className="h-dvh w-screen flex flex-col overflow-hidden bg-slate-50 dark:bg-[#0B1120] text-slate-900 dark:text-slate-100">
      {/* Top Bar Header */}
      <header className="shrink-0 z-30 bg-white dark:bg-[#0F172A] border-b border-slate-200 dark:border-slate-800">
        <div className="px-3 sm:px-5 h-14 flex items-center justify-between gap-3">
          {/* Brand Wordmark */}
          <div className="flex items-center gap-2.5 shrink-0">
            <span className="w-8 h-8 rounded-xl bg-slate-900 dark:bg-blue-600 text-white flex items-center justify-center shadow-sm">
              <Bus className="w-4 h-4" strokeWidth={2.2} />
            </span>
            <span className="text-base font-extrabold tracking-tight whitespace-nowrap shrink-0">
              CampusRide
            </span>
          </div>

          {/* Center Schedule Switcher (Desktop / Tablet) */}
          <div className="hidden md:flex items-center gap-0.5 p-1 rounded-xl bg-slate-100 dark:bg-slate-800/90 border border-slate-200/70 dark:border-slate-700/70 shrink-0">
            <button
              type="button"
              onClick={() => handleSwitchDirection('morning')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                direction === 'morning'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <Sunrise className="w-3.5 h-3.5" />
              <span>Morning Pickup</span>
            </button>
            <button
              type="button"
              onClick={() => handleSwitchDirection('evening')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                direction === 'evening'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <Sunset className="w-3.5 h-3.5" />
              <span>Evening Drop</span>
            </button>
          </div>

          {/* Right Controls (Simulation Controls + Theme Toggle) */}
          <div className="flex items-center gap-2 shrink-0">
            <div className="hidden sm:flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800/90 border border-slate-200/70 dark:border-slate-700/70">
              <button
                type="button"
                onClick={() => setIsPlaying((p) => !p)}
                title={isPlaying ? 'Pause tracking' : 'Resume tracking'}
                aria-label={isPlaying ? 'Pause tracking' : 'Resume tracking'}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  isPlaying
                    ? 'bg-emerald-600 text-white'
                    : 'bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 shadow-sm'
                }`}
              >
                {isPlaying ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                <span>{isPlaying ? 'Live' : 'Paused'}</span>
              </button>
              {([1, 2, 5] as const).map((spd) => (
                <button
                  key={spd}
                  type="button"
                  onClick={() => setSimSpeed(spd)}
                  className={`px-2 py-1 rounded-lg text-xs font-mono tabular-nums font-semibold transition-colors cursor-pointer ${
                    simSpeed === spd
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                  }`}
                >
                  {spd}x
                </button>
              ))}
            </div>

            {/* Theme Toggle */}
            <button
              type="button"
              onClick={() => setDarkMode((d) => !d)}
              title={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
              aria-label={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
              className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors cursor-pointer"
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {/* Compact Mobile Sub-Toolbar */}
        <div className="flex md:hidden items-center justify-between gap-2 px-3 py-1.5 border-t border-slate-100 dark:border-slate-800/80 bg-slate-50/70 dark:bg-slate-900/60 overflow-x-auto">
          <div className="flex items-center gap-0.5 p-0.5 rounded-lg bg-slate-200/70 dark:bg-slate-800 shrink-0">
            <button
              type="button"
              onClick={() => handleSwitchDirection('morning')}
              className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold whitespace-nowrap cursor-pointer ${
                direction === 'morning'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <Sunrise className="w-3 h-3" />
              <span>Morning Pickup</span>
            </button>
            <button
              type="button"
              onClick={() => handleSwitchDirection('evening')}
              className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold whitespace-nowrap cursor-pointer ${
                direction === 'evening'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <Sunset className="w-3 h-3" />
              <span>Evening Drop</span>
            </button>
          </div>

          <div className="flex sm:hidden items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => setIsPlaying((p) => !p)}
              className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold cursor-pointer ${
                isPlaying
                  ? 'bg-emerald-600 text-white'
                  : 'bg-slate-200 dark:bg-slate-800 text-slate-800 dark:text-slate-200'
              }`}
            >
              {isPlaying ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
              <span>{isPlaying ? 'Live' : 'Paused'}</span>
            </button>
            {([1, 2, 5] as const).map((spd) => (
              <button
                key={spd}
                type="button"
                onClick={() => setSimSpeed(spd)}
                className={`px-1.5 py-1 rounded-md text-[11px] font-mono tabular-nums font-semibold cursor-pointer ${
                  simSpeed === spd
                    ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {spd}x
              </button>
            ))}
          </div>
        </div>
      </header>

      {/* Main Content Area (Unified Split-Screen Live Bus Map & Route Panel) */}
      <main className="flex-1 min-h-0 relative overflow-hidden">
        <div className="h-full w-full relative lg:flex">
          {/* Desktop Collapsible Left Sidebar */}
          <aside
            className={`hidden lg:flex flex-col shrink-0 h-full border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] transition-all duration-200 ease-out overflow-hidden ${
              sidebarOpen ? 'w-[396px]' : 'w-0 border-r-0'
            }`}
          >
            {sidebarOpen && (
              <StudentSidebar
                routes={COLLEGE_ROUTES}
                busStates={busStates}
                selectedRouteId={selectedRouteId}
                onSelectRoute={handleSelectRoute}
                favoriteRouteId={favoriteRouteId}
                onToggleFavorite={handleToggleFavorite}
                direction={direction}
                activeAlerts={alerts}
                subscription={subscription}
                onToggleStopSubscription={handleToggleStopSubscription}
                soundEnabled={soundEnabled}
                onToggleSound={() => setSoundEnabled((s) => !s)}
                selectedStopId={selectedStopId}
                onSelectStop={handleSelectStop}
                onCenterOnBus={handleCenterOnBus}
              />
            )}
          </aside>

          {/* Interactive Live Map */}
          <div className="relative flex-1 h-full min-w-0">
            <TransitMap
              routes={COLLEGE_ROUTES}
              busStates={busStates}
              selectedRouteId={selectedRouteId}
              onSelectRoute={handleSelectRoute}
              onSelectStop={handleSelectStop}
              showAllRoutes={showAllRoutes}
              onToggleShowAllRoutes={() => setShowAllRoutes((v) => !v)}
              direction={direction}
              subscription={subscription}
              darkMode={darkMode}
              focusTrigger={focusTrigger}
              selectedStopId={selectedStopId}
            />

            {/* Desktop Sidebar Collapse Toggle Handle */}
            <button
              type="button"
              onClick={() => setSidebarOpen((o) => !o)}
              aria-label={sidebarOpen ? 'Collapse route sidebar' : 'Expand route sidebar'}
              title={sidebarOpen ? 'Collapse sidebar' : 'Expand sidebar'}
              className="hidden lg:flex items-center justify-center absolute top-1/2 -translate-y-1/2 left-0 z-20 w-6 h-12 rounded-r-xl bg-white/95 dark:bg-slate-900/95 border border-l-0 border-slate-200 dark:border-slate-700 shadow-sm text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              {sidebarOpen ? <ChevronLeft className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
            </button>
          </div>

          {/* Mobile Draggable / Collapsible Bottom Sheet */}
          <section
            aria-label="Route details panel"
            className={`lg:hidden fixed inset-x-0 bottom-0 z-20 flex flex-col rounded-t-2xl bg-white dark:bg-[#0F172A] border-t border-slate-200 dark:border-slate-800 shadow-[0_-8px_30px_rgba(15,23,42,0.16)] transition-[height] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${sheetClass}`}
          >
            {/* Drag / Tap Handle with live bus peek summary */}
            <button
              type="button"
              onClick={cycleSheetHeight}
              onTouchStart={(e) => {
                touchStartYRef.current = e.touches[0].clientY;
              }}
              onTouchEnd={(e) => {
                if (touchStartYRef.current === null) return;
                const delta = touchStartYRef.current - e.changedTouches[0].clientY;
                touchStartYRef.current = null;
                if (delta > 28) {
                  setSheetHeight((prev) => (prev === 'peek' ? 'half' : 'full'));
                } else if (delta < -28) {
                  setSheetHeight((prev) => (prev === 'full' ? 'half' : 'peek'));
                }
              }}
              className="shrink-0 w-full flex flex-col items-center justify-center px-4 pt-2 pb-2.5 border-b border-slate-100 dark:border-slate-800 cursor-pointer touch-pan-y"
              aria-label="Resize bottom panel"
            >
              <span className="w-10 h-1 rounded-full bg-slate-300 dark:bg-slate-600 mb-2" />
              <div className="w-full flex items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: activeRoute.color }}
                  />
                  <span className="font-mono font-bold tabular-nums shrink-0">{activeRoute.code}</span>
                  <span className="text-slate-400 dark:text-slate-500">·</span>
                  <span className="truncate font-medium text-slate-700 dark:text-slate-200">
                    {activeBus.status === 'Parked at Campus' ? 'Parked at KLNCE' : activeNextStop.name}
                  </span>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <span className="font-mono tabular-nums font-bold text-blue-700 dark:text-blue-400">
                    {activeBus.status === 'Parked at Campus' ? '0m' : `${activeNextEta}m`}
                  </span>
                  <ChevronUp
                    className={`w-4 h-4 text-slate-400 transition-transform duration-200 ${
                      sheetHeight === 'full' ? 'rotate-180' : ''
                    }`}
                  />
                </div>
              </div>
            </button>

            <div className="flex-1 min-h-0 overflow-hidden">
              <StudentSidebar
                routes={COLLEGE_ROUTES}
                busStates={busStates}
                selectedRouteId={selectedRouteId}
                onSelectRoute={handleSelectRoute}
                favoriteRouteId={favoriteRouteId}
                onToggleFavorite={handleToggleFavorite}
                direction={direction}
                activeAlerts={alerts}
                subscription={subscription}
                onToggleStopSubscription={handleToggleStopSubscription}
                soundEnabled={soundEnabled}
                onToggleSound={() => setSoundEnabled((s) => !s)}
                selectedStopId={selectedStopId}
                onSelectStop={handleSelectStop}
                onCenterOnBus={handleCenterOnBus}
              />
            </div>
          </section>
        </div>
      </main>

      {/* In-App Toast Notifications */}
      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
