import type { DownloadsFetch, Failure, ReadFailure } from "./downloads-fetch";
import { failure, fetchDownload, readCapped } from "./downloads-fetch";
import { isReleaseFile, normaliseSha256, withoutQuery } from "./feed";

/**
 * The `.sha256` file beside an installer: where the promo reads a file's
 * SHA-256 when the feed has none. Same origin, same release folder, same
 * checks as the installer itself; anything doubtful drops the platform
 * rather than show a hash we cannot vouch for.
 */
export const SIDECAR_SUFFIX = ".sha256";
/** `sha256sum` writes 64 hex, two separators and the name: far under this. */
export const SIDECAR_MAX_BYTES = 1024;

export type SidecarFailure =
	| ReadFailure
	/** Not one `sha256sum` line. */
	| "format"
	/** The line names another file. */
	| "name"
	/** The sidecar URL fails the release path rule. */
	| "path";

export type SidecarResult =
	| { ok: true; sha256: string }
	| Failure<SidecarFailure>;

/**
 * One line of `sha256sum` output: optional whitespace, 64 hex, then the end
 * or whitespace, an optional `*` (binary mode) and the file name, then at
 * most a line break and trailing whitespace. A second line never matches.
 */
const SHA256SUM_LINE =
	/^\s*(?<sha256>[0-9A-Fa-f]{64})(?:[ \t]+\*?(?<name>[^\r\n]*\S))?[ \t]*(?:\r?\n)?[ \t]*$/u;

/**
 * The sidecar of an already checked file URL: `.sha256` appended to the
 * path, no query or fragment carried over.
 */
export function sidecarUrl(fileUrl: string): URL {
	const url = withoutQuery(new URL(fileUrl));
	url.pathname = `${url.pathname}${SIDECAR_SUFFIX}`;
	return url;
}

/** The decoded last path segment (`Titan%20Desktop.exe` → `Titan Desktop.exe`); null if it does not decode. */
export function fileBaseName(fileUrl: string): string | null {
	const segment = new URL(fileUrl).pathname.split("/").at(-1) ?? "";
	try {
		return decodeURIComponent(segment);
	} catch {
		return null;
	}
}

/**
 * The SHA-256 a sidecar body states for `baseName`, lowercased. A name in
 * the line must equal the file's base name exactly; a bare hash is accepted.
 */
export function parseSidecar(
	body: string,
	baseName: string | null
): SidecarResult {
	const match = SHA256SUM_LINE.exec(body);
	const sha256 = normaliseSha256(match?.[1]);
	if (!(match && sha256)) {
		return failure("format", "not one sha256sum line");
	}
	const [, , name] = match;
	if (name !== undefined && name !== baseName) {
		return failure("name", "names another file");
	}
	return { ok: true, sha256 };
}

/**
 * Reads `<file>.sha256` for a file the feed lists without a hash. The file
 * URL has passed isReleaseFile; the sidecar URL is checked again before any
 * fetch. No redirects, 200 only, at most SIDECAR_MAX_BYTES, inside the
 * load's shared deadline (`signal`).
 */
export async function readSidecarSha256(
	fileUrl: string,
	release: { origin: string; version: string },
	fetcher: DownloadsFetch,
	signal: AbortSignal
): Promise<SidecarResult & { url: URL }> {
	const url = sidecarUrl(fileUrl);
	const done = (result: SidecarResult) => ({ ...result, url });
	if (!isReleaseFile(url, release.origin, release.version)) {
		return done(failure("path", "outside the release folder"));
	}
	const fetched = await fetchDownload(fetcher, url, {
		accept: "text/plain",
		signal,
	});
	if (!fetched.ok) {
		return done(fetched);
	}
	const body = await readCapped(fetched.response, SIDECAR_MAX_BYTES);
	if (!body.ok) {
		return done(body);
	}
	return done(parseSidecar(body.text, fileBaseName(fileUrl)));
}
