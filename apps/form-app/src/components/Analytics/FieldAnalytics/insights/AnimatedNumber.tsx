import React, { useEffect, useRef, useState } from 'react';
import { usePrefersReducedMotion } from './usePrefersReducedMotion';

interface Props {
  value: number;
  /** Tween length in ms. */
  duration?: number;
  format?: (n: number) => string;
}

/**
 * Number that eases to its new value when live data changes. Renders the exact value immediately
 * on mount and whenever the user prefers reduced motion, so it never hides or delays information.
 */
export const AnimatedNumber: React.FC<Props> = ({ value, duration = 450, format }) => {
  const reduced = usePrefersReducedMotion();
  const [shown, setShown] = useState(value);
  const fromRef = useRef(value);

  useEffect(() => {
    if (reduced || typeof requestAnimationFrame !== 'function' || fromRef.current === value) {
      fromRef.current = value;
      setShown(value);
      return undefined;
    }
    const from = fromRef.current;
    const start = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const p = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - p, 3);
      const current = Math.round(from + (value - from) * eased);
      fromRef.current = current;
      setShown(current);
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, duration, reduced]);

  const text = format ? format(shown) : shown.toLocaleString();
  return <span data-value={value}>{text}</span>;
};
