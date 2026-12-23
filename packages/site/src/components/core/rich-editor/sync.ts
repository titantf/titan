/**
 * Keeping the editor and its `value` prop in step without fighting a phone
 * keyboard (#911).
 *
 * The editor hands out Markdown as it changes, and the page hands the same
 * text back as `value` a render later. That echo can lag: a phone keyboard
 * that composes a whole word commits it after the page has rendered the
 * text from one change before. Taking a late echo for a new text reset the
 * editor under the keyboard, which then typed its word again ("OhOh I
 * think"). So the editor remembers what it handed out until the page has
 * caught up, and only a text it never wrote (a cleared form, a started
 * reply) replaces what is in the box.
 */

/** More waiting echoes than this means the page does not echo at all. */
export const ECHO_LIMIT = 64;

export interface EchoQueue {
	/** Markdown handed out by the editor, oldest first, not yet seen back. */
	readonly waiting: readonly string[];
}

export const emptyEchoes = (): EchoQueue => ({ waiting: [] });

/** The editor handed out `markdown`. */
export function sent(queue: EchoQueue, markdown: string): EchoQueue {
	const waiting = [...queue.waiting, markdown];
	return {
		waiting:
			waiting.length > ECHO_LIMIT
				? waiting.slice(waiting.length - ECHO_LIMIT)
				: waiting,
	};
}

/**
 * The page passed `value`. An echo of something the editor handed out (the
 * latest or a late one) clears the queue up to it and changes nothing;
 * anything else is a new text from outside that the editor must show.
 */
export function received(
	queue: EchoQueue,
	value: string
): { queue: EchoQueue; outside: boolean } {
	const at = queue.waiting.lastIndexOf(value);
	if (at === -1) {
		return { outside: true, queue: emptyEchoes() };
	}
	return { outside: false, queue: { waiting: queue.waiting.slice(at + 1) } };
}

/** A text put into the editor, and what the editor makes of it. */
export interface Untouched {
	readonly reads: string;
	readonly text: string;
}

/**
 * The editor writes some Markdown its own way (`*a*` becomes `_a_`). As long
 * as its content is what was put in, the text is still the one put in,
 * letter for letter: a post that is opened and saved again stays the same
 * (#1574).
 */
export const asWritten = (untouched: Untouched, markdown: string): string =>
	markdown === untouched.reads ? untouched.text : markdown;

/** The shape of an editor document, as far as `isBlank` reads it. */
export interface BlankNode {
	readonly children?: readonly BlankNode[];
	readonly text?: string;
}

/**
 * Nothing typed yet: one block holding one empty text, which is when the
 * prompt shows (the same test the editor library makes for its own).
 */
export function isBlank(value: readonly BlankNode[]): boolean {
	if (value.length !== 1) {
		return false;
	}
	const texts: string[] = [];
	const walk = (node: BlankNode) => {
		if (typeof node.text === "string") {
			texts.push(node.text);
			return;
		}
		for (const child of node.children ?? []) {
			walk(child);
		}
	};
	walk(value[0] as BlankNode);
	return texts.length === 1 && texts[0] === "";
}
