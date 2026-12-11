import { SECURITY_TXT_PATH, securityTxt } from "@/lib/security-txt";
import { docsUrl } from "@/lib/shared";

/** Computed per request so `Expires` is always a year ahead (RFC 9116). */
export const dynamic = "force-dynamic";

export function GET(): Response {
	return new Response(
		securityTxt({
			canonicalUrl: `${docsUrl}${SECURITY_TXT_PATH}`,
			now: new Date(),
		}),
		{
			headers: {
				"Cache-Control": "public, max-age=3600",
				"Content-Type": "text/plain; charset=utf-8",
			},
		}
	);
}
