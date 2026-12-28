// A save that names a whole list says what the page had when the change
// started, so one from an old page cannot undo what somebody else saved.
import { HttpError } from "../../lib/errors";

/** The servers of a map pool or template, as a whole list. */
export interface ServerListSave {
	serverIds: string[];
	/** The servers the change started from; a page from before has none. */
	was?: string[];
}

/**
 * Throws the 409 of `changed` when `had`, read in the transaction of the save,
 * is not the list the page saw. The order does not count. Without `was` the
 * save counts, as it did before pages sent it.
 */
export function assertSeen(
	had: ReadonlySet<string>,
	was: Iterable<string> | undefined,
	changed: { code: string },
	message: string
): void {
	if (!was) {
		return;
	}
	const seen = new Set(was);
	if (seen.size !== had.size || [...seen].some((key) => !had.has(key))) {
		throw new HttpError(409, changed.code, message);
	}
}
