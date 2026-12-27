/**
 * The countdown of the API-down screen (use-reload-when-api-back.ts): asks
 * every `every` seconds while somebody can see the page. A hidden page rests,
 * and asks at once when it is shown again. The proxy's page does the same in
 * plain ES5 (status-page-script.ts).
 */
export function apiRecheck({
	ask,
	every,
	onLeft,
	rests,
}: {
	ask: () => Promise<void>;
	/** Seconds between two asks. */
	every: number;
	/** Seconds until the next ask; 0 while asking. */
	onLeft: (seconds: number) => void;
	/** True while nothing may be asked: the page is hidden or on its way out. */
	rests: () => boolean;
}) {
	let left = every;
	let busy = false;
	const start = () => {
		busy = true;
		onLeft(0);
		ask()
			.catch(() => undefined)
			.finally(() => {
				busy = false;
				left = every;
				onLeft(every);
			});
	};
	return {
		/** The page was shown or hidden. */
		seen: () => {
			if (!(busy || rests())) {
				start();
			}
		},
		/** A second went by. */
		tick: () => {
			if (busy || rests()) {
				return;
			}
			left -= 1;
			if (left > 0) {
				onLeft(left);
				return;
			}
			start();
		},
	};
}
