// One read for the requests that ask for the same thing at the same moment. A
// crawler opens 40 to 60 profiles within three seconds, and each one read all
// campaigns from the database again (#3182, #2032). Nothing is kept once the
// read is done: the next request reads again. The rows are shared, so whoever
// gets them must not change them.

/**
 * Who asks this soon after a read started gets its rows, while it still runs.
 * Short, because the rows can be older than the question by as much.
 */
export const SHARE_MS = 250;

/** `read`, shared by callers whose question is the `same`. */
export function shareRead<Q, T>(
	read: (question: Q) => PromiseLike<T>,
	same: (a: Q, b: Q) => boolean,
	clock: () => number = Date.now
): (question: Q) => Promise<T> {
	let running: { at: number; question: Q; rows: Promise<T> } | null = null;
	return (question) => {
		const at = clock();
		if (
			running &&
			at - running.at <= SHARE_MS &&
			same(running.question, question)
		) {
			return running.rows;
		}
		const mine = { at, question, rows: Promise.resolve(read(question)) };
		running = mine;
		const done = () => {
			if (running === mine) {
				running = null;
			}
		};
		mine.rows.then(done, done);
		return mine.rows;
	};
}
