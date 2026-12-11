// One line when a 3D view could not draw its model and fell back to the 2D
// picture: a console warning and one client error report per view and page
// load, so a missing or renamed model file shows up in the logs without a
// figure that retries filling them.
import type { TfClass } from "@/lib/class-avatar";
import { isTfClass } from "@/lib/class-avatar";
import { reportClientError } from "@/lib/client-errors";

const reported = new Set<string>();
const PLAYER_MODEL = /models__player__(?<class>[a-z]+)\.glb(?:$|[?#])/u;

/**
 * The TF2 class of a converted player model URL
 * (`…/models__player__soldier.glb`; the game names the Demoman's "demo").
 */
export function classOfModelUrl(url: string): TfClass | null {
	const name = PLAYER_MODEL.exec(url)?.[1];
	const tfClass = name === "demo" ? "demoman" : name;
	return isTfClass(tfClass) ? tfClass : null;
}

/**
 * Log that `view` showed its 2D picture because its model did not load.
 * Returns false when this view already logged on this page load.
 */
export function reportModelFailure(
	view: string,
	detail: unknown,
	report: typeof reportClientError = reportClientError
): boolean {
	if (reported.has(view)) {
		return false;
	}
	reported.add(view);
	const reason =
		detail instanceof Error ? detail.message : String(detail ?? "unknown");
	const error = new Error(`3D model did not load in ${view}: ${reason}`);
	error.name = "ModelLoadError";
	console.warn(`[3d] ${error.message}. Showing the 2D picture.`);
	report(
		error,
		typeof window === "undefined" ? undefined : window.location.pathname
	);
	return true;
}
