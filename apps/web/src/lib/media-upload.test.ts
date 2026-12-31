/// <reference types="bun" />
import { afterEach, describe, expect, test } from "bun:test";
import { RequestTimeoutError } from "@hype/contracts/http-client";
import {
	MEDIA_UPLOAD_ATTEMPT_FIELD,
	MEDIA_UPLOAD_LIMITS,
} from "@hype/contracts/media-uploads";

import { ApiError } from "@/lib/api-client";
import {
	isPictureAtFault,
	otherFileProblem,
	PictureError,
	pictureProblem,
	picturesOf,
	uploadErrorText,
	uploadPicture,
} from "@/lib/media-upload";
import { platform, setPlatform } from "@/lib/platform";

const file = (type: string, name = "a") => new File(["x"], name, { type });
const transfer = (files: File[], text = "") => ({
	files,
	getData: (type: string) => (type === "text/plain" ? text : ""),
});

describe("the pictures of a paste or a drop", () => {
	test("picture files only, in their order", () => {
		const png = file("image/png", "1.png");
		const gif = file("image/gif", "2.gif");
		const found = picturesOf(transfer([png, file("application/zip"), gif]));
		expect(found.map(({ name }) => name)).toEqual(["1.png", "2.gif"]);
	});

	test("copied cells are text, though a picture comes with them", () => {
		expect(picturesOf(transfer([file("image/png")], "a\tb"))).toEqual([]);
		expect(picturesOf(transfer([file("image/png")], " \n"))).toHaveLength(1);
	});

	test("nothing was carried", () => {
		expect(picturesOf(null)).toEqual([]);
		expect(picturesOf(transfer([]))).toEqual([]);
	});
});

describe("other files of a paste or a drop", () => {
	test("a HEIC photo without a type counts as a picture, by its name", () => {
		const data = transfer([file("", "IMG_0001.HEIC")]);
		expect(picturesOf(data)).toHaveLength(1);
		expect(otherFileProblem(data)).toBeNull();
	});

	test("a video or an unknown file is named, also next to a picture", () => {
		for (const other of [file("video/mp4", "a.mp4"), file("", "a.rar")]) {
			expect(otherFileProblem(transfer([other]))).toContain("PNG, JPG");
			expect(otherFileProblem(transfer([file("image/png"), other]))).toContain(
				"PNG, JPG"
			);
		}
	});

	test("text and nothing at all are no problem", () => {
		expect(otherFileProblem(null)).toBeNull();
		expect(otherFileProblem(transfer([]))).toBeNull();
		expect(
			otherFileProblem(transfer([file("application/zip")], "words"))
		).toBeNull();
	});
});

test("only a refusal of the picture itself lets the next one go on", () => {
	expect(isPictureAtFault(new PictureError("too large"))).toBe(true);
	expect(isPictureAtFault(new ApiError(415, "MEDIA_NOT_A_PICTURE", "x"))).toBe(
		true
	);
	expect(isPictureAtFault(new ApiError(429, "MEDIA_HOURLY_CAP", "x"))).toBe(
		false
	);
	expect(isPictureAtFault(new TypeError("Failed to fetch"))).toBe(false);
});

describe("a file that cannot be sent", () => {
	test("the four types pass; one the browser does not know is sent", () => {
		for (const type of ["image/png", "image/jpeg", "image/webp", "image/gif"]) {
			expect(pictureProblem({ size: 10, type })).toBeNull();
		}
		expect(pictureProblem({ size: 10, type: "" })).toBeNull();
	});

	test("another kind of file and an empty one are refused", () => {
		for (const type of ["image/svg+xml", "application/zip", "video/mp4"]) {
			expect(pictureProblem({ size: 10, type })).toContain(
				"PNG, JPG, WebP or GIF"
			);
		}
		expect(pictureProblem({ size: 0, type: "image/png" })).toContain("empty");
	});

	test("a large photo and a HEIC one are not: they are made to fit", () => {
		const { stillBytes } = MEDIA_UPLOAD_LIMITS;
		for (const type of ["image/jpeg", "image/heic"]) {
			expect(pictureProblem({ size: stillBytes * 3, type })).toBeNull();
		}
	});
});

