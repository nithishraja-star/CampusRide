export type RoleMode = 'student' | 'driver' | 'admin';

export type ScheduleDirection = 'morning' | 'evening';

export type BusStatus =
  | 'On Time'
  | 'Approaching'
  | 'Delayed'
  | 'Parked at Campus'
  | 'Breakdown';

export type OccupancyLevel = 'Low' | 'Moderate' | 'Full';

export type AlertSeverity = 'info' | 'warning' | 'critical';

export interface StopPoint {
  id: string;
  name: string;
  landmark: string;
  x: number;
  y: number;
  /** Distance from the first morning pickup stop (km) */
  distanceFromStartKm: number;
  morningTime: string;
  eveningTime: string;
  /** Preferred label offset relative to stop marker to avoid overlaps */
  labelPosition: 'top' | 'bottom' | 'left' | 'right' | 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';
  isCampus?: boolean;
}

export interface BusRoute {
  id: string;
  code: string;
  name: string;
  corridor: string;
  color: string;
  registrationNumber: string;
  capacity: number;
  driverName: string;
  driverPhone: string;
  driverId: string;
  stops: StopPoint[];
  avgSpeedKmh: number;
}

export interface BusRuntimeState {
  routeId: string;
  direction: ScheduleDirection;
  /** Index within the direction-ordered stop array that the bus most recently departed/reached */
  currentStopIndex: number;
  /** Progress from currentStopIndex to currentStopIndex + 1 in [0, 1] */
  segmentProgress: number;
  /** Remaining dwell seconds while paused at a stop */
  dwellSeconds: number;
  /** Current live speed in km/h */
  speedKmh: number;
  /** Current passenger count */
  passengers: number;
  /** Active operational status */
  status: BusStatus;
  /** Manual delay added by driver or simulation (minutes) */
  delayMinutes: number;
  /** Whether the bus is currently active on a trip */
  tripActive: boolean;
  /** Whether driver manually paused or reported a breakdown */
  pausedByDriver: boolean;
  /** Current interpolated position on SVG map */
  x: number;
  y: number;
  /** Heading angle in degrees */
  heading: number;
  /** Timestamp of last update (ms) */
  lastUpdated: number;
}

export interface BroadcastAlert {
  id: string;
  routeId: string;
  routeCode: string;
  driverName: string;
  title: string;
  message: string;
  severity: AlertSeverity;
  timestamp: number;
  resolved: boolean;
  resolvedAt?: number;
}

export interface ToastNotification {
  id: string;
  title: string;
  message: string;
  severity: AlertSeverity;
  timestamp: number;
}

export interface StopSubscription {
  routeId: string;
  stopId: string;
  direction: ScheduleDirection;
  notified: boolean;
}
