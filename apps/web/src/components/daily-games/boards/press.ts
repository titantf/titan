// What counts as a press on a board. A play is paid and a move can't be taken
// back, so only a press the player meant may make one (#6528).

interface KeyPress {
	altKey: boolean;
	ctrlKey: boolean;
	key: string;
	metaKey: boolean;
}

/**
 * The key, or null when it is part of a browser shortcut: Ctrl+1 switches
 * tabs and Alt+Left goes back, and neither is a move.
 */
export const boardKey = (event: KeyPress): string | null =>
	event.altKey || event.ctrlKey || event.metaKey ? null : event.key;

/**
 * For `onClick`: leaves out the second click of a double click. The board may
 * already stand one move further by then, so it would be a move on something
 * the player has not seen. Enter and Space count as a first click.
 */
export const firstClick =
	(act: () => void) =>
	({ detail }: { detail: number }): void => {
		if (detail <= 1) {
			act();
		}
	};
