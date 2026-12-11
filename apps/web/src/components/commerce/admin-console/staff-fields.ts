// Pure input rules of the staff console forms (unit-tested in staff-fields.test.ts).
import { dollarsToCents } from "@hype/contracts/money";

export type FieldKind = "text" | "integer" | "dollars";

export interface FieldSpec {
	/** dollars: typed as $ in the UI, sent as integer cents. */
	kind?: FieldKind;
	label: string;
	name: string;
	placeholder?: string;
}

const INTEGER = /^\d+$/u;

/** A whole number typed by staff, or undefined. */
export function parseWhole(raw: string): number | undefined {
	const value = raw.trim();
	return INTEGER.test(value) ? Number(value) : undefined;
}

/** Dollars typed by staff as integer cents ("0" is free), or undefined. */
export function parseCents(raw: string): number | undefined {
	const value = raw.trim();
	if (value === "0") {
		return 0;
	}
	return dollarsToCents(value) ?? undefined;
}

/** UI value to wire value (integers; money in cents), or undefined when invalid. */
export function toWire(
	kind: FieldKind,
	raw: string
): string | number | undefined {
	if (kind === "text") {
		return raw.trim();
	}
	return kind === "integer" ? parseWhole(raw) : parseCents(raw);
}

/**
 * The request body of a staff form: `extra` plus every field on the wire, or
 * the label of the first field that does not parse.
 */
export function buildBody(
	fields: FieldSpec[],
	values: Record<string, string>,
	extra?: Record<string, unknown>
): { body: Record<string, unknown> } | { invalid: string } {
	const body: Record<string, unknown> = { ...extra };
	for (const f of fields) {
		const value = toWire(f.kind ?? "text", values[f.name] ?? "");
		if (value === undefined) {
			return { invalid: f.label };
		}
		body[f.name] = value;
	}
	return { body };
}
