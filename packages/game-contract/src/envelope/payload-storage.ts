// Payload storage rules: what MongoDB can store as an event payload, and the
// surrogate repair that makes a stored payload equal the one answered.
import { LIMITS } from "./limits";

/**
 * Why MongoDB could not store `value` as a document field, or null: a key with
 * NUL or a leading `$`, or nesting deeper than `LIMITS.maxPayloadDepth`
 * (counted from the payload object itself = 1). Never recurses past the limit.
 */
export function payloadStorageProblem(
	value: unknown,
	depth = 1
): string | null {
	if (value === null || typeof value !== "object") {
		return null;
	}
	if (depth > LIMITS.maxPayloadDepth) {
		return `nesting deeper than ${LIMITS.maxPayloadDepth}`;
	}
	if (Array.isArray(value)) {
		for (const item of value) {
			const problem = payloadStorageProblem(item, depth + 1);
			if (problem) {
				return problem;
			}
		}
		return null;
	}
	for (const [key, item] of Object.entries(value)) {
		if (key.includes("\u0000")) {
			return "key contains NUL";
		}
		if (key.startsWith("$")) {
			return "key starts with '$'";
		}
		const problem = payloadStorageProblem(item, depth + 1);
		if (problem) {
			return problem;
		}
	}
	return null;
}

/**
 * Replace lone UTF-16 surrogates in every string and key with U+FFFD, the
 * way BSON's UTF-8 encoding stores them, so an applied result, its stored
 * copy and a duplicate answer agree. Returns `value` itself when nothing
 * changes. Call it only on a value `payloadStorageProblem` accepted.
 */
export function toWellFormedJson<T>(value: T): T {
	if (typeof value === "string") {
		return (value.isWellFormed() ? value : value.toWellFormed()) as T;
	}
	if (value === null || typeof value !== "object") {
		return value;
	}
	if (Array.isArray(value)) {
		let changed = false;
		const out = value.map((item) => {
			const next = toWellFormedJson(item);
			changed ||= next !== item;
			return next;
		});
		return (changed ? out : value) as T;
	}
	let changed = false;
	const out: Record<string, unknown> = {};
	for (const [key, item] of Object.entries(value)) {
		const k = key.isWellFormed() ? key : key.toWellFormed();
		const next = toWellFormedJson(item);
		changed ||= next !== item || k !== key;
		out[k] = next;
	}
	return (changed ? out : value) as T;
}
