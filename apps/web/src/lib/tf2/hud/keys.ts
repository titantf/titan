// The builder's keys: Ctrl+Z undoes, Ctrl+Shift+Z or Ctrl+Y redoes, the
// arrow keys nudge the picked panel by one unit (ten with Shift) and Escape
// lets go of it, so the arrows scroll the page again.

export interface BuilderKeys {
	/** Lets go of the picked panel; false when nothing was picked. */
	letGo: () => boolean;
	/** Moves the picked panel; false when nothing is picked. */
	nudge: (dx: number, dy: number) => boolean;
	redo: () => void;
	undo: () => void;
}

/** What the builder reads of a key press. */
export interface KeyPress {
	altKey: boolean;
	ctrlKey: boolean;
	key: string;
	metaKey: boolean;
	shiftKey: boolean;
}

const ARROWS: Readonly<Record<string, readonly [number, number]>> = {
	ArrowDown: [0, 1],
	ArrowLeft: [-1, 0],
	ArrowRight: [1, 0],
	ArrowUp: [0, -1],
};

/** Units Shift with an arrow moves the picked panel. */
export const BIG_NUDGE = 10;

/** Ctrl+Z undoes, Ctrl+Shift+Z or Ctrl+Y redoes; true when the key was one. */
function historyKey(press: KeyPress, keys: BuilderKeys): boolean {
	const key = press.key.toLowerCase();
	if (key === "z" && !press.shiftKey) {
		keys.undo();
		return true;
	}
	if (key === "z" || key === "y") {
		keys.redo();
		return true;
	}
	return false;
}

/** An arrow nudges the picked panel; true when something moved. */
function nudgeKey(press: KeyPress, keys: BuilderKeys): boolean {
	const arrow = ARROWS[press.key];
	if (!arrow || press.altKey) {
		return false;
	}
	const step = press.shiftKey ? BIG_NUDGE : 1;
	return keys.nudge(arrow[0] * step, arrow[1] * step);
}

/** Runs what a key press asks for; true when the builder took the key. */
export function handleBuilderKey(press: KeyPress, keys: BuilderKeys): boolean {
	if (press.ctrlKey || press.metaKey) {
		return historyKey(press, keys);
	}
	if (press.key === "Escape") {
		return keys.letGo();
	}
	return nudgeKey(press, keys);
}
