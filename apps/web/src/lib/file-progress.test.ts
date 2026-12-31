/// <reference types="bun" />

import { describe, expect, test } from "bun:test";
import { ApiError } from "@hype/contracts/http-client";

import {
	contentLength,
	downloadErrorText,
	FileCutShortError,
	type FileProgress,
	FileTooLargeError,
	fileNameOf,
	headerFileName,
	IN_PAGE_MAX_BYTES,
	linkKind,
	progressPercent,
	progressText,
	readWithProgress,
} from "./file-progress";

const KIB = 1024;

/** A response whose body comes in chunks of these sizes. */
function chunked(sizes: number[], headers: Record<string, string> = {}) {
	const body = new ReadableStream<Uint8Array>({
		start(controller) {
			for (const size of sizes) {
				controller.enqueue(new Uint8Array(size));
			}
			controller.close();
		},
	});
	return new Response(body, { headers });
}

async function read(
	response: Response,
	options: { maxBytes?: number; size?: number } = {}
) {
	const steps: FileProgress[] = [];
	const blob = await readWithProgress(response, {
		...options,
		onProgress: (step) => steps.push(step),
	});
	return { blob, steps };
}

describe("contentLength", () => {
	test("a whole number of bytes", () => {
		expect(contentLength(new Headers({ "Content-Length": "620" }))).toBe(620);
	});

	test.each(["", "0", "-5", "1.5", "12abc"])("%p is no size", (raw) => {
		expect(contentLength(new Headers({ "Content-Length": raw }))).toBeNull();
	});

	test("a compressed body's length is not the file's", () => {
		const headers = { "Content-Encoding": "gzip", "Content-Length": "400" };
		expect(contentLength(new Headers(headers))).toBeNull();
	});
});

describe("progress in numbers and words", () => {
	test("rounds down, so 100% means every byte is here", () => {
		expect(progressPercent({ loaded: 999, total: 1000 })).toBe(99);
		expect(progressPercent({ loaded: 1000, total: 1000 })).toBe(100);
	});

	test("an unknown size has no percent, only bytes", () => {
		const progress = { loaded: 310 * KIB, total: null };
		expect(progressPercent(progress)).toBeNull();
		expect(progressText(progress)).toBe("310 KiB");
	});

	test("bytes of the whole, from 0", () => {
		const total = 620 * KIB;
		expect(progressText({ loaded: 0, total })).toBe("0 KiB of 620 KiB");
		expect(progressText({ loaded: 310 * KIB, total })).toBe(
			"310 KiB of 620 KiB"
		);
	});
});

describe("readWithProgress", () => {
	test("reports every chunk against the server's size", async () => {
		const { blob, steps } = await read(
			chunked([10, 20], { "Content-Length": "30", "Content-Type": "image/png" })
		);
		expect(steps).toEqual([
			{ loaded: 0, total: 30 },
			{ loaded: 10, total: 30 },
			{ loaded: 30, total: 30 },
		]);
		expect(blob.size).toBe(30);
		expect(blob.type).toBe("image/png");
	});

	test("no size anywhere: bytes only", async () => {
		const { steps } = await read(chunked([10]));
		expect(steps.map((step) => step.total)).toEqual([null, null]);
	});

	test("the page's size stands in until the file outgrows it", async () => {
		const { blob, steps } = await read(chunked([10, 20]), { size: 15 });
		expect(steps.map((step) => step.total)).toEqual([15, 15, null]);
		expect(blob.size).toBe(30);
	});

	test("fewer bytes than the server said is a broken download", async () => {
		const response = chunked([10], { "Content-Length": "30" });
		await expect(read(response)).rejects.toBeInstanceOf(FileCutShortError);
	});

	test("too large: before the first byte when the server says so", async () => {
		const response = chunked([10], { "Content-Length": "30" });
		await expect(read(response, { maxBytes: 20 })).rejects.toBeInstanceOf(
			FileTooLargeError
		);
	});

	test("too large: once that many bytes came when it does not", async () => {
		await expect(
			read(chunked([10, 20]), { maxBytes: 20 })
		).rejects.toBeInstanceOf(FileTooLargeError);
	});

	test("cancelling stops a body that is still coming", async () => {
		let stopped = false;
		const body = new ReadableStream<Uint8Array>({
			cancel() {
				stopped = true;
			},
			start(source) {
				source.enqueue(new Uint8Array(5));
			},
		});
		const controller = new AbortController();
		const reading = readWithProgress(new Response(body), {
			onProgress: ({ loaded }) => {
				if (loaded === 5) {
					// After this step the reader waits for a chunk that never comes.
					setTimeout(() => controller.abort(), 0);
				}
			},
			signal: controller.signal,
		});
		await expect(reading).rejects.toBeDefined();
		expect(stopped).toBe(true);
	});
});

describe("linkKind", () => {
	test("a file of this site is read in the page", () => {
		expect(linkKind("/downloads/sprays/titan-qr.vtf")).toBe("page");
		expect(linkKind("/api/files/1?download=1", { file: true })).toBe("page");
	});

	test("another host or a huge file is the browser's", () => {
		expect(linkKind("https://zeus.titan.tf/maps/a.bsp.bz2")).toBe("browser");
		expect(linkKind("//example.com/a.zip")).toBe("browser");
		expect(linkKind("https://example.com/v1/titan-tf-1.0.0.apk")).toBe(
			"browser"
		);
		expect(
			linkKind("/api/log", { file: true, size: IN_PAGE_MAX_BYTES + 1 })
		).toBe("browser");
	});

	test("a page is just a link", () => {
		expect(linkKind("https://gamebanana.com/mods/425789")).toBe("link");
		expect(linkKind("/brand")).toBe("link");
	});
});

describe("file names", () => {
	test("from a link, decoded and without its query", () => {
		expect(fileNameOf("https://a.b/x/Titan%20Desktop.exe?v=1")).toBe(
			"Titan Desktop.exe"
		);
		expect(fileNameOf("/x/100%.zip")).toBe("100%.zip");
		expect(fileNameOf("https://a.b/")).toBeNull();
	});

	test("from the server's header", () => {
		const headers = {
			"Content-Disposition": 'attachment; filename="a-hud.zip"',
		};
		expect(headerFileName(new Headers(headers))).toBe("a-hud.zip");
		expect(headerFileName(new Headers())).toBeNull();
	});
});

describe("downloadErrorText", () => {
	test("a lost connection", () => {
		expect(downloadErrorText(new TypeError("Failed to fetch"))).toContain(
			"Check your connection"
		);
	});

	test("the API's own refusal in its words", () => {
		const error = new ApiError(404, "EXPORT_EXPIRED", "This link has expired.");
		expect(downloadErrorText(error)).toBe("This link has expired.");
	});

	test.each([
		[401, "Sign in"],
		[404, "no longer here"],
		[429, "Wait a minute"],
		[502, "could not send"],
	])("HTTP %p", (status, words) => {
		const error = new ApiError(status, `HTTP_${status}`, "Bad");
		expect(downloadErrorText(error)).toContain(words);
	});
});
