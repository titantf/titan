// Report errors caught by the browser error boundaries to the API
// (`POST /api/core/client-errors`), so client-side crashes are visible next to
// the server's events. Best effort, deduplicated, at most a few per page load.
import type { ClientErrorReportBase } from "@hype/contracts/http-client";
import {
	CLIENT_ERRORS_PATH,
	clientErrorFields,
	createReportGate,
} from "@hype/contracts/http-client";

export { CLIENT_ERRORS_PATH } from "@hype/contracts/http-client";

/** Reports sent per page load (a render loop must not flood the intake). */
export const MAX_CLIENT_ERROR_REPORTS = 5;

const gate = createReportGate(MAX_CLIENT_ERROR_REPORTS);

export interface ClientErrorReport extends ClientErrorReportBase {
	app: "web";
	digest?: string;
}

/** The report body for `error` (pure; exported for tests). */
export function clientErrorReport(
	error: Error & { digest?: string; requestId?: string },
	route: string | undefined
): ClientErrorReport {
	return {
		app: "web",
		digest: error.digest?.slice(0, 64),
		...clientErrorFields(error, route),
	};
}

/** Send one report for `error` (once per error object, capped per page load). */
export function reportClientError(
	error: Error & { digest?: string; requestId?: string },
	route?: string,
	fetchImpl: typeof fetch = fetch
): boolean {
	if (!gate(error)) {
		return false;
	}
	fetchImpl(CLIENT_ERRORS_PATH, {
		body: JSON.stringify(clientErrorReport(error, route)),
		credentials: "same-origin",
		headers: { "content-type": "application/json" },
		keepalive: true,
		method: "POST",
	}).catch(() => undefined);
	return true;
}
