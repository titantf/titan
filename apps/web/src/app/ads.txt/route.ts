import { connection } from "next/server";

import { adsTxt, adsTxtResponse } from "@/lib/ads-txt";

/** Read per request: the setting belongs to the container, not the build. */
export async function GET() {
	await connection();
	return adsTxtResponse(adsTxt());
}
