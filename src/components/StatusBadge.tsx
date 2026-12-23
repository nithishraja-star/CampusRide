import React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Navigation,
  Wrench,
} from 'lucide-react';
import { BusStatus } from '../types/transit';
import { getStatusColorClasses } from '../utils/transit';

interface StatusBadgeProps {
  status: BusStatus;
  compact?: boolean;
}

export const StatusBadge: React.FC<StatusBadgeProps> = ({ status, compact = false }) => {
  const styles = getStatusColorClasses(status);

  const Icon = (() => {
    switch (status) {
      case 'On Time':
        return CheckCircle2;
      case 'Approaching':
        return Navigation;
      case 'Delayed':
        return Clock;
      case 'Breakdown':
        return Wrench;
      case 'Parked at Campus':
      default:
        return AlertTriangle;
    }
  })();

  return (
    <span
      className={`inline-flex items-center gap-1.5 border font-medium whitespace-nowrap shrink-0 ${styles.bg} ${styles.text} ${
        compact ? 'px-2 py-0.5 text-[11px] rounded-md' : 'px-2.5 py-1 text-xs rounded-md'
      }`}
    >
      <Icon className={compact ? 'w-3 h-3' : 'w-3.5 h-3.5'} strokeWidth={2} />
      <span>{status}</span>
    </span>
  );
};
