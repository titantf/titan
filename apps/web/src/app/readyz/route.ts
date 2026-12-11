import { connection } from "next/server";

import { ENV } from "@/env";
import { checkApiReady, noStoreHeaders } from "@/lib/health";

/** Readiness: 200 only while the API server reports ready (1 s budget). */
export async function GET() {
	await connection();
	const { detail, ready } = await checkApiReady(ENV.SERVER_URL);
	return new Response(detail, {
		headers: noStoreHeaders,
		status: ready ? 200 : 503,
	});
}
