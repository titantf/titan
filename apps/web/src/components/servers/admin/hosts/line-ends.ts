/** Every way a file can end a line: Windows, Unix and old Mac. */
const LINE_END_RE = /\r\n|\r|\n/g;

/** The text as a text box gives it back: it only knows `\n`. */
export const boxText = (raw: string): string =>
	raw.replaceAll(LINE_END_RE, "\n");

/** The line end most lines of a file have; new lines get it. */
function usualEnd(ends: readonly string[]): string {
	const windows = ends.filter((end) => end === "\r\n").length;
	return windows * 2 > ends.length ? "\r\n" : "\n";
}

/**
 * The text of the box with the file's own line ends back, `raw` being the file
 * it started from. Lines before and after a change keep theirs, so a small
 * change never rewrites the whole file.
 */
export function withLineEnds(text: string, raw: string): string {
	const ends = raw.match(LINE_END_RE) ?? [];
	const before = boxText(raw).split("\n");
	const after = text.split("\n");
	const shorter = Math.min(before.length, after.length);
	let head = 0;
	while (head < shorter && before[head] === after[head]) {
		head += 1;
	}
	let tail = 0;
	while (
		tail < shorter - head &&
		before.at(-1 - tail) === after.at(-1 - tail)
	) {
		tail += 1;
	}
	const usual = usualEnd(ends);
	const moved = after.length - before.length;
	const endOf = (line: number): string => {
		if (line >= after.length - tail) {
			return ends[line - moved] ?? usual;
		}
		// A line that was edited in place keeps its end too.
		return line < before.length - tail ? (ends[line] ?? usual) : usual;
	};
	const last = after.length - 1;
	return after.map((line, i) => (i === last ? line : line + endOf(i))).join("");
}
