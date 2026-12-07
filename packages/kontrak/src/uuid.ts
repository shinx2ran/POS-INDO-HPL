// normalUuid (spec 1.6): SQL Connect returns UUIDs as 32 hex characters without dashes in generated
// reads; routine answers use dashes. Always compare after normalUuid.

const POLOS = /^[0-9a-fA-F]{32}$/;
const BERGARIS = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

/**
 * Lower-case with dashes for any 32-hex or dashed UUID string; any other value is returned unchanged
 * (so a zod `z.guid()` after it still refuses it).
 */
export function normalUuid(s: unknown): unknown {
  if (typeof s !== "string") return s;
  const t = s.trim();
  if (BERGARIS.test(t)) return t.toLowerCase();
  if (POLOS.test(t)) {
    const h = t.toLowerCase();
    return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
  }
  return s;
}

/** True when two UUID strings name the same id in any of the two spellings. */
export const uuidSama = (a: string, b: string): boolean => normalUuid(a) === normalUuid(b);
