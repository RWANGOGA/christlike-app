'use client';
/* ── Design-system primitives ──────────────────────────────────────
   Every page composes these instead of hand-rolling headers, cards,
   badges and buttons, so spacing/typography stay identical across
   the product. Tokens live in globals.css (@theme).               */
import Link from 'next/link';
import { Loader2, X } from 'lucide-react';
import Sidebar from './Sidebar';

/* ---------- layout ---------- */

const SHELL_WIDTH = {
  sm: 'max-w-2xl',
  md: 'max-w-3xl',
  lg: 'max-w-5xl',
  xl: 'max-w-6xl',
} as const;

export function PageShell({
  children,
  width = 'lg',
}: {
  children: React.ReactNode;
  width?: keyof typeof SHELL_WIDTH;
}) {
  return (
    <div className="flex min-h-screen">
      <Sidebar />
      <main className={`flex-1 ml-0 md:ml-64 pt-24 md:pt-12 px-4 sm:px-8 pb-24 ${SHELL_WIDTH[width]} mx-auto w-full`}>
        {children}
      </main>
    </div>
  );
}

export function PageHeader({
  eyebrow,
  title,
  subtitle,
  back,
  actions,
}: {
  eyebrow?: string;
  title: string;
  subtitle?: string;
  back?: { href: string; label: string };
  actions?: React.ReactNode;
}) {
  return (
    <header className="mb-8">
      {back && (
        <Link href={back.href} prefetch={false} className="inline-flex items-center gap-1.5 text-sm text-ink/55 hover:text-ink mb-4 transition">
          ← {back.label}
        </Link>
      )}
      {eyebrow && (
        <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-gold-deep mb-1.5">{eyebrow}</p>
      )}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="min-w-0">
          <h1 className="font-display text-3xl md:text-4xl text-ink leading-tight">{title}</h1>
          {subtitle && <p className="text-ink/50 mt-2 text-sm md:text-base max-w-xl">{subtitle}</p>}
        </div>
        {actions && <div className="flex items-center gap-2 flex-shrink-0">{actions}</div>}
      </div>
    </header>
  );
}

export function SectionHeading({ title, right }: { title: string; right?: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between mb-4">
      <h2 className="font-display text-xl text-ink">{title}</h2>
      {right}
    </div>
  );
}

/* ---------- surfaces ---------- */

export function Card({
  children,
  className = '',
  as: Tag = 'div',
}: {
  children: React.ReactNode;
  className?: string;
  as?: 'div' | 'section' | 'article' | 'li';
}) {
  return (
    <Tag className={`bg-white rounded-2xl border border-ink/8 shadow-sm ${className}`}>
      {children}
    </Tag>
  );
}

/* ---------- buttons (class recipes) ---------- */

const BTN_BASE =
  'inline-flex items-center justify-center gap-2 rounded-xl text-sm font-medium transition disabled:opacity-50 disabled:cursor-not-allowed';

export function btn(variant: 'primary' | 'gold' | 'secondary' | 'ghost' | 'danger' = 'primary', extra = '') {
  const styles = {
    primary: 'bg-ink text-cream hover:bg-night',
    gold: 'bg-gold text-night hover:bg-gold/85 font-semibold',
    secondary: 'border border-ink/15 text-ink hover:bg-ink/5',
    ghost: 'text-ink/60 hover:text-ink hover:bg-ink/5',
    danger: 'text-red-600 border border-red-200 hover:bg-red-50',
  }[variant];
  return `${BTN_BASE} ${styles} ${extra}`;
}

/* ---------- badges ---------- */

const BADGE_TONES = {
  neutral: 'bg-ink/5 text-ink/55 border-ink/10',
  gold: 'bg-gold/15 text-gold-deep border-gold/30',
  green: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  red: 'bg-red-50 text-red-700 border-red-200',
  dark: 'bg-ink text-cream border-ink',
} as const;

