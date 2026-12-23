import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  BellRing,
  Check,
  ChevronDown,
  Gauge,
  MapPin,
  Phone,
  Pin,
  Search,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { PUBLIC_TRANSIT_NOTE, TRANSPORT_CONTACTS } from '../data/routes';
import {
  BroadcastAlert,
  BusRoute,
  BusRuntimeState,
  ScheduleDirection,
  StopSubscription,
} from '../types/transit';
import {
  formatRelativeTime,
  getEtaMinutesToStop,
  getOccupancyColorClasses,
  getOccupancyLevel,
  getOrderedStops,
  getRemainingDistanceToStopKm,
  getScheduledTime,
} from '../utils/transit';
import { StatusBadge } from './StatusBadge';

interface StudentSidebarProps {
  routes: BusRoute[];
  busStates: Record<string, BusRuntimeState>;
  selectedRouteId: string;
  onSelectRoute: (routeId: string) => void;
  favoriteRouteId: string;
  onToggleFavorite: (routeId: string) => void;
  direction: ScheduleDirection;
  activeAlerts: BroadcastAlert[];
  subscription: StopSubscription | null;
  onToggleStopSubscription: (routeId: string, stopId: string) => void;
  soundEnabled: boolean;
  onToggleSound: () => void;
  selectedStopId: string | null;
  onSelectStop: (routeId: string, stopId: string) => void;
  onCenterOnBus: () => void;
}

