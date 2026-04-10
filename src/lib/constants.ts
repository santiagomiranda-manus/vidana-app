/** IANA timezone used throughout the app for date formatting */
export const APP_TIMEZONE = 'America/Mexico_City';

/**
 * Roles that have full admin-level access to all pages and features.
 * Use `isAdminRole(role)` to check membership.
 */
export const ADMIN_ROLES = ['admin', 'coo', 'finanzas', 'ceo', 'accionista'] as const;

/** Returns true if the given role has admin-level permissions */
export function isAdminRole(role: string | undefined | null): boolean {
  return !!role && (ADMIN_ROLES as readonly string[]).includes(role);
}
