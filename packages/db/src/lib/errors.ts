/** MongoDB duplicate-key error code (unique index violation). */
export const DUPLICATE_KEY_CODE = 11_000;

/**
 * True for a unique-index violation (`E11000`) thrown by a write, bulk write
 * or transaction. The one shared check — do not re-declare it per package.
 */
export const isDuplicateKeyError = (error: unknown): boolean =>
	typeof error === "object" &&
	error !== null &&
	(error as { code?: unknown }).code === DUPLICATE_KEY_CODE;
