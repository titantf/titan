/** Words of an empty tab on /orders (bun-tested, React-free). */
export function emptyWords(view: "history" | "pending", trading: boolean) {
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
