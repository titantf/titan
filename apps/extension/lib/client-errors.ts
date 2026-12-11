// Crash reports of the popup's error boundary (`POST /api/core/client-errors`).
// Kept free of `browser.*` so it is unit-testable with bun.
import type { ClientErrorReportBase } from "@hype/contracts/http-client";
import {
	CLIENT_ERRORS_PATH,
	clientErrorFields,
} from "@hype/contracts/http-client";
import { newRequestId, REQUEST_ID_HEADER } from "@hype/contracts/request-id";

export { createReportGate } from "@hype/contracts/http-client";

export interface ExtensionClientErrorReport extends ClientErrorReportBase {
	app: "extension";
	version: string;
}

/** The report body for `error` thrown in `route` of build `version`. */
export function clientErrorReport(
	error: Error & { requestId?: string },
	version: string,
	route = "popup"
): ExtensionClientErrorReport {
	return {
		app: "extension",
		...clientErrorFields(error, route),
		version: version.slice(0, 32),
	};
}

/**
 * Send a report. Best effort, never throws. Cookie-less on purpose: the API
 * accepts anonymous reports from any origin (the popup's origin is
 * chrome-extension://…), while a request with the site cookie would be
 * origin-checked and refused.
 */
export async function sendClientError(
	siteOrigin: string,
	report: ExtensionClientErrorReport,
	{
		fetch: doFetch = fetch,
		headers = {},
	}: { fetch?: typeof fetch; headers?: Record<string, string> } = {}
): Promise<boolean> {
	try {
		const res = await doFetch(new URL(CLIENT_ERRORS_PATH, siteOrigin).href, {
			body: JSON.stringify(report),
			credentials: "omit",
			headers: {
				"content-type": "application/json",
				...headers,
				[REQUEST_ID_HEADER]: newRequestId(),
			},
			method: "POST",
		});
		return res.ok;
	} catch {
		return false;
	}
}
