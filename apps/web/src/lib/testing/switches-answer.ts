// The switches read as the site makes it (switchesFrom), with the API's
// answer set by the test: `answer` is what GET /api/core/flags/switches
// gives (an Error makes the read fail). The read is passed in wherever the
// switches are read, so no module is mocked: a mock of ./api would stay for
// every test file that runs after it.
import type { FeatureSwitches } from "@hype/contracts/feature-switches";
import { switchesFrom } from "@hype/contracts/feature-switches";

export interface SwitchesAnswer {
	/** What the switches endpoint answers; an Error makes the read fail. */
	answer: unknown;
	/** The switches as the site reads them with the current answer. */
	read: () => Promise<FeatureSwitches>;
	/** Every path read, in order. */
	reads: string[];
}

/** A switches read whose answer each test sets. */
export function switchesAnswer(): SwitchesAnswer {
	const state: SwitchesAnswer = {
		answer: null,
		read: () =>
			switchesFrom((path) => {
				state.reads.push(path);
				return state.answer instanceof Error
					? Promise.reject(state.answer)
					: Promise.resolve(state.answer);
			}),
		reads: [],
	};
	return state;
}
