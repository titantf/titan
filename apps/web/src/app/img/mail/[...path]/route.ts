import { mailArtSource } from "@hype/contracts/mail-art";

import { mailPicture } from "@/lib/art-resize";
import { PICTURE_CACHE } from "@/lib/picture-cache";

/**
 * One of the site's own WebP pictures as a small PNG for emails, because
 * Outlook shows no WebP: /img/mail/art/items/<file>.png
 * (packages/contracts/src/mail-art.ts makes the addresses).
 */
export async function GET(
	_request: Request,
	{ params }: { params: Promise<{ path: string[] }> }
) {
	const source = mailArtSource((await params).path);
	const png = source && (await mailPicture(source));
	if (!png) {
		return new Response("Not found", {
			headers: { "Cache-Control": "public, max-age=300" },
			status: 404,
		});
	}
	return new Response(new Uint8Array(png), {
		headers: {
			"Cache-Control": PICTURE_CACHE,
			"Content-Length": String(png.byteLength),
			"Content-Security-Policy": "default-src 'none'; sandbox",
			"Content-Type": "image/png",
		},
	});
}
