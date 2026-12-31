// The rules behind a download button (#471): how far a file the page reads
// itself has come, which links the page can read at all, and what to say
// about each. No DOM and no state here; lib/file-downloads.ts runs them.

import { ApiError } from "@hype/contracts/http-client";

import { formatBytes } from "@/lib/format";

/** Bytes read so far, and the file's size when it is known. */
export interface FileProgress {
	loaded: number;
	total: number | null;
}

/**
 * The largest file the page reads into memory to show its progress. Past it
 * the browser downloads the file itself, straight to disk.
 */
export const IN_PAGE_MAX_BYTES = 64 * 1024 * 1024;

/** The file is too large to hold in the page: the browser takes it. */
export class FileTooLargeError extends Error {
	constructor() {
		super("The file is too large to read in the page.");
		this.name = "FileTooLargeError";
	}
}

/** Fewer bytes came than the server said: the connection broke. */
export class FileCutShortError extends Error {
	constructor() {
		super("The file ended early.");
		this.name = "FileCutShortError";
	}
}

const WHOLE_NUMBER = /^\d+$/;

/**
 * The size the body will be once read, from Content-Length. Null when the
 * header is missing or not a whole number, or when the body is compressed:
 * the stream gives the unpacked bytes, so the header's packed size would run
 * the bar past 100%.
 */
export function contentLength(headers: Headers): number | null {
	const encoding = headers.get("Content-Encoding")?.trim().toLowerCase() ?? "";
	if (encoding !== "" && encoding !== "identity") {
		return null;
	}
	const raw = headers.get("Content-Length")?.trim() ?? "";
	if (!WHOLE_NUMBER.test(raw)) {
		return null;
	}
	const size = Number(raw);
	return size > 0 && Number.isSafeInteger(size) ? size : null;
}

/** Whole percent for the bar, or null when the size is unknown (no bar then). */
export function progressPercent({
	loaded,
	total,
}: FileProgress): number | null {
	return total ? Math.floor(Math.min(1, loaded / total) * 100) : null;
}

/** "310 KiB of 620 KiB", or "310 KiB" when the size is unknown. */
export function progressText({ loaded, total }: FileProgress): string {
	// formatBytes rounds 0 up to 1 KiB, which would be a byte that never came.
	const done = loaded === 0 ? "0 KiB" : formatBytes(loaded);
	return total ? `${done} of ${formatBytes(total)}` : done;
}

export interface ReadOptions {
	/** Throw {@link FileTooLargeError} past this many bytes. */
	maxBytes?: number;
	onProgress: (progress: FileProgress) => void;
	signal?: AbortSignal;
	/** The size the page already knew, for an answer that does not say it. */
	size?: number | null;
}

/**
 * Reads a response's body to a Blob, calling `onProgress` before the first
 * chunk and after every one. A page's own size is only a hint (the file may
 * have grown since), so the size turns unknown once more bytes came; fewer
 * bytes than the server's own Content-Length is a broken download.
 */
export async function readWithProgress(
	response: Response,
	{ maxBytes = Number.POSITIVE_INFINITY, onProgress, signal, size }: ReadOptions
): Promise<Blob> {
	const stated = contentLength(response.headers);
	const expected = stated ?? (size || null);
	const type = response.headers.get("Content-Type") ?? "";
	const reader = response.body?.getReader();
	if (!reader) {
		return response.blob();
	}
	// The request's own signal may have let go once the headers came.
	const stop = () => {
		reader.cancel().catch(() => undefined);
	};
	signal?.addEventListener("abort", stop, { once: true });
	const chunks: Uint8Array<ArrayBuffer>[] = [];
	let loaded = 0;
	try {
		if (stated !== null && stated > maxBytes) {
			throw new FileTooLargeError();
		}
		for (;;) {
			onProgress({
				loaded,
				total: expected !== null && loaded <= expected ? expected : null,
			});
			// biome-ignore lint/performance/noAwaitInLoops: a stream reads in order
			const { done, value } = await reader.read();
			signal?.throwIfAborted();
			if (done) {
				break;
			}
			chunks.push(value as Uint8Array<ArrayBuffer>);
			loaded += value.byteLength;
			if (loaded > maxBytes) {
				throw new FileTooLargeError();
			}
		}
	} catch (error) {
		stop();
		throw error;
	} finally {
		signal?.removeEventListener("abort", stop);
	}
	if (stated !== null && loaded < stated) {
		throw new FileCutShortError();
	}
	return new Blob(chunks, type ? { type } : undefined);
}

const HEADER_NAME = /filename="([^"]+)"/;

/** The file name the server gave (Content-Disposition), or null. */
export const headerFileName = (headers: Headers): string | null =>
	HEADER_NAME.exec(headers.get("Content-Disposition") ?? "")?.[1] ?? null;

const BY_STATUS: Record<number, string> = {
	401: "You are signed out. Sign in, then try again.",
	403: "You do not have access to this file.",
	404: "This file is no longer here.",
	410: "This file is no longer here.",
	429: "Too many downloads in a row. Wait a minute, then try again.",
};

/** Why a download failed, in words a player can act on. */
export function downloadErrorText(error: unknown): string {
	if (!(error instanceof ApiError)) {
		return "The download stopped. Check your connection and try again.";
	}
	// The API's own refusals say what is wrong; a proxy's or a page's do not.
	const own = !error.code.startsWith("HTTP_") && error.status < 500;
	if (own && error.status !== 401 && error.status !== 429) {
		return error.message;
	}
	return (
		BY_STATUS[error.status] ?? "The server could not send the file. Try again."
	);
}

// Types a browser saves rather than shows in the tab (so no images, PDFs,
// audio or JSON, which it opens instead).
const FILE_EXT =
	/\.(?:7z|apk|appimage|bsp|bz2|deb|dmg|exe|gz|msi|rar|rpm|tar|vmt|vpk|vtf|xz|zip)$/i;

function pathOf(href: string): string {
	try {
		return new URL(href, "https://titan.tf").pathname;
	} catch {
		return "";
	}
}

/** The file name at the end of a link's path ("mysthud.zip"), or null. */
export function fileNameOf(href: string): string | null {
	const last = pathOf(href).split("/").at(-1) ?? "";
	try {
		return decodeURIComponent(last) || null;
	} catch {
		return last || null;
	}
}

/**
 * What a link does when clicked:
 * - `page`: a file of this site, which the page can read with real progress.
 * - `browser`: a file on another host, or one too large to hold in memory.
 *   The page cannot see it arrive, only say that the browser has it.
 * - `link`: opens a page (a GameBanana listing). Nothing downloads.
 */
export type LinkKind = "browser" | "link" | "page";

export function linkKind(
	href: string,
	{ file = false, size }: { file?: boolean; size?: number | null } = {}
): LinkKind {
	if (!(file || FILE_EXT.test(pathOf(href)))) {
		return "link";
	}
	const ownPath = href.startsWith("/") && !href.startsWith("//");
	return ownPath && (size ?? 0) <= IN_PAGE_MAX_BYTES ? "page" : "browser";
}
