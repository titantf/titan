/**
 * When a tab stops belonging to its account: the player signed out or signed
 * in as somebody else in another tab, or the session was ended elsewhere.
 * The tab then loads again, as `leaveSignedOut` does for the tab that signs
 * out: nothing of the account before may stay on screen or in memory.
 * React-free: `LiveProvider` reports the viewer, tests pass their own.
 */

/** A user id, null when signed out, undefined while it loads. */
type Viewer = string | null | undefined;

let held = false;

/**
 * This tab goes on by itself after its sign-out: it is leaving already, or it
 * shows "You are signed out" with a Sign in button after a failed action.
 */
export function holdPage(): void {
	held = true;
}

export interface AccountWatch {
	/** The viewer as the API has it now, so a wrong guess reloads nothing. */
	ask: () => Promise<string | null>;
	/** Loads the page again. */
	leave: () => void;
}

/** Report every viewer of this tab to the function it returns. */
export function watchAccount({ ask, leave }: AccountWatch) {
	let account: string | null = null;
	return async (viewer: Viewer): Promise<void> => {
		if (viewer === undefined) {
			return;
		}
		if (viewer !== null && (account === null || viewer === account)) {
			account = viewer;
			held = false;
			return;
		}
		if (account === null || (viewer === null && held)) {
			return;
		}
		const now = await ask().catch(() => account);
		if (now !== account) {
			leave();
		}
	};
}
