// Platform-free part of the root error boundary's crash report
// (`POST /api/core/client-errors`). Unit-tested with bun.
import type { ClientErrorReportBase } from "@hype/contracts/http-client";
import { clientErrorFields } from "@hype/contracts/http-client";

export { createReportGate } from "@hype/contracts/http-client";

export interface NativeClientErrorReport extends ClientErrorReportBase {
	app: "native";
	version: string;
}

/** The report body for `error` thrown on `route` in build `version`. */
export function clientErrorReport(
	error: Error & { requestId?: string },
	version: string,
	route?: string
): NativeClientErrorReport {
	return {
		app: "native",
		...clientErrorFields(error, route),
		version: version.slice(0, 32),
	};
}
