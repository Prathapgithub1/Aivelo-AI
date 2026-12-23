export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function parseAllowedEmails(raw?: string): Set<string> {
  const allowed = new Set<string>();
  if (!raw) {
    return allowed;
  }

  for (const entry of raw.split(',')) {
    const normalized = normalizeEmail(entry);
    if (normalized) {
      allowed.add(normalized);
    }
  }

  return allowed;
}

/**
 * Fail-closed internal allowlist check: when no approved emails are configured,
 * all users are denied access.
 */
export function isEmailAllowed(email: string, allowedEmails: ReadonlySet<string>): boolean {
  if (allowedEmails.size === 0) {
    return false;
  }

  const normalized = normalizeEmail(email);
  return Boolean(normalized) && allowedEmails.has(normalized);
}
