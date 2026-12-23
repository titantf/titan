/**
 * Fits a text onto the word face of a text item's prop (text-prop-art.tsx):
 * as many lines as let it print largest, each about as long as the others.
 * The whole text always shows (#1497): a long one prints smaller and never
 * ends in "…". Widths are estimated as on the name tag (tag-fit.ts), because
 * the art is drawn on the server too.
 */
import { textEm } from "./tag-fit";

/** Line height, in em. */
export const LINE = 1.1;
const MAX_LINES = 8;
/** A word wider than this many em breaks, so one long word stays readable. */
const MAX_WORD_EM = 10;
const SPACES = /\s+/;

export interface BlockFit {
	lines: string[];
	/** Font size, in the units of `width` and `height`. */
	size: number;
}

/** A word in pieces of at most MAX_WORD_EM; most words are one piece. */
function pieces(word: string): string[] {
	const parts = Math.ceil(textEm(word) / MAX_WORD_EM);
	if (parts < 2) {
		return [word];
	}
	const chars = Array.from(word);
	const each = Math.ceil(chars.length / parts);
	return Array.from({ length: Math.ceil(chars.length / each) }, (_, i) =>
		chars.slice(i * each, (i + 1) * each).join("")
	);
}

/** Lines of at most `maxEm`, filled in order. A wider word has its own line. */
function wrap(words: string[], maxEm: number): string[] {
	const lines: string[] = [];
	let current = "";
	for (const word of words) {
		const next = current ? `${current} ${word}` : word;
		if (current && textEm(next) > maxEm) {
			lines.push(current);
			current = word;
		} else {
			current = next;
		}
	}
	if (current) {
		lines.push(current);
	}
	return lines;
}

/** The narrowest wrap into at most `count` lines. */
function balanced(words: string[], count: number): string[] {
	let low = Math.max(...words.map(textEm));
	let high = Math.max(low, textEm(words.join(" ")));
	for (let i = 0; i < 12; i += 1) {
		const middle = (low + high) / 2;
		if (wrap(words, middle).length <= count) {
			high = middle;
		} else {
			low = middle;
		}
	}
	return wrap(words, high);
}

/** The lines and the biggest size, up to `cap`, that fit `width` x `height`. */
export function fitBlock(
	text: string,
	width: number,
	height: number,
	cap: number
): BlockFit {
	const words = text.trim().split(SPACES).filter(Boolean).flatMap(pieces);
	let best: BlockFit = { lines: [], size: cap };
	let bestSize = 0;
	for (let count = 1; count <= Math.min(MAX_LINES, words.length); count += 1) {
		const lines = balanced(words, count);
		const widest = Math.max(...lines.map(textEm), 0.01);
		const size = Math.min(cap, width / widest, height / (lines.length * LINE));
		// One line more only when it prints clearly larger.
		if (size > bestSize * 1.04) {
			best = { lines, size };
			bestSize = size;
		}
	}
	return best;
}
