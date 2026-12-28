// The text of an edited message in the message log: an embed field holds 1024
// characters, a message up to 4000. Of a long message the log shows the part
// from the first change on, all of the new text, so nothing added is hidden.

/** Characters an embed field holds. */
export const TEXT_MAX = 1024;
/** Unchanged text shown before the change. */
const LEAD = 100;
/** Fields the new text may fill: together they hold a whole message. */
const MAX_FIELDS = 4;

/** `at`, or one less where a cut would split an emoji. */
function cutAt(text: string, at: number): number {
	const code = text.charCodeAt(at);
	return at > 0 && code >= 0xdc_00 && code <= 0xdf_ff ? at - 1 : at;
}

const from = (text: string, start: number): string =>
	start > 0 ? `…${text.slice(cutAt(text, start))}` : text;

/** Both texts from shortly before their first difference; whole when both are short. */
export function changedPart(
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

/** `text` in pieces that each fit in a field; none for an empty text. */
export function fieldPieces(text: string): string[] {
	const pieces: string[] = [];
	let at = 0;
	while (at < text.length && pieces.length < MAX_FIELDS) {
		const end = cutAt(text, at + TEXT_MAX);
		pieces.push(text.slice(at, end));
		at = end;
	}
	return pieces.filter((piece) => piece.trim());
}
