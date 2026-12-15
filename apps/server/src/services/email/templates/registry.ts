import type { z } from "zod";

import type { RenderedEmail } from "../types";
import type { EmailContext } from "./layout";

/** One template: validated data + context in, subject, html and text out. */
export type Template = (data: unknown, ctx: EmailContext) => RenderedEmail;

/** The data handed to a template does not have the shape it needs. */
export class EmailDataError extends Error {
	readonly code = "EMAIL_DATA_INVALID";
	readonly issues: readonly { message: string; path: PropertyKey[] }[];
	readonly kind: string;

	constructor(
		kind: string,
		issues: readonly { message: string; path: PropertyKey[] }[]
	) {
		super(
			`Invalid data for the ${kind} email: ${issues
				.map((i) => `${i.path.map(String).join(".") || "(root)"} ${i.message}`)
				.join("; ")}`
		);
		this.name = "EmailDataError";
		this.issues = issues;
		this.kind = kind;
	}
}

/** Data in the shape `schema` wants, or EmailDataError naming the kind. */
export function parseData<T extends z.ZodType>(
	kind: string,
	schema: T,
	data: unknown
): z.infer<T> {
	const result = schema.safeParse(data);
	if (!result.success) {
		throw new EmailDataError(kind, result.error.issues);
	}
	return result.data;
}
