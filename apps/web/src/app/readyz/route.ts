import { connection } from "next/server";

import { ENV } from "@/env";
import { statusHeaders } from "@/lib/api-down-copy";
import { checkApiReady, noStoreHeaders } from "@/lib/health";
import { maintenanceStatus } from "@/lib/maintenance-status";

/**
 * Readiness: 200 only while the API server reports ready (1 s budget). The
 * API-down screen polls it to reload when the API is back, and reads the
 * planned stop from its headers (`x-maintenance-what`, `x-maintenance-until`;
 * lib/api-down-copy.ts), so the browser never reads the status file.
 */
export async function GET() {
	await connection();
	const { detail, ready } = await checkApiReady(ENV.SERVER_URL);
	return new Response(detail, {
		headers: { ...noStoreHeaders, ...statusHeaders(maintenanceStatus()) },
		status: ready ? 200 : 503,
	});
}
