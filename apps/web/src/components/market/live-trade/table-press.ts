import type { ViewerAction } from "@hype/contracts/live-trade-rules";

import type { AttemptKeys } from "@/lib/attempt-keys";

/** One press at the trade table: a chat line brings its own key. */
export type Press =
	| { body: { text: string }; key: string; to: "messages" }
	| { body: ViewerAction & { version?: number }; to: "actions" };

const scopeOf = ({ body }: Press) => JSON.stringify(body);

/** The key of this press: the same press after a lost answer sends it again. */
export const pressKey = (attempts: AttemptKeys, press: Press): string =>
	press.to === "messages" ? press.key : attempts.keyFor(scopeOf(press));

export const pressFailed = (
	attempts: AttemptKeys,
	press: Press,
	error: unknown
) => attempts.settle(scopeOf(press), error);

/**
 * It went through and the table changed: adding an item again after taking it
 * off is a new press, also when the first one never got its answer.
 */
export function pressAnswered(attempts: AttemptKeys, press: Press): void {
	if (press.to === "actions") {
		attempts.clear();
	}
}
