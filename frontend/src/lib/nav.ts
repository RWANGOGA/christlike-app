// Shared navigation constants for the public chrome (Header / Footer).
// These routes belong to the authenticated app and render their own
// Sidebar, so the global marketing Header/Footer must never appear on them.
export const APP_ROUTES = [
  '/dashboard',
  '/admin',
  '/bible',
  '/devotions',
  '/sermons',
  '/facts',
  '/prayer',
  '/notes',
  '/leaderboard',
  '/settings',
  '/chat',
  '/music',
  '/testimonies',
  '/highlights',
  '/lessons',
  '/plans',
  '/notifications',
  '/reset-password',
] as const;

// True when the current pathname is inside the authenticated app shell.
export function isAppRoute(pathname: string | null | undefined): boolean {
  if (!pathname) return false;
  return APP_ROUTES.some((route) => pathname === route || pathname.startsWith(`${route}/`));
}
