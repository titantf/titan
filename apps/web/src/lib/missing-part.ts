import { reportClientError } from "./client-errors";
import { isStaleBuildError, reloadForNewBuild } from "./stale-build";

/**
 * What the website does when the file of an extra does not load (`optionalPart`,
 * packages/site lib/optional-part.ts): the same as an error screen would, a
 * reload for a new build (once a minute at most) or else a report, but the
 * page stays. False for any other error: that is a bug in the part's code.
 */
export function goWithoutPart(
	error: unknown,
	{
		reload = reloadForNewBuild,
		report = reportClientError,
	}: {
		reload?: (error: unknown) => boolean;
		report?: (error: Error, route?: string) => unknown;
	} = {}
): boolean {
	if (!(error instanceof Error && isStaleBuildError(error))) {
		return false;
	}
	if (!reload(error)) {
		report(
			error,
			typeof window === "undefined" ? undefined : window.location.pathname
		);
	}
	return true;
}
