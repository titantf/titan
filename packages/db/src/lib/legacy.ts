import { Schema } from "mongoose";

/**
 * Value stored in `legacyId`: the primary key of the row in the legacy MySQL
 * `titan` database (usually an INT, sometimes a VARCHAR such as a steamid or a
 * hash). Only set by import scripts; new documents leave it undefined.
 */
export type LegacyId = number | string;

const isLegacyId = (value: unknown): boolean =>
	value === undefined ||
	value === null ||
	(typeof value === "number" && Number.isFinite(value)) ||
	(typeof value === "string" && value.length > 0);

/**
 * Field definition to spread into a schema definition when you want the
 * field to show up in `InferSchemaType` (the plugin adds it either way).
 */
export const legacyField = {
	legacyId: {
		type: Schema.Types.Mixed,
		validate: {
			message: "legacyId must be a finite number or a non-empty string",
			validator: isLegacyId,
		},
	},
} as const;

/**
 * Mongoose plugin: adds `legacyId` (Number | String) with a unique partial
 * index over documents that have one. The filter is `$exists` (not `$type`):
 * the planner only uses a partial index when the query implies its filter,
 * and `{ legacyId: 10 }` implies `$exists` but not `$type`, so a `$type`
 * filter turned every legacyId lookup into a collection scan. Never store an
 * explicit `null` (leave the field unset), or two nulls would collide.
 *
 * @example
 * const schema = new Schema({ ...legacyField, title: String });
 * schema.plugin(legacyPlugin);
 */
export function legacyPlugin(schema: Schema): void {
	if (!schema.path("legacyId")) {
		schema.add(legacyField);
	}
	schema.index(
		{ legacyId: 1 },
		{
			partialFilterExpression: { legacyId: { $exists: true } },
			unique: true,
		}
	);
}

/** Validator rules `exemptLegacy` can relax. */
export type LegacyExemptRule = "required" | "min" | "maxlength";

/** True for a document imported from the legacy database (it has a legacyId). */
export const isLegacyDocument = (doc: unknown): boolean => {
	const id = (doc as { legacyId?: unknown } | null | undefined)?.legacyId;
	return id !== undefined && id !== null;
};

interface ExemptablePath {
	isRequired?: boolean;
	maxlength?: (value: number | null) => unknown;
	min?: (value: number | null) => unknown;
	options: { maxlength?: unknown; min?: unknown };
	required: (
		check: boolean | ((this: unknown) => boolean),
		message?: string
	) => unknown;
	validate: (opts: {
		message: string;
		validator: (this: unknown, value: unknown) => boolean;
	}) => unknown;
	validators: { message?: unknown; type?: string }[];
}

/**
 * Keep validators of `paths` for every new document, but not for documents
 * imported from the legacy database (`legacyId` set), whose rows never held
 * the value (rounds drawn before provably fair seeds existed) or hold one the
 * new rules reject (a box priced $0, a 68-character name). Only the listed
 * rules are relaxed, and only for imported documents.
 *
 * The TypeScript types stay as declared: code that reads such a field of an
 * imported document checks `legacyId` first, as the casino history already
 * does for seeds.
 */
export function exemptLegacy(
	schema: Schema,
	rules: Record<string, readonly LegacyExemptRule[]>
): void {
	for (const [path, list] of Object.entries(rules)) {
		const type = schema.path(path) as unknown as ExemptablePath | undefined;
		if (!type) {
			throw new Error(`exemptLegacy: unknown path ${path}`);
		}
		for (const rule of list) {
			if (rule === "required") {
				exemptRequired(type, path);
			} else {
				exemptBound(type, path, rule);
			}
		}
	}
}

/** `required` for new documents only, with the path's own message. */
function exemptRequired(type: ExemptablePath, path: string): void {
	if (!type.isRequired) {
		throw new Error(`exemptLegacy: ${path} has no required`);
	}
	const message = type.validators.find((v) => v.type === "required")?.message;
	// mongoose adds a second required validator instead of replacing the
	// first: drop the old one before adding the conditional one
	type.required(false);
	type.required(
		function (this: unknown) {
			return !isLegacyDocument(this);
		},
		typeof message === "string" ? message : undefined
	);
}

/** `min` / `maxlength` for new documents only. */
function exemptBound(
	type: ExemptablePath,
	path: string,
	rule: "maxlength" | "min"
): void {
	const bound = type.options[rule];
	const remove = type[rule];
	if (typeof bound !== "number" || !remove) {
		throw new Error(`exemptLegacy: ${path} has no ${rule}`);
	}
	remove.call(type, null);
	type.validate({
		message:
			rule === "min"
				? `Path \`{PATH}\` ({VALUE}) is less than minimum allowed value (${bound}).`
				: `Path \`{PATH}\` is longer than the maximum allowed length (${bound}).`,
		validator(this: unknown, value: unknown) {
			if (value === null || value === undefined || isLegacyDocument(this)) {
				return true;
			}
			return rule === "min"
				? Number(value) >= bound
				: String(value).length <= bound;
		},
	});
}
