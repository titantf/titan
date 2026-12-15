import { resizedArt } from "@/lib/art-resize";
import {
	encodePath,
	itemThumbSrc,
	originalUrl,
	parseArtPath,
} from "@/lib/art-src";

/**
 * Legacy art resized to WebP: /img/v1/<width>/images/.../<file>.png.webp
 * (lib/art-src.ts makes the URLs). The URL names the width and the encoder
 * version, so the answer is cached for a year. When the source cannot be
 * read or decoded it sends the original instead, uncached.
 */
export async function GET(
	_request: Request,
	{ params }: { params: Promise<{ path: string[] }> }
) {
	const art = parseArtPath((await params).path);
	if (!art) {
		return new Response("Not found", {
			headers: { "Cache-Control": "public, max-age=300" },
			status: 404,
		});
	}
	// Item art is pre-built (lib/art-src.ts): never resized on the box.
	const thumb = itemThumbSrc(`/assets/${encodePath(art.path)}`);
	if (thumb) {
		return new Response(null, {
			headers: { "Cache-Control": "public, max-age=86400", Location: thumb },
			status: 308,
		});
	}
	const out = await resizedArt(art);
	if (!out) {
		return new Response(null, {
			headers: {
				"Cache-Control": "no-store",
				Location: originalUrl(art.path),
			},
			status: 307,
		});
	}
	return new Response(new Uint8Array(out), {
		headers: {
			"Cache-Control": "public, max-age=31536000, immutable",
			"Content-Security-Policy": "default-src 'none'; sandbox",
			"Content-Length": String(out.byteLength),
			"Content-Type": "image/webp",
		},
	});
}
