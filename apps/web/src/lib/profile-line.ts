import { isKnownVisitor, PROFILE } from "./crawl-limit";

// Signed-out visits that open many player profiles at the same moment take
// turns (src/proxy.ts, #2032). On 28 December 2026 waves of 41 to 59 different
// profiles came within three seconds, from 60 to 80 addresses with a current
// browser: too few per network for network-limit.ts. One profile asks the API
// for about 15 answers, so for some seconds everybody waited.
//
// Nobody is refused: a page over the pace opens a little later. A single guest
// never notices, and who is signed in, a click inside the site, a link preview,
// a crawler with its own pace and the game never wait.

/** Profiles that open per second once the first ones are through. */
export const PROFILES_PER_SECOND = 6;
/** Profiles that open at once after a pause. */
export const PROFILE_BURST = 10;
/** The longest wait; who comes to a longer line opens after this time. */
export const PROFILE_MAX_WAIT_MS = 5000;

const STEP_MS = 1000 / PROFILES_PER_SECOND;
const REPORT_EVERY_MS = 10 * 60_000;

export interface ProfileVisit {
	agent: string | null | undefined;
	pathname: string;
	signedIn: boolean;
}

/** Whether this visit takes turns: a signed-out page load of a profile. */
export const takesTurns = ({ agent, pathname, signedIn }: ProfileVisit) =>
	!signedIn && PROFILE.test(pathname) && !isKnownVisitor(agent);

/** One line per web process. The report has counts only, never an address. */
export function createProfileLine(
	report: (line: string) => void = () => undefined,
	now: () => number = Date.now
) {
	/** When the next page of the line opens. */
	let next = 0;
	let waited = 0;
	let reportedAt = 0;
	return {
		/** How long this page waits for its turn, in milliseconds. */
		waitOf(visit: ProfileVisit): number {
			if (!takesTurns(visit)) {
				return 0;
			}
			const at = now();
			const turn = Math.max(next, at - STEP_MS * (PROFILE_BURST - 1));
			const wait = Math.round(turn - at);
			if (wait > PROFILE_MAX_WAIT_MS) {
				waited += 1;
				return PROFILE_MAX_WAIT_MS;
			}
			next = turn + STEP_MS;
			if (wait <= 0) {
				return 0;
			}
			waited += 1;
			if (at - reportedAt >= REPORT_EVERY_MS) {
				report(`[crawl] profile waves, pages that waited: ${waited}`);
				reportedAt = at;
				waited = 0;
			}
			return wait;
		},
	};
}
