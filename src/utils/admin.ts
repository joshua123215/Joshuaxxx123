export const ADMIN_EMAIL = 'joshuaocansey731@gmail.com';
export const ADMIN_EMAILS = [
  'joshuaocansey731@gmail.com',
  'joshuaocansey66@gmail.com',
];

/**
 * Pure client-side admin check (zero Firebase SDK dependency).
 * Real authorization is always enforced server-side.
 */
export const isAdminUser = (user: { email?: string | null; role?: string } | null | undefined): boolean => {
  if (!user) return false;
  const email = (user.email || '').toLowerCase().trim();
  return ADMIN_EMAILS.some((e) => e.toLowerCase() === email) || user.role === 'admin';
};
