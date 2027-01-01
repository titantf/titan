// The text of edited and deleted messages in the message log: an embed field
// holds 1024 characters, a message up to 4000. A text that is gone from Discord
// is shown whole, over several fields or posts. Of a long edited message the log
// shows the part from the first change on, all of the new text, so nothing added
// is hidden.
import { field } from "./dm-reply";
import { clip } from "./text";

/** Characters an embed field holds. */
export const TEXT_MAX = 1024;
/** Unchanged text shown before the change. */
const LEAD = 100;
/** Fields one text may fill: together they hold a whole message. */
const MAX_FIELDS = 4;
/** Fields of an edit, old and new text together: an embed holds 6000 characters. */
const EDIT_FIELDS = 5;
/** Characters of a post's text, and the posts one bulk delete may fill. */
const DESCRIPTION_MAX = 4000;
const MAX_PARTS = 10;
/** Files one message holds, and the characters shown of a name: all fit in a field. */
const MAX_FILES = 10;
const FILE_NAME_MAX = 80;

export const NO_TEXT = "*No text*";
const NOT_IN_MEMORY =
	"*Not in memory: sent before the bot started or long ago*";

interface Field {
	name: string;
	value: string;
}

/** `at`, or one less where a cut would split an emoji. */
function cutAt(text: string, at: number): number {
	const code = text.charCodeAt(at);
	return at > 0 && code >= 0xdc_00 && code <= 0xdf_ff ? at - 1 : at;
}

const from = (text: string, start: number): string =>
	start > 0 ? `…${text.slice(cutAt(text, start))}` : text;

/** Both texts from shortly before their first difference; whole when both are short. */
function changedPart(
	before: string,
	after: string
): { after: string; before: string } {
	if (before.length <= TEXT_MAX && after.length <= TEXT_MAX) {
		return { after, before };
	}
	let same = 0;
	while (same < before.length && before[same] === after[same]) {
		same += 1;
	}
	const start = Math.max(0, same - LEAD);
	return { after: from(after, start), before: from(before, start) };
}

/** The names of a message's files; empty when it has none. */
export function fileNames(message: unknown): string {
	const files = field(message, "attachments");
	return (Array.isArray(files) ? files.slice(0, MAX_FILES) : [])
		.map((file) => String(field(file, "filename") ?? "file"))
		.map((name) => `\`${clip(name.replaceAll("`", ""), FILE_NAME_MAX)}\``)
		.join(", ");
}

/** `text` in pieces that each fit in a field; none for an empty text. */
function fieldPieces(text: string): string[] {
	const pieces: string[] = [];
	let at = 0;
	while (at < text.length) {
		const end = cutAt(text, at + TEXT_MAX);
		pieces.push(text.slice(at, end));
		at = end;
	}
	return pieces.filter((piece) => piece.trim());
}

/** `text` as at most `most` fields; it ends with an ellipsis when it was longer. */
export function textFields(
	name: string,
	text: string,
	most = MAX_FIELDS
): Field[] {
	// One less per field: a piece ends a character early next to an emoji.
	const [first = NO_TEXT, ...rest] = fieldPieces(
		clip(text, most * (TEXT_MAX - 1))
	);
	return [
		{ name, value: first },
		...rest.map((value) => ({ name: `${name}, continued`, value })),
	];
}

/** The fields of an edit: the old text (null: not in memory) and the new one. */
export function editFields(before: string | null, after: string): Field[] {
	const changed = changedPart(before ?? "", after);
	const now = textFields("After", changed.after);
	const old =
		before === null
			? [{ name: "Before", value: NOT_IN_MEMORY }]
			: textFields("Before", changed.before, EDIT_FIELDS - now.length);
	return [...old, ...now];
}

/** `text` in pieces that each fit in a post, cut between two lines when it can. */
function postPieces(text: string): string[] {
	const pieces: string[] = [];
	let at = 0;
	while (text.length - at > DESCRIPTION_MAX) {
		const lineEnd = text.lastIndexOf("\n", at + DESCRIPTION_MAX);
		if (lineEnd > at) {
			pieces.push(text.slice(at, lineEnd));
			at = lineEnd + 1;
		} else {
			const end = cutAt(text, at + DESCRIPTION_MAX);
			pieces.push(text.slice(at, end));
			at = end;
		}
	}
	return [...pieces, text.slice(at)];
}

/** The posts that show `text`; more than one says which part it is. */
export function descriptionParts(
	text: string
): { description: string; footer?: { text: string } }[] {
	const pieces = postPieces(text);
	const { length } = pieces;
	if (length === 1) {
		return [{ description: text }];
	}
	return pieces.slice(0, MAX_PARTS).map((description, i) => {
		const cut = i + 1 === MAX_PARTS && length > MAX_PARTS;
		return {
			description,
			footer: {
				text: `Part ${i + 1} of ${length}${cut ? ", the rest is not shown" : ""}`,
			},
		};
	});
}
