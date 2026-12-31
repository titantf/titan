/** Words of an empty tab on /orders (bun-tested, React-free). */
export function emptyWords(
	view: "history" | "pending",
	{
		pending,
		trading,
	}: {
		/** Orders that still wait, an open Steam trade among them. */
		pending: number;
		/** A Steam trade is open. */
		trading: boolean;
	}
) {
	if (view === "history" && pending > 0) {
		return {
			text: "An order is still open. It is under Pending.",
			title: "No finished orders",
		};
	}
	if (view === "history") {
		return {
			text: "You haven't used the Bank before.",
			title: "No history",
		};
	}
	// Nobody can tell from here how the past orders ended, or if there were any.
	return trading
		? { text: "Only your Steam trade is open.", title: "No other orders" }
		: {
				text: "No order is waiting. Finished orders are under History.",
				title: "Nothing pending",
			};
}
