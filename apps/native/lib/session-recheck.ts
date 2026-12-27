// A session can end while the app is open: signed out from the website, or
// expired. The auth client asks again only when the app returns to the front,
// so until then every screen said "Sign in with Steam on the Me tab" while
// the Me tab still showed the account. The first refused request asks at once.
// Platform-free (bun-tested).

/** At most one question per this many ms: screens refuse in groups. */
const RECHECK_EVERY_MS = 10_000;

export function createSessionRecheck(deps: {
	/** Load the session again. */
	check: () => void;
	/** The app shows a signed-in account. */
	signedIn: () => boolean;
}) {
	let last = Number.NEGATIVE_INFINITY;
	/** Call with the status of every API answer. */
	return (status: number, now = Date.now()): void => {
		if (status !== 401 || now - last < RECHECK_EVERY_MS || !deps.signedIn()) {
			return;
		}
		last = now;
		deps.check();
	};
}
