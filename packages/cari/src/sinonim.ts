// Synonym groups (spec 8.5.3). Data, not code: the owner's list can replace or extend it later
// (a store setting in Phase 2); Phase 1 ships this small list. Each group is single words, already
// in normalised form (lower case, no accents). A query word that equals a member, or starts one
// (3+ letters), also finds the other members, ranked below a direct match of the same tier; a query
// word of 5+ letters within the typo limit of a member (same first letter, length within 1) finds
// them as MIRIP ("tripek" -> plywood).
export const SINONIM_BAWAAN: readonly (readonly string[])[] = [
  ["triplek", "tripleks", "triplex", "plywood", "multiplek", "multipleks", "multiplex"],
  ["plafon", "plafond", "plavon"],
  ["gypsum", "gipsum"],
  ["lis", "list"],
  ["sekrup", "skrup", "sekerup", "screw"],
  ["engsel", "hinge"],
  ["thinner", "tiner", "tinner"],
  ["papan", "board"],
  // Unit words as the counter says them (also soft after a number, normalisasi.ts SATUAN_UKUR).
  ["inch", "inci", "inchi", "dim"],
  ["mm", "mili", "milli"],
  ["cm", "senti"],
];
