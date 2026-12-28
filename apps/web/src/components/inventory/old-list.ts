import { ApiError } from "@/lib/api-client";

/** Not found, changed meanwhile, or no longer allowed for this copy. */
const REFUSED: ReadonlySet<number> = new Set([400, 404, 409]);

/**
 * True when the server refused an action on an item, so what the page shows
 * is probably old. A lost answer is not one of these: the query client itself
 * reads everything again after it (`mutationErrorEffects`).
 */
export const isOldList = (error: unknown): boolean =>
	error instanceof ApiError && REFUSED.has(error.status);
