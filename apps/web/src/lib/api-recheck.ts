/** Seconds after which an ask without an answer counts as failed. */
export const API_DOWN_ANSWER_S = 15;

/**
 * The countdown of the API-down screen (use-reload-when-api-back.ts): asks
 * every `every` seconds while somebody can see the page. A hidden page rests,
 * and asks at once when it is shown again. An ask that gets no answer is
 * stopped, or the screen would wait for it for ever. The proxy's page does the same in
 * plain ES5 (status-page-script.ts).
 */
export function apiRecheck({
	ask,
	every,
	onLeft,
	rests,
}: {
	/** The signal stops an ask that took too long. */
	ask: (signal: AbortSignal) => Promise<void>;
	/** Seconds between two asks. */
	every: number;
	/** Seconds until the next ask; 0 while asking. */
	onLeft: (seconds: number) => void;
	/** True while nothing may be asked: the page is hidden or on its way out. */
	rests: () => boolean;
}) {
	let left = every;
	/** The ask that is out. */
	let asking: AbortController | null = null;
	/** Seconds it has been out. */
	let waited = 0;
	const end = (ended: AbortController) => {
		// One that was given up on may end late.
		if (asking === ended) {
			asking = null;
			left = every;
			onLeft(every);
		}
	};
	const start = () => {
		const current = new AbortController();
		asking = current;
		waited = 0;
		onLeft(0);
		ask(current.signal)
			.catch(() => undefined)
			.finally(() => end(current));
	};
	return {
		/** The page was shown or hidden. */
		seen: () => {
			if (!(asking || rests())) {
				start();
			}
		},
		/** A second went by. */
		tick: () => {
			if (asking) {
				waited += 1;
				if (waited >= API_DOWN_ANSWER_S) {
					const late = asking;
					end(late);
					late.abort();
				}
				return;
			}
			if (rests()) {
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
