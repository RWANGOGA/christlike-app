'use client';
import { useEffect, useRef, useState } from 'react';

/**
 * Reveal — fades and rises its children in when they scroll into view.
 * By default it also fades back out when they leave the viewport, so the
 * element "keeps fading and coming back" as the user scrolls. Pass once
 * to reveal it only the first time. Honors prefers-reduced-motion.
 */
export default function Reveal({
  children,
  delay = 0,
  once = false,
  className = '',
}: {
  children: React.ReactNode;
  delay?: number;
  once?: boolean;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    // Respect users who prefer reduced motion — show immediately, no animation.
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setVisible(true);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setVisible(true);
            if (once) observer.unobserve(entry.target);
          } else if (!once) {
            setVisible(false); // fade back out so it can re-enter again
          }
        }
      },
      { threshold: 0.15, rootMargin: '0px 0px -8% 0px' }
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, [once]);

  return (
    <div
      ref={ref}
      className={`transition-all duration-700 ease-out will-change-transform motion-reduce:transition-none ${
        visible ? 'translate-y-0 opacity-100' : 'translate-y-6 opacity-0'
      } ${className}`}
      style={{ transitionDelay: `${visible ? delay : 0}ms` }}
    >
      {children}
    </div>
  );
}