export const StudentSidebar: React.FC<StudentSidebarProps> = ({
  routes,
  busStates,
  selectedRouteId,
  onSelectRoute,
  favoriteRouteId,
  onToggleFavorite,
  direction,
  activeAlerts,
  subscription,
  onToggleStopSubscription,
  soundEnabled,
  onToggleSound,
  selectedStopId,
  onSelectStop,
  onCenterOnBus,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [showDeskInfo, setShowDeskInfo] = useState(false);

  const filteredRoutes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return routes;
    return routes.filter((route) => {
      const matchesMeta =
        route.code.toLowerCase().includes(q) ||
        route.name.toLowerCase().includes(q) ||
        route.corridor.toLowerCase().includes(q) ||
        route.registrationNumber.toLowerCase().includes(q) ||
        route.driverName.toLowerCase().includes(q);
      const matchesStop = route.stops.some(
        (stop) =>
          stop.name.toLowerCase().includes(q) ||
          stop.landmark.toLowerCase().includes(q)
      );
      return matchesMeta || matchesStop;
    });
  }, [routes, searchQuery]);

  const selectedRoute = useMemo(
    () => routes.find((r) => r.id === selectedRouteId) ?? routes[0],
    [routes, selectedRouteId]
  );

  const selectedBus = busStates[selectedRoute.id];
  const orderedStops = getOrderedStops(selectedRoute, direction);
  const nextStopIndex = Math.min(orderedStops.length - 1, selectedBus.currentStopIndex + 1);
  const nextStop = orderedStops[nextStopIndex];
  const remainingDistKm = getRemainingDistanceToStopKm(selectedRoute, selectedBus, nextStopIndex);
  const nextEtaMin = getEtaMinutesToStop(selectedRoute, selectedBus, nextStopIndex);
  const occupancyLevel = getOccupancyLevel(selectedBus.passengers, selectedRoute.capacity);
  const occupancyPercent = Math.min(100, Math.round((selectedBus.passengers / selectedRoute.capacity) * 100));
  const routeAlerts = activeAlerts.filter((a) => a.routeId === selectedRoute.id && !a.resolved);
  const isPinned = favoriteRouteId === selectedRoute.id;
  const isAtTerminus =
    selectedBus.status === 'Parked at Campus' ||
    selectedBus.currentStopIndex >= orderedStops.length - 1;

  return (
    <div className="flex flex-col h-full bg-white dark:bg-[#0F172A] text-slate-900 dark:text-slate-100">
      {/* Search & Route Switcher */}
      <div className="p-4 border-b border-slate-200 dark:border-slate-800 space-y-3 shrink-0">
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search route, bus, or pickup stop..."
            aria-label="Search buses by route number, bus name, or pickup stop"
            className="w-full pl-9 pr-9 py-2.5 text-sm rounded-xl bg-slate-100 dark:bg-slate-800/80 border border-transparent focus:border-blue-500 focus:bg-white dark:focus:bg-slate-900 focus:outline-none transition-colors placeholder:text-slate-500 dark:placeholder:text-slate-400"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Clear search"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Route Chips Grid */}
        {filteredRoutes.length === 0 ? (
          <div className="py-4 text-center text-xs text-slate-500 dark:text-slate-400">
            No routes match &ldquo;{searchQuery}&rdquo;.{' '}
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
            >
              Clear filter
            </button>
          </div>
        ) : (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 px-0.5">
              <span>Active buses</span>
              <span className="font-mono tabular-nums">
                {filteredRoutes.length} of {routes.length}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2 max-h-[208px] overflow-y-auto pr-0.5">
            {filteredRoutes.map((route) => {
              const bus = busStates[route.id];
              const active = route.id === selectedRoute.id;
              const fav = route.id === favoriteRouteId;
              const hasAlert = activeAlerts.some((a) => a.routeId === route.id && !a.resolved);
              return (
                <button
                  key={route.id}
                  type="button"
                  onClick={() => onSelectRoute(route.id)}
                  className={`group text-left p-2.5 rounded-xl border transition-all duration-150 cursor-pointer ${
                    active
                      ? 'bg-slate-900 text-white border-slate-900 dark:bg-slate-100 dark:text-slate-900 dark:border-slate-100 shadow-sm'
                      : 'bg-slate-50 dark:bg-slate-800/50 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="flex items-center gap-1.5 text-xs font-bold font-mono tabular-nums whitespace-nowrap">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: route.color }}
                      />
                      {route.code}
                    </span>
                    <span className="flex items-center gap-1 shrink-0">
                      {hasAlert && (
                        <AlertTriangle
                          className={`w-3 h-3 ${
                            active
                              ? 'text-amber-400 dark:text-amber-600'
                              : 'text-amber-600 dark:text-amber-400'
                          }`}
                        />
                      )}
                      {fav && (
                        <Pin
                          className={`w-3 h-3 ${
                            active
                              ? 'text-blue-400 dark:text-blue-600 fill-current'
                              : 'text-blue-600 dark:text-blue-400 fill-current'
                          }`}
                        />
                      )}
                    </span>
                  </div>
                  <p
                    className={`text-[11px] truncate mt-1 ${
                      active ? 'text-slate-300 dark:text-slate-600' : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {route.name}
                  </p>
                  <div
                    className={`text-[11px] font-mono tabular-nums mt-0.5 flex items-center justify-between ${
                      active ? 'text-slate-200 dark:text-slate-700' : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    <span>
                      {bus.status === 'Parked at Campus'
                        ? 'Parked'
                        : bus.status === 'Breakdown'
                        ? 'Hold'
                        : `${Math.round(bus.speedKmh)} km/h`}
                    </span>
                    <span>
                      {bus.status === 'Delayed' ? `+${bus.delayMinutes}m` : bus.status === 'On Time' ? 'On time' : bus.status === 'Approaching' ? 'Near' : ''}
                    </span>
                  </div>
                </button>
              );
            })}
            </div>
          </div>
        )}
      </div>

      {/* Scrollable Selected Route Details */}
      <div className="flex-1 overflow-y-auto scroll-smooth-touch safe-bottom">
        {/* Live ETA Hero Card */}
        <div className="p-4 border-b border-slate-200 dark:border-slate-800 space-y-3.5">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                <span
                  className="w-2.5 h-2.5 rounded-full shrink-0"
                  style={{ backgroundColor: selectedRoute.color }}
                />
                <span className="font-mono font-semibold tabular-nums text-slate-700 dark:text-slate-200">
                  {selectedRoute.code}
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums truncate">
                  {selectedRoute.registrationNumber}
                </span>
              </div>
              <h2 className="text-lg font-bold tracking-tight mt-0.5 truncate">
                {selectedRoute.name}
              </h2>
            </div>

            <button
              type="button"
              onClick={() => onToggleFavorite(selectedRoute.id)}
              title={isPinned ? 'Unpin default route' : 'Pin as default route'}
              aria-label={isPinned ? 'Unpin default route' : 'Pin as default route'}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors shrink-0 cursor-pointer ${
                isPinned
                  ? 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-800'
                  : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700'
              }`}
            >
              <Pin className={`w-3.5 h-3.5 ${isPinned ? 'fill-current' : ''}`} />
              <span>{isPinned ? 'Pinned' : 'Pin'}</span>
            </button>
          </div>

          {/* Primary ETA readout */}
          <div className="flex items-end justify-between gap-3 pt-1">
            <div className="min-w-0">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                {isAtTerminus
                  ? 'Final Destination Reached'
                  : selectedBus.status === 'Breakdown'
                  ? 'Service Temporarily Paused'
                  : `Next stop · ${remainingDistKm.toFixed(1)} km away`}
              </p>
              <button
                type="button"
                onClick={onCenterOnBus}
                className="text-base font-bold text-slate-900 dark:text-white hover:text-blue-600 dark:hover:text-blue-400 transition-colors flex items-center gap-1.5 mt-0.5 text-left cursor-pointer"
              >
                <MapPin className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                <span className="truncate">{isAtTerminus ? orderedStops[orderedStops.length - 1].name : nextStop.name}</span>
              </button>
            </div>
            <div className="text-right shrink-0">
              <p className="text-3xl font-extrabold font-mono tabular-nums leading-none tracking-tight">
                {isAtTerminus ? '0' : selectedBus.status === 'Breakdown' ? '—' : nextEtaMin}
                <span className="text-sm font-semibold text-slate-500 dark:text-slate-400 ml-1">
                  {selectedBus.status === 'Breakdown' ? '' : 'min'}
                </span>
              </p>
              <div className="mt-1.5 flex justify-end">
                <StatusBadge status={selectedBus.status} compact />
              </div>
            </div>
          </div>

          {/* Compact telemetry row */}
          <div className="grid grid-cols-3 gap-2 pt-3 border-t border-slate-100 dark:border-slate-800/80 text-xs">
            <div>
              <span className="text-slate-500 dark:text-slate-400 flex items-center gap-1">
                <Gauge className="w-3.5 h-3.5" /> Speed
              </span>
              <p className="font-mono tabular-nums font-semibold text-sm mt-0.5">
                {Math.round(selectedBus.speedKmh)} km/h
              </p>
            </div>
            <div>
              <span className="text-slate-500 dark:text-slate-400 flex items-center gap-1">
                <Users className="w-3.5 h-3.5" /> Occupancy
              </span>
              <p className={`font-semibold text-sm mt-0.5 ${getOccupancyColorClasses(occupancyLevel)}`}>
                {occupancyLevel}
              </p>
            </div>
            <div>
              <span className="text-slate-500 dark:text-slate-400">Seats Filled</span>
              <p className="font-mono tabular-nums font-semibold text-sm mt-0.5">
                {selectedBus.passengers}/{selectedRoute.capacity}
              </p>
            </div>
          </div>

          {/* Subtle occupancy bar */}
          <div className="w-full h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
            <div
              className="h-full rounded-full transition-all duration-300"
              style={{
                width: `${occupancyPercent}%`,
                backgroundColor:
                  occupancyLevel === 'Full'
                    ? '#DC2626'
                    : occupancyLevel === 'Moderate'
                    ? '#D97706'
                    : '#059669',
              }}
            />
          </div>

          {/* Driver metadata line */}
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>
              Driver: <strong className="text-slate-700 dark:text-slate-200 font-medium">{selectedRoute.driverName}</strong>
            </span>
            <a
              href={`tel:${selectedRoute.driverPhone.replace(/\s+/g, '')}`}
              className="font-mono tabular-nums text-blue-600 dark:text-blue-400 hover:underline"
            >
              {selectedRoute.driverPhone}
            </a>
          </div>
        </div>

        {/* Active Broadcast Alert Banner */}
        {routeAlerts.length > 0 && (
          <div className="px-4 py-3 bg-amber-50 dark:bg-amber-950/40 border-b border-amber-200/80 dark:border-amber-800/60 space-y-2">
            {routeAlerts.map((alert) => (
              <div key={alert.id} className="flex items-start gap-2.5 text-xs">
                <AlertTriangle
                  className={`w-4 h-4 shrink-0 mt-0.5 ${
                    alert.severity === 'critical'
                      ? 'text-rose-600 dark:text-rose-400'
                      : 'text-amber-600 dark:text-amber-400'
                  }`}
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-900 dark:text-slate-100">
                      {alert.title}
                    </span>
                    <span className="font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400 shrink-0">
                      {formatRelativeTime(alert.timestamp)}
                    </span>
                  </div>
                  <p className="text-slate-700 dark:text-slate-300 mt-0.5 leading-relaxed">
                    {alert.message}
                  </p>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Route Timeline Header */}
        <div className="px-4 pt-4 pb-2 flex items-center justify-between">
          <div>
            <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              {direction === 'morning' ? 'Morning Pickup Timeline' : 'Evening Drop Timeline'}
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Tap the bell on an upcoming stop for a 1-stop-away alert
            </p>
          </div>
          <button
            type="button"
            onClick={onToggleSound}
            title={soundEnabled ? 'Mute alert chime' : 'Enable alert chime'}
            aria-label={soundEnabled ? 'Mute alert chime' : 'Enable alert chime'}
            className={`p-2 rounded-lg border transition-colors cursor-pointer ${
              soundEnabled
                ? 'bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100 border-slate-200 dark:border-slate-700'
                : 'text-slate-400 border-transparent hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            {soundEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
          </button>
        </div>

        {/* Vertical Route Timeline */}
        <ol className="px-4 pb-6 pt-1">
          {orderedStops.map((stop, idx) => {
            const isCompleted = idx < selectedBus.currentStopIndex || (isAtTerminus && idx === orderedStops.length - 1);
            const isCurrentPassed = idx === selectedBus.currentStopIndex && !isAtTerminus;
            const isNext = idx === nextStopIndex && !isAtTerminus;
            const isUpcoming = idx > selectedBus.currentStopIndex && !isAtTerminus;
            const isLast = idx === orderedStops.length - 1;
            const isAlerted =
              subscription &&
              subscription.routeId === selectedRoute.id &&
              subscription.stopId === stop.id &&
              subscription.direction === direction;
            const isStopSelected = selectedStopId === stop.id;
            const etaMin = getEtaMinutesToStop(selectedRoute, selectedBus, idx);
            const schedTime = getScheduledTime(stop, direction);

            return (
              <li
                key={stop.id}
                className={`relative flex items-start gap-3 py-2.5 px-2 -mx-2 rounded-xl transition-colors ${
                  isStopSelected ? 'bg-slate-100/80 dark:bg-slate-800/60' : 'hover:bg-slate-50 dark:hover:bg-slate-800/30'
                }`}
              >
                {/* Vertical connector line */}
                <div className="relative flex flex-col items-center w-6 shrink-0 self-stretch">
                  {!isLast && (
                    <span
                      aria-hidden="true"
                      className="absolute top-4 -bottom-4 w-[2.5px]"
                      style={{
                        backgroundColor:
                          idx < selectedBus.currentStopIndex
                            ? selectedRoute.color
                            : undefined,
                      }}
                    >
                      {idx >= selectedBus.currentStopIndex && (
                        <span className="block w-full h-full bg-slate-200 dark:bg-slate-700" />
                      )}
                    </span>
                  )}

                  {/* Node dot */}
                  {isCompleted ? (
                    <span
                      className="relative z-10 w-5 h-5 rounded-full flex items-center justify-center text-white mt-0.5"
                      style={{ backgroundColor: selectedRoute.color }}
                    >
                      <Check className="w-3 h-3" strokeWidth={3} />
                    </span>
                  ) : isCurrentPassed ? (
                    <span className="relative z-10 flex items-center justify-center w-5 h-5 mt-0.5">
                      <span
                        className="absolute inset-0 rounded-full animate-ping opacity-40"
                        style={{ backgroundColor: selectedRoute.color }}
                      />
                      <span
                        className="relative w-3.5 h-3.5 rounded-full border-2 border-white dark:border-slate-900 shadow-sm"
                        style={{ backgroundColor: selectedRoute.color }}
                      />
                    </span>
                  ) : (
                    <span
                      className="relative z-10 w-3.5 h-3.5 rounded-full bg-white dark:bg-slate-900 border-[2.5px] mt-1"
                      style={{
                        borderColor: isNext ? selectedRoute.color : '#94A3B8',
                      }}
                    />
                  )}
                </div>

                {/* Stop Info */}
                <button
                  type="button"
                  onClick={() => onSelectStop(selectedRoute.id, stop.id)}
                  className="flex-1 min-w-0 text-left cursor-pointer"
                >
                  <div className="flex items-center gap-1.5">
                    <span
                      className={`text-sm font-semibold truncate ${
                        isCompleted
                          ? 'text-slate-400 dark:text-slate-500'
                          : 'text-slate-900 dark:text-slate-100'
                      }`}
                    >
                      {stop.name}
                    </span>
                    {stop.isCampus && (
                      <span className="text-[11px] font-medium text-blue-600 dark:text-blue-400 shrink-0">
                        · Campus
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                    {stop.landmark} ·{' '}
                    <span className="font-mono tabular-nums">{schedTime}</span>
                    {stop.distanceFromStartKm > 0 && (
                      <span className="font-mono tabular-nums"> · {stop.distanceFromStartKm.toFixed(1)} km</span>
                    )}
                  </p>
                </button>

                {/* ETA & Notify Button */}
                <div className="flex items-center gap-2 shrink-0 pt-0.5">
                  <div className="text-right font-mono tabular-nums">
                    {isCompleted ? (
                      <span className="text-[11px] text-slate-400 dark:text-slate-500">Done</span>
                    ) : isCurrentPassed ? (
                      <span className="text-[11px] font-semibold" style={{ color: selectedRoute.color }}>
                        Departed
                      </span>
                    ) : selectedBus.status === 'Breakdown' ? (
                      <span className="text-[11px] font-semibold text-rose-600 dark:text-rose-400">Hold</span>
                    ) : (
                      <span
                        className={`text-xs font-semibold ${
                          isNext
                            ? 'text-blue-700 dark:text-blue-400'
                            : 'text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        {etaMin}m
                      </span>
                    )}
                  </div>

                  {isUpcoming && (
                    <button
                      type="button"
                      onClick={() => onToggleStopSubscription(selectedRoute.id, stop.id)}
                      title={isAlerted ? 'Cancel stop alert' : 'Notify me when bus is 1 stop away'}
                      aria-label={
                        isAlerted
                          ? `Cancel alert for ${stop.name}`
                          : `Notify me at ${stop.name}`
                      }
                      className={`p-2 rounded-lg border transition-colors cursor-pointer ${
                        isAlerted
                          ? 'bg-blue-600 text-white border-blue-600 shadow-sm'
                          : 'text-slate-400 border-slate-200 dark:border-slate-700 hover:text-blue-600 hover:border-blue-300 dark:hover:text-blue-400 dark:hover:border-blue-700'
                      }`}
                    >
                      {isAlerted ? <BellRing className="w-3.5 h-3.5" /> : <Bell className="w-3.5 h-3.5" />}
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ol>

        {/* Compact KLNCE Transport Desk & Public Bus Info */}
        <div className="mx-4 mb-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 overflow-hidden">
          <button
            type="button"
            onClick={() => setShowDeskInfo((v) => !v)}
            className="w-full flex items-center justify-between gap-2 px-3.5 py-2.5 text-left text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100/70 dark:hover:bg-slate-800/70 transition-colors cursor-pointer"
          >
            <span>KLNCE Transport Desk &amp; Public Bus Info</span>
            <ChevronDown
              className={`w-3.5 h-3.5 text-slate-400 transition-transform duration-200 ${
                showDeskInfo ? 'rotate-180' : ''
              }`}
            />
          </button>
          {showDeskInfo && (
            <div className="px-3.5 pb-3 pt-1 space-y-2.5 border-t border-slate-200/70 dark:border-slate-700/70 text-xs">
              <div className="space-y-1.5">
                {TRANSPORT_CONTACTS.map((c) => (
                  <div key={c.phone} className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-semibold text-slate-800 dark:text-slate-100 truncate">
                        {c.name}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">{c.role}</p>
                    </div>
                    <a
                      href={`tel:${c.phone.replace(/\s+/g, '')}`}
                      className="inline-flex items-center gap-1 font-mono tabular-nums text-[11px] font-medium text-blue-600 dark:text-blue-400 hover:underline shrink-0"
                    >
                      <Phone className="w-3 h-3" />
                      <span>{c.phone}</span>
                    </a>
                  </div>
                ))}
              </div>
              <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed pt-2 border-t border-slate-200/70 dark:border-slate-700/70">
                {PUBLIC_TRANSIT_NOTE}
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
