import { noStoreHeaders } from "@/lib/health";

/** Liveness: the Next server answers (no I/O). */
export function GET() {
	return new Response("ok", { headers: noStoreHeaders });
}
