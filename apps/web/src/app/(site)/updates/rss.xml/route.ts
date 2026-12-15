// /updates/rss.xml: the API's feed of the newest updates (GET /api/updates/rss)
// at the address feed readers expect, shared through Next's data cache.
import { findPublicRead } from "@hype/contracts/public-reads";

import { ENV } from "@/env";

const FEED_PATH = "/api/updates/rss";
const TRAILING_SLASH = /\/$/;
const REVALIDATE = findPublicRead(FEED_PATH)?.revalidate ?? 0;

export async function GET() {
	const base = ENV.SERVER_URL.replace(TRAILING_SLASH, "");
	const res = await fetch(`${base}${FEED_PATH}`, {
		headers: { accept: "application/rss+xml" },
		next: { revalidate: REVALIDATE },
	});
	if (!res.ok) {
		return new Response("The updates feed is not available right now.", {
			headers: {
				"content-type": "text/plain; charset=utf-8",
				"retry-after": "60",
			},
			status: 503,
		});
	}
	return new Response(await res.text(), {
		headers: {
			"cache-control":
				res.headers.get("cache-control") ?? `public, max-age=${REVALIDATE}`,
			"content-type": "application/rss+xml; charset=utf-8",
		},
	});
}
