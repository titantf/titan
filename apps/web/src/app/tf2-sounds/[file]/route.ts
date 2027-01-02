import { tf2SoundSource } from "@/lib/tf2-sounds";

/**
 * A Team Fortress 2 sound for the site's games and the play button of an item
 * (lib/tf2-sounds.ts). FastDL lets through requests from this site's pages
 * only, so the server fetches the file. Only the listed names are served, and
 * each stays in memory: all of them together are under 20 MB.
 */

/** The longest, a minute of music, is 790 KB. */
const MAX_BYTES = 1024 * 1024;
const FETCH_TIMEOUT_MS = 15_000;
const SITE_REFERER = "https://titan.tf/";

const cache = new Map<string, ArrayBuffer>();

const notFound = () =>
	new Response("Not found", {
		headers: { "Cache-Control": "public, max-age=60" },
		status: 404,
	});

async function load(source: string): Promise<ArrayBuffer | null> {
	const hit = cache.get(source);
	if (hit) {
		return hit;
	}
	const response = await fetch(source, {
		cache: "no-store",
		headers: { Referer: SITE_REFERER },
		signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
	});
	if (!response.ok) {
		return null;
	}
	const bytes = await response.arrayBuffer();
	if (bytes.byteLength === 0 || bytes.byteLength > MAX_BYTES) {
		return null;
	}
	cache.set(source, bytes);
	return bytes;
}

export async function GET(
	_request: Request,
	{ params }: { params: Promise<{ file: string }> }
): Promise<Response> {
	const source = tf2SoundSource((await params).file);
	if (!source) {
		return notFound();
	}
	try {
		const bytes = await load(source);
		if (!bytes) {
			return notFound();
		}
		return new Response(bytes, {
			headers: {
				"Cache-Control": "public, max-age=604800, s-maxage=604800",
				"Content-Length": String(bytes.byteLength),
				"Content-Security-Policy": "default-src 'none'; sandbox",
				"Content-Type": "audio/mpeg",
				"X-Content-Type-Options": "nosniff",
			},
		});
	} catch {
		return new Response("The sound could not be loaded.", {
			headers: { "Cache-Control": "no-store" },
			status: 502,
		});
	}
}
