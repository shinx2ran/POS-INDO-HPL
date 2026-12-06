// Synonym groups (spec 8.5.3). Data, not code: the owner's list can replace or extend it later
// (a store setting in Phase 2); Phase 1 ships this small list. Each group is single words, already
// in normalised form (lower case, no accents). A query word that equals a member, or starts one
// (3+ letters), also finds the other members, ranked below a direct match of the same tier.
export const SINONIM_BAWAAN: readonly (readonly string[])[] = [
  ["triplek", "tripleks", "plywood", "multiplek", "multipleks"],
  ["plafon", "plafond", "plavon"],
  ["gypsum", "gipsum"],
  ["lis", "list"],
  ["sekrup", "skrup", "sekerup"],
  ["engsel", "hinge"],
];
