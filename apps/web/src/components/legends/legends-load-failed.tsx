/** A part of the legends page that did not load, with another go. */
export function LegendsLoadFailed({
	onRetry,
	what,
}: {
	onRetry: () => unknown;
	/** What is missing: "stats", "news". */
	what: string;
}) {
	return (
		<div className="rotl-board-empty flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
			<p role="alert">The {what} did not load. Check your connection.</p>
			<button
				className="rotl-boss-chip"
				onClick={() => onRetry()}
				type="button"
			>
				Try again
			</button>
		</div>
	);
}
