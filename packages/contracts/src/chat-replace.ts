// Chat replacements (titantf/titan#177): words staff swap in chat, in game and
// on the website. The stored line stays as the player typed it, so staff can
// still see it; the swap happens each time a line is shown. Staff keep the
// rules on /admin/chat-replace.
//
// Matching is plain text, never a regular expression, so no rule can make a
// line slow to read. The game does the same in titan-chat/replace-pure.sp;
// scripts/game/chat-replace.test.ts keeps the two in step.
import { z } from "zod";

import { CHAT_MESSAGE_MAX } from "./chat-limits";
import { byteLength, hasHiddenCharacter } from "./sponsor-lines";

/**
 * - `contains`: every place the text stands, also inside a word.
 * - `word`: only where it stands as a whole word, so "ass" leaves "class" alone.
 * - `exact`: only when it is the whole message.
 * All three ignore capital letters.
 */
export const CHAT_REPLACE_MODES = ["contains", "word", "exact"] as const;
export type ChatReplaceMode = (typeof CHAT_REPLACE_MODES)[number];

export const CHAT_REPLACE_MODE_TEXT: Record<
	ChatReplaceMode,
	{ hint: string; label: string }
> = {
	contains: {
		hint: "Every place it stands, also inside a longer word.",
		label: "Contains",
	},
	exact: {
		hint: "Only when the message is nothing else.",
		label: "Whole message",
	},
	word: {
		hint: "Only as a word of its own, so longer words stay as they are.",
		label: "Whole word",
	},
};

/** Longest texts in bytes: titan-chat/replace-pure.sp reads the same sizes. */
export const CHAT_REPLACE_LIMITS = {
	pattern: 64,
	replacement: 128,
	/** Rules in the list: every chat line is read once per rule. */
	rules: 200,
} as const;

/** What the matcher needs of a rule. */
export interface ChatReplaceMatcher {
	mode: ChatReplaceMode;
	pattern: string;
	replacement: string;
}

/** A place in the text that no rule changes, such as an @mention. */
export interface ChatReplaceSpan {
	length: number;
	start: number;
}

export interface ChatReplaced<S extends ChatReplaceSpan> {
	message: string;
	/** The kept places, where they are in `message` now. */
	spans: S[];
}

/** A stretch of the line: free text, or a kept place. */
interface Part<S> {
	span?: S;
	text: string;
}

const WORD_CHARACTER = /[\p{L}\p{N}_]/u;
const isWordCharacter = (character: string | undefined): boolean =>
	character !== undefined && WORD_CHARACTER.test(character);

/**
 * `indexOf` that ignores capital letters. Lower case keeps the length of
 * almost every text; where it does not ("İ"), each place is compared alone.
 */
function finder(text: string, pattern: string) {
	const wanted = pattern.toLowerCase();
	const lower = text.toLowerCase();
	if (lower.length === text.length && wanted.length === pattern.length) {
		return (from: number): number => lower.indexOf(wanted, from);
	}
	return (from: number): number => {
		for (let at = from; at + pattern.length <= text.length; at += 1) {
			if (text.slice(at, at + pattern.length).toLowerCase() === wanted) {
				return at;
			}
		}
		return -1;
	};
}

/**
 * One rule over one stretch of free text. `before` and `after` are the
 * characters next to it. What a rule wrote is not read again by that rule.
 */
function replaceIn(
	text: string,
	rule: ChatReplaceMatcher,
	before: string | undefined,
	after: string | undefined
): string {
	const { length } = rule.pattern;
	const find = finder(text, rule.pattern);
	let out = "";
	let done = 0;
	let at = find(0);
	while (at >= 0) {
		const end = at + length;
		const inWord =
			rule.mode === "word" &&
			(isWordCharacter(text[at - 1] ?? before) ||
				isWordCharacter(text[end] ?? after));
		if (inWord) {
			at = find(at + 1);
			continue;
		}
		out += text.slice(done, at) + rule.replacement;
		done = end;
		at = find(end);
	}
	return out + text.slice(done);
}

const joined = (parts: readonly Part<unknown>[]): string =>
	parts.map((part) => part.text).join("");

/** The line cut at its kept places. Places that overlap or do not fit are dropped. */
function partsOf<S extends ChatReplaceSpan>(
	message: string,
	spans: readonly S[]
): Part<S>[] {
	const parts: Part<S>[] = [];
	let end = 0;
	for (const span of [...spans].sort((a, b) => a.start - b.start)) {
		const stop = span.start + span.length;
		if (span.start < end || span.length < 1 || stop > message.length) {
			continue;
		}
		parts.push({ text: message.slice(end, span.start) });
		parts.push({ span, text: message.slice(span.start, stop) });
		end = stop;
	}
	parts.push({ text: message.slice(end) });
	return parts;
}

