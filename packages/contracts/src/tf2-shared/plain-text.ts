// Every text a person writes in the TF2 areas (creation names and labels,
// trading notes, comments, report details, a moderator's reason, a name tag
// read from Steam) is plain text. Screens print it as text and never as
// markup; on top of that the server refuses HTML when it is written, so no
// tag is ever stored or answered. The contract schemas use the one schema
// below and the server services assert the same rule again.

import { z } from "zod";

/** What is wrong with a text that is not plain. */
export type PlainTextProblem = "control" | "markup";

export interface PlainTextRules {
	/** Fewest characters after trimming. Default 0. */
	min?: number;
	/** One line only: no line break or tab either (names, labels). Default false. */
	singleLine?: boolean;
}

/**
 * An HTML or XML tag, comment, doctype or processing instruction: "<" right
 * before a letter, "/", "!" or "?". A bare "<" stays allowed ("under < 5
 * keys", "<3"), as does ">".
 */
const TAG = /<[a-z/!?]/iu;

/** Line breaks and tabs are fine in a note; other control characters are not. */
const LINE_CONTROLS = new Set([0x09, 0x0a, 0x0d]);

function hasControlCharacter(text: string, singleLine: boolean): boolean {
	for (const character of text) {
		const code = character.codePointAt(0) ?? 0;
		const control = code < 0x20 || (code >= 0x7f && code <= 0x9f);
		if (control && (singleLine || !LINE_CONTROLS.has(code))) {
			return true;
		}
	}
	return false;
}

/** Why `text` is not plain text, or null when it is. Markup is named first. */
export function plainTextProblem(
	text: string,
	{ singleLine = false }: Pick<PlainTextRules, "singleLine"> = {}
): PlainTextProblem | null {
	if (TAG.test(text)) {
		return "markup";
	}
	return hasControlCharacter(text, singleLine) ? "control" : null;
}

const MESSAGES: Readonly<Record<PlainTextProblem, string>> = {
	control: "Control characters are not allowed",
	markup: "Plain text only: HTML tags are not allowed",
};

/** The message a refused text gets. */
export const plainTextMessage = (problem: PlainTextProblem): string =>
	MESSAGES[problem];

/**
 * Plain text a person writes: trimmed, `min` to `max` characters, no HTML
 * tag and no control character. A refused text has one issue whose
 * `params.problem` names what is wrong.
 */
export function plainTextSchema(
	max: number,
	{ min = 0, singleLine = false }: PlainTextRules = {}
) {
	return z
		.string()
		.trim()
		.min(min)
		.max(max)
		.superRefine((text, context) => {
			const problem = plainTextProblem(text, { singleLine });
			if (problem) {
				context.addIssue({
					code: "custom",
					message: plainTextMessage(problem),
					params: { problem },
				});
			}
		});
}
