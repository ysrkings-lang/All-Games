// The permanent customer ID ("YG" + 6 digits, from YG100001). The DATABASE makes the IDs (migration 0018: a sequence and a column default).
// Nothing in the app ever invents one: this file only recognises, cleans and searches for them.

export const CUSTOMER_ID_PATTERN = /^YG[0-9]{6}$/;
export const isCustomerId = (v: unknown): v is string => typeof v === 'string' && CUSTOMER_ID_PATTERN.test(v);
/** What an admin typed in a search box: spaces removed, upper case ("yg 100023" -> "YG100023"). */
export const normaliseCustomerId = (text: string): string => text.replace(/\s+/g, '').toUpperCase();

/** The customer ID of a profile row, or null when the row has none (before the migration is applied, or an unexpected value). */
export function customerIdOf(row: unknown): string | null {
  const v = (row as { customer_id?: unknown } | null | undefined)?.customer_id;
  return isCustomerId(v) ? v : null;
}

/**
 * Search filters (PostgREST `or(...)` parts) for the admin Players and Logins search boxes. `term` must already be cleaned of filter characters.
 *  - A full ID ("YG100023") finds exactly that player and nothing else.
 *  - The start of an ID ("YG1000") finds the players whose ID begins with it, next to the usual name matches.
 *  - Anything else: by name, or by exact player id when it is a uuid.
 */
export function playerSearchFilters(term: string, isUuid: boolean): string[] {
  const id = normaliseCustomerId(term);
  if (CUSTOMER_ID_PATTERN.test(id)) return [`customer_id.eq.${id}`];
  const filters = [`display_name.ilike.*${term}*`];
  if (isUuid) filters.push(`id.eq.${term}`);
  if (/^YG[0-9]{1,5}$/.test(id)) filters.push(`customer_id.ilike.${id}*`);
  return filters;
}

/** A database error that only means "the customer_id column does not exist yet" (the migration is not applied). */
export const isMissingCustomerIdColumn = (error: { code?: string; message?: string } | null | undefined): boolean =>
  !!error && (error.code === '42703' || /customer_id/.test(error.message ?? '') && /does not exist|column/i.test(error.message ?? ''));