/** At most `max` characters, without half a mention or half an emoji at the end. */
function cut<S>(parts: Part<S>[], max: number): Part<S>[] {
	const kept: Part<S>[] = [];
	let left = max;
	for (const part of parts) {
		if (part.text.length <= left) {
			kept.push(part);
			left -= part.text.length;
			continue;
		}
		if (!part.span) {
			const text = part.text.slice(0, left);
			kept.push({ text: text.isWellFormed() ? text : text.slice(0, -1) });
		}
		break;
	}
	return kept;
}

/**
 * `message` as others read it: every rule in order. `spans` keep their text
 * and come back at their new place; only an `exact` rule replaces them too.
 * No line grows past the longest message the chat takes.
 */
export function replaceChat<S extends ChatReplaceSpan>(
	message: string,
	rules: readonly ChatReplaceMatcher[],
	spans: readonly S[] = []
): ChatReplaced<S> {
	const max = Math.max(message.length, CHAT_MESSAGE_MAX);
	let parts = partsOf(message, spans);
	for (const rule of rules) {
		if (rule.mode === "exact") {
			if (joined(parts).trim().toLowerCase() === rule.pattern.toLowerCase()) {
				parts = [{ text: rule.replacement }];
			}
			continue;
		}
		parts = cut(
			parts.map((part, i) =>
				part.span
					? part
					: {
							text: replaceIn(
								part.text,
								rule,
								parts[i - 1]?.text.at(-1),
								parts[i + 1]?.text.at(0)
							),
						}
			),
			max
		);
	}
	let start = 0;
	const moved: S[] = [];
	for (const { span, text } of parts) {
		if (span) {
			moved.push({ ...span, start });
		}
		start += text.length;
	}
	return { message: joined(parts), spans: moved };
}

/* --------------------------------- schemas --------------------------------- */

/** What the game chat reads as colours: `{red}`, `#FFD700` and `\x07`. */
const MARKUP = /[{}\\]|#[0-9a-f]{6}/i;

const plainText = (max: number, empty: string) => {
	const tooLong = `Use at most ${max} characters. Accents and emoji count for more than one.`;
	return z
		.string()
		.trim()
		.min(1, empty)
		.max(max, tooLong)
		.refine((v) => byteLength(v) <= max, tooLong)
		.refine((v) => !hasHiddenCharacter(v), "Use one line of plain text.");
};

const modeSchema = z.enum(CHAT_REPLACE_MODES);

/** A whole rule: what staff send to add one. */
export const chatReplaceInputSchema = z.object({
	enabled: z.boolean(),
	mode: modeSchema,
	pattern: plainText(CHAT_REPLACE_LIMITS.pattern, "Enter the text to swap."),
	replacement: plainText(
		CHAT_REPLACE_LIMITS.replacement,
		"Enter what others read. To hide a word, use ***."
	).refine((v) => !MARKUP.test(v), "Leave out colour codes."),
});
export type ChatReplaceInput = z.infer<typeof chatReplaceInputSchema>;

/**
 * A change of a rule: only what is sent changes, so the switch sends `enabled`
 * alone. `version` is the rule's `updatedAt` when the form was opened; with it,
 * a save over somebody else's change is refused.
 */
export const chatReplaceChangeSchema = chatReplaceInputSchema
	.partial()
	.extend({ version: z.iso.datetime().optional() })
	.refine(
		({ version: _version, ...change }) =>
			Object.values(change).some((value) => value !== undefined),
		"Send what to change."
	);
export type ChatReplaceChange = z.infer<typeof chatReplaceChangeSchema>;

const staffNameSchema = z.object({ id: z.string(), name: z.string() });

export const chatReplaceRuleSchema = z.object({
	/** Null once that account is gone. */
	changedBy: staffNameSchema.nullable(),
	enabled: z.boolean(),
	id: z.string(),
	mode: modeSchema,
	pattern: z.string(),
	replacement: z.string(),
	updatedAt: z.string(),
});
export type ChatReplaceRule = z.infer<typeof chatReplaceRuleSchema>;

/** Every rule in the order they run: oldest first. */
export const chatReplaceRulesSchema = z.object({
	items: z.array(chatReplaceRuleSchema),
});
export type ChatReplaceRules = z.infer<typeof chatReplaceRulesSchema>;
