import type { Hash } from "node:crypto";

/** The line between the parts of a form with files. */
const BOUNDARY_RE = /^multipart\/form-data;.*\bboundary="?([^";]+)"?/i;

/**
 * The body as it counts for "the same request". A browser makes up a new line
 * between the parts of a form each time it sends one: that line is left out,
 * or the same picture sent again would look like another request (#6430).
 */
export function hashBody(
	hash: Hash,
	req: { header: (name: string) => string | undefined },
	bytes: ArrayBuffer
): void {
	const body = Buffer.from(bytes);
	const boundary = BOUNDARY_RE.exec(req.header("content-type") ?? "")?.[1];
	let from = 0;
	if (boundary) {
		for (
			let at = body.indexOf(boundary);
			at !== -1;
			at = body.indexOf(boundary, from)
		) {
			hash.update(body.subarray(from, at)).update("boundary");
			from = at + boundary.length;
		}
	}
	hash.update(body.subarray(from));
}
