// Minimal valid sample values from the request JSON Schemas of
// /api/openapi.json, so probes get past `validate()` and reach the handler's
// ownership checks. Test-only.
type Schema = Record<string, unknown>;

const OBJECT_ID = "0123456789abcdef01234567";
const NUMERIC_PATTERN_RE = /^\^\\d|\[0-9\]/u;

function sampleString(s: Schema): string {
	const pattern = typeof s.pattern === "string" ? s.pattern : "";
	if (pattern.includes("a-f0-9") && pattern.includes("24")) {
		return OBJECT_ID;
	}
	if (pattern.includes("7656119")) {
		return "76561198000000001";
	}
	if (s.format === "uuid") {
		return crypto.randomUUID();
	}
	if (s.format === "uri" || s.format === "url") {
		return "https://example.com/authz";
	}
	if (s.format === "date-time") {
		return new Date(Date.now() + 86_400_000).toISOString();
	}
	if (s.format === "email") {
		return "authz@example.com";
	}
	if (NUMERIC_PATTERN_RE.test(pattern)) {
		return "1";
	}
	const min = typeof s.minLength === "number" ? s.minLength : 1;
	const max = typeof s.maxLength === "number" ? s.maxLength : 64;
	const base = "authz probe text that is long enough for minimums ";
	let out = base;
	while (out.length < min) {
		out += base;
	}
	return out.slice(0, Math.max(min, Math.min(max, 24)));
}

/** The schema a union/intersection resolves to (prefers a non-null, non-empty branch). */
function branchOf(schema: Schema): Schema | null {
	for (const key of ["anyOf", "oneOf"] as const) {
		const options = schema[key];
		if (Array.isArray(options) && options.length) {
			return (
				(options as Schema[]).find(
					(o) => o.type !== "null" && !(o.const === "" || o.const === null)
				) ?? (options[0] as Schema)
			);
		}
	}
	if (Array.isArray(schema.allOf) && schema.allOf.length) {
		return schema.allOf[0] as Schema;
	}
	return null;
}

function sampleObject(schema: Schema, depth: number): Record<string, unknown> {
	const props = (schema.properties ?? {}) as Record<string, Schema>;
	const required = new Set((schema.required as string[] | undefined) ?? []);
	const out: Record<string, unknown> = {};
	for (const [k, v] of Object.entries(props)) {
		if (required.has(k)) {
			out[k] = sample(v, depth + 1);
		}
	}
	// An all-optional body (PATCH): send its first field so the edit runs.
	const [first] = Object.entries(props);
	if (Object.keys(out).length === 0 && first) {
		out[first[0]] = sample(first[1], depth + 1);
	}
	return out;
}

function sampleNumber(schema: Schema): number {
	let min = 1;
	if (typeof schema.minimum === "number") {
		min = schema.minimum;
	} else if (typeof schema.exclusiveMinimum === "number") {
		min = schema.exclusiveMinimum + 1;
	}
	const mult = typeof schema.multipleOf === "number" ? schema.multipleOf : 1;
	return Math.max(min, mult);
}

export function sample(schema: Schema | undefined, depth = 0): unknown {
	if (!schema || depth > 6) {
		return undefined;
	}
	if ("const" in schema) {
		return schema.const;
	}
	if (Array.isArray(schema.enum) && schema.enum.length) {
		return schema.enum[0];
	}
	const branch = branchOf(schema);
	if (branch) {
		return sample(branch, depth + 1);
	}
	const type = Array.isArray(schema.type) ? schema.type[0] : schema.type;
	switch (type) {
		case "object":
			return sampleObject(schema, depth);
		case "array": {
			const min = typeof schema.minItems === "number" ? schema.minItems : 1;
			const item = sample(schema.items as Schema, depth + 1);
			return Array.from({ length: Math.max(1, min) }, () => item);
		}
		case "integer":
		case "number":
			return sampleNumber(schema);
		case "boolean":
			return true;
		case "string":
			return sampleString(schema);
		default:
			return {};
	}
}

/** Fill `{ "": schemaFor(param) }` — replace ObjectId-shaped fields with `id`. */
export function withIds(value: unknown, id: string): unknown {
	if (value === OBJECT_ID) {
		return id;
	}
	if (Array.isArray(value)) {
		return value.map((v) => withIds(v, id));
	}
	if (value && typeof value === "object") {
		return Object.fromEntries(
			Object.entries(value).map(([k, v]) => [k, withIds(v, id)])
		);
	}
	return value;
}
