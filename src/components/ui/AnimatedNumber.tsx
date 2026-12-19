import { useEffect, useState } from 'react';
import { formatCurrency, formatNumber } from '../../utils/format';

interface AnimatedNumberProps {
  value: number;
  format?: 'number' | 'currency';
  className?: string;
}

export function AnimatedNumber({
  value,
  format = 'number',
  className = '',
}: AnimatedNumberProps) {
  const [display, setDisplay] = useState(value);

  useEffect(() => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) {
      setDisplay(value);
      return;
    }

    const startValue = display;
    const delta = value - startValue;
    if (Math.abs(delta) < 0.01) {
      setDisplay(value);
      return;
    }

    const duration = 380;
    const startTime = performance.now();
    let frameId = 0;

    const tick = (now: number) => {
      const progress = Math.min(1, (now - startTime) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      setDisplay(startValue + delta * eased);
      if (progress < 1) {
        frameId = requestAnimationFrame(tick);
      } else {
        setDisplay(value);
      }
    };

    frameId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frameId);
    // Intentionally animate from current rendered value toward new target value
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  const rounded = Math.round(display);
  return (
    <span className={`tabular-nums ${className}`}>
      {format === 'currency' ? formatCurrency(rounded) : formatNumber(rounded)}
    </span>
  );
}