export function Badge({
  children,
  tone = 'neutral',
  className = '',
}: {
  children: React.ReactNode;
  tone?: keyof typeof BADGE_TONES;
  className?: string;
}) {
  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-full border ${BADGE_TONES[tone]} ${className}`}>
      {children}
    </span>
  );
}

/* ---------- forms ---------- */

export const inputCls =
  'w-full px-4 py-3 rounded-xl border border-ink/15 text-sm bg-white placeholder:text-ink/35 focus:outline-none focus:border-gold focus:ring-2 focus:ring-gold/20 transition';

export const textareaCls = `${inputCls} resize-y`;

export function Field({
  label,
  hint,
  required,
  children,
}: {
  label: string;
  hint?: string;
  required?: boolean;
  children: React.ReactNode;
}) {
  return (
    <label className="block">
      <span className="block text-sm font-medium text-ink/75 mb-1.5">
        {label}
        {required && <span className="text-gold-deep"> *</span>}
      </span>
      {children}
      {hint && <span className="block text-xs text-ink/40 mt-1.5">{hint}</span>}
    </label>
  );
}

/* ---------- feedback ---------- */

export function Spinner({ className = '' }: { className?: string }) {
  return <Loader2 className={`animate-spin text-ink/40 ${className || 'w-6 h-6'}`} />;
}

export function PageSpinner() {
  return (
    <div className="flex items-center justify-center min-h-screen">
      <Spinner className="w-8 h-8" />
    </div>
  );
}

export function EmptyState({
  icon: Icon,
  title,
  message,
  action,
}: {
  icon: React.ElementType;
  title: string;
  message?: string;
  action?: React.ReactNode;
}) {
  return (
    <Card className="px-6 py-14 text-center">
      <div className="w-14 h-14 rounded-2xl bg-gold/12 flex items-center justify-center mx-auto mb-4">
        <Icon className="w-7 h-7 text-gold" strokeWidth={1.5} />
      </div>
      <p className="font-display text-lg text-ink">{title}</p>
      {message && <p className="text-sm text-ink/50 mt-1.5 max-w-sm mx-auto">{message}</p>}
      {action && <div className="flex flex-col sm:flex-row items-center justify-center gap-3 mt-6">{action}</div>}
    </Card>
  );
}

export function Alert({ tone = 'gold', children }: { tone?: 'gold' | 'red' | 'green'; children: React.ReactNode }) {
  const cls = {
    gold: 'bg-gold/10 border-gold/25 text-gold-deep',
    red: 'bg-red-50 border-red-200 text-red-700',
    green: 'bg-emerald-50 border-emerald-200 text-emerald-700',
  }[tone];
  return <p className={`text-sm border rounded-xl px-4 py-3 ${cls}`}>{children}</p>;
}

/* ---------- overlay ---------- */

export function Modal({
  open,
  onClose,
  title,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
}) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 p-0 sm:p-4" onClick={onClose}>
      <div
        className="bg-white w-full sm:max-w-lg rounded-t-2xl sm:rounded-2xl shadow-xl max-h-[85vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-ink/8 sticky top-0 bg-white rounded-t-2xl">
          <h2 className="font-display text-lg text-ink">{title}</h2>
          <button onClick={onClose} className="p-1.5 rounded-lg text-ink/40 hover:bg-ink/5 transition" aria-label="Close">
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="p-5">{children}</div>
      </div>
    </div>
  );
}

/* ---------- navigation bits ---------- */

export function Tabs({
  tabs,
  active,
  onChange,
}: {
  tabs: { key: string; label: string; icon?: React.ElementType }[];
  active: string;
  onChange: (key: string) => void;
}) {
  return (
    <div className="flex gap-1.5 bg-white border border-ink/10 rounded-xl p-1.5 w-fit max-w-full overflow-x-auto scrollbar-hide">
      {tabs.map((t) => {
        const Icon = t.icon;
        return (
          <button
            key={t.key}
            onClick={() => onChange(t.key)}
            className={`flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-medium whitespace-nowrap transition ${
              active === t.key ? 'bg-ink text-cream' : 'text-ink/55 hover:bg-ink/5'
            }`}
          >
            {Icon && <Icon className="w-4 h-4" />}
            {t.label}
          </button>
        );
      })}
    </div>
  );
}

export function Chip({ label, active, onClick }: { label: string; active: boolean; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className={`px-3.5 py-1.5 rounded-full text-xs font-medium transition ${
        active ? 'bg-gold text-night' : 'bg-white text-ink/55 border border-ink/10 hover:border-gold/50'
      }`}
    >
      {label}
    </button>
  );
}

/* ---------- stat tile ---------- */

export function StatTile({
  icon: Icon,
  iconTone = 'bg-gold/12 text-gold',
  label,
  value,
  caption,
}: {
  icon: React.ElementType;
  iconTone?: string;
  label: string;
  value: React.ReactNode;
  caption?: string;
}) {
  return (
    <Card className="p-6">
      <div className="flex items-center gap-3 mb-5">
        <div className={`w-10 h-10 rounded-xl flex items-center justify-center ${iconTone}`}>
          <Icon className="w-5 h-5" strokeWidth={1.75} />
        </div>
        <h3 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-ink/45">{label}</h3>
      </div>
      <p className="text-3xl font-semibold text-ink tabular-nums leading-none">{value}</p>
      {caption && <p className="text-xs text-ink/40 mt-2">{caption}</p>}
    </Card>
  );
}
