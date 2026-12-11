// The `q` query parameter of a searchable list route.
import { z } from "zod";

/**
 * Words to find in a list (all of them, any order, part of a word counts).
 * Optional; the services read only the first 64 characters
 * (`searchWords`), the cap here just refuses absurd input.
 */
export const listSearchQ = z.string().max(500).default("");

/** `{ q }` alone, to `.extend` an existing query schema or use as is. */
export const listSearchQuery = z.object({ q: listSearchQ });
