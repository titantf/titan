/**
 * Idempotency standard (see docs/CONVENTIONS.md → "Idempotency").
 *
 * Clients send `Idempotency-Key: <uuid>` on every mutation (POST/PUT/PATCH/
 * DELETE). One key = one logical attempt: reuse the same key when retrying
 * the same request after a network failure or 5xx, use a fresh key for a new
 * action. Routes that opt in with `idempotent()` replay the stored response for
 * an exact retry, so a retry after a lost response returns the original
 * result instead of an error or a second charge.
 */

export const IDEMPOTENCY_HEADER = "Idempotency-Key";
/** Response header set on a replayed response. */
export const IDEMPOTENT_REPLAY_HEADER = "Idempotent-Replayed";

const UUID_RE =
	/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;

export const isIdempotencyKey = (value: unknown): value is string =>
	typeof value === "string" && UUID_RE.test(value);

const VARIANT = "89ab";

/** RFC 4122 v4 UUID; uses `crypto.randomUUID` when available (browsers, Bun, Hermes polyfills). */
export function newIdempotencyKey(): string {
	const c = (globalThis as { crypto?: Crypto }).crypto;
	if (typeof c?.randomUUID === "function") {
		return c.randomUUID();
	}
	const bytes = new Uint8Array(16);
	if (typeof c?.getRandomValues === "function") {
		c.getRandomValues(bytes);
	} else {
		bytes.forEach((_, i) => {
			bytes[i] = Math.floor(Math.random() * 256);
		});
	}
	const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join(
		""
	);
	const variant = VARIANT[(bytes[8] ?? 0) % 4] ?? "8";
	return [
		hex.slice(0, 8),
		hex.slice(8, 12),
		`4${hex.slice(13, 16)}`,
		`${variant}${hex.slice(17, 20)}`,
		hex.slice(20, 32),
	].join("-");
}

const MUTATING = new Set(["POST", "PUT", "PATCH", "DELETE"]);

/** True for methods that should carry an `Idempotency-Key`. */
export const isMutation = (method: string): boolean =>
	MUTATING.has(method.toUpperCase());
