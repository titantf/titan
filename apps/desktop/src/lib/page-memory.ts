/*
 * What the player typed and did not send outlives the window (#6396). In the
 * tray, or while TF2 runs, the window is destroyed and built anew when it
 * opens (lib/view-restore.ts), and a chat message half written was gone. Each
 * kind of text says here how to read it and how to put it back. It goes along
 * with the page's place to the app's own memory (src-tauri/src/unload.rs),
 * never to the disk: it can be a private message. It is dropped there when
 * somebody signs in or out.
 */

interface Part {
	read: () => unknown;
	restore: (saved: unknown) => void;
}

const parts = new Map<string, Part>();
/** Text of the last window that no part on this page has asked for yet. */
let waiting = new Map<string, unknown>();
let changed: () => void = () => undefined;

/** More than this (in characters) is not kept. */
const MOST = 200_000;

function giveBack(name: string, part: Part) {
	if (waiting.has(name)) {
		const saved = waiting.get(name);
		waiting.delete(name);
		part.restore(saved);
	}
}

/**
 * Keeps one kind of text. `read` answers null when there is none; `restore`
 * gets what the last window's `read` answered, at once or as the page starts.
 */
export function keepInMemory<T>(
	name: string,
	read: () => T | null,
	restore: (saved: T) => void
) {
	const part = { read, restore: (saved: unknown) => restore(saved as T) };
	parts.set(name, part);
	giveBack(name, part);
}

/** The last window's text, before the page is drawn. */
export function startPageMemory(text: string) {
	try {
		const saved: unknown = JSON.parse(text);
		if (!saved || typeof saved !== "object") {
			return;
		}
		waiting = new Map(Object.entries(saved));
	} catch {
		return;
	}
	for (const [name, part] of parts) {
		giveBack(name, part);
	}
}

/** All of it for the next window, or null when nothing is typed. */
export function pageMemory(): string | null {
	const all: Record<string, unknown> = Object.fromEntries(waiting);
	for (const [name, { read }] of parts) {
		const now = read();
		if (now !== null) {
			all[name] = now;
		}
	}
	if (Object.keys(all).length === 0) {
		return null;
	}
	const text = JSON.stringify(all);
	return text.length > MOST ? null : text;
}

/** Another account signed in, or none: text no part took up is not theirs. */
export function forgetPageMemory() {
	waiting = new Map();
}

/** Runs `save` each time the text changes. */
export function onMemoryChange(save: () => void) {
	changed = save;
}

/** A part's text changed: a hidden page can be gone a moment later. */
export const memoryChanged = () => {
	changed();
};