describe("a picture sent again", () => {
	const realFetch = globalThis.fetch;
	afterEach(() => {
		globalThis.fetch = realFetch;
	});

	/** Sends `picture` and says which try the page named. */
	const attemptOf = async (picture: File, answer: () => Promise<Response>) => {
		let attempt: unknown;
		globalThis.fetch = ((_url: string, init: RequestInit) => {
			attempt = (init.body as FormData).get(MEDIA_UPLOAD_ATTEMPT_FIELD);
			return answer();
		}) as unknown as typeof fetch;
		await uploadPicture(picture).catch(() => undefined);
		return attempt;
	};
	const gif = (name: string) =>
		new File(["GIF89a"], name, { lastModified: 1, type: "image/gif" });
	const lost = () => Promise.reject(new TypeError("Failed to fetch"));
	const stored = () => Promise.resolve(Response.json({ id: "a" }));
	const refused = () =>
		Promise.resolve(
			Response.json(
				{ error: { code: "MEDIA_UNREADABLE", message: "No." } },
				{ status: 422 }
			)
		);

	test("keeps its try until there is an answer, then is a new picture", async () => {
		const first = await attemptOf(gif("lost.gif"), lost);
		expect(first).toBeString();
		expect(await attemptOf(gif("lost.gif"), lost)).toBe(first);
		expect(await attemptOf(gif("other.gif"), stored)).not.toBe(first);
		expect(await attemptOf(gif("lost.gif"), stored)).toBe(first);
		expect(await attemptOf(gif("lost.gif"), stored)).not.toBe(first);
	});

	test("a refusal is an answer", async () => {
		const first = await attemptOf(gif("refused.gif"), refused);
		expect(await attemptOf(gif("refused.gif"), refused)).not.toBe(first);
	});
});

describe("an upload that is stopped after it was sent", () => {
	const site = platform();
	afterEach(() => setPlatform(site));

	/** Stops the upload once it is on its way; the answer comes after that. */
	const stopped = async (uploadProgress?: boolean) => {
		const control = new AbortController();
		setPlatform({
			...site,
			fetch: (_path, init) =>
				new Promise((resolve, reject) => {
					init?.signal?.addEventListener("abort", () =>
						reject(init.signal?.reason)
					);
					control.abort();
					resolve(Response.json({ id: "stored" }));
				}),
			uploadProgress,
		});
		const gif = new File(["GIF89a"], "s.gif", { type: "image/gif" });
		return await uploadPicture(gif, { signal: control.signal }).then(
			({ id }) => id,
			() => "stopped"
		);
	};

	test("the website stops it", async () => {
		expect(await stopped()).toBe("stopped");
	});

	test("the launcher cannot: it says which file is stored, to delete it", async () => {
		expect(await stopped(false)).toBe("stored");
	});
});

describe("why an upload failed", () => {
	test("the server's own reason", () => {
		expect(uploadErrorText(new ApiError(429, "ANY_CAP", "Try later."))).toBe(
			"Try later."
		);
	});

	test("a proxy's answer is not shown", () => {
		expect(uploadErrorText(new ApiError(502, "HTTP_502", "Bad Gateway"))).toBe(
			"The picture could not be uploaded. Try again."
		);
	});

	test("signed out, too slow, refused before sending, offline", () => {
		expect(
			uploadErrorText(new ApiError(401, "UNAUTHORIZED", "Not signed in"))
		).toBe("Sign in to upload a picture.");
		expect(uploadErrorText(new RequestTimeoutError(1000))).toContain(
			"took too long"
		);
		expect(uploadErrorText(new PictureError("This file is empty."))).toBe(
			"This file is empty."
		);
		expect(uploadErrorText(new TypeError("Failed to fetch"))).toBe(
			"The picture could not be uploaded. Try again."
		);
	});
});
