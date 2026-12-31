/// <reference types="bun" />
// The pictures of a 3D avatar are uploaded first and named as the avatar after
// that. Without an answer to the second step they can be the avatar already,
// and deleting them left a broken picture (#5317).
import { afterEach, expect, test } from "bun:test";
import { MEDIA_UPLOADS_PATH } from "@hype/contracts/media-uploads";

import { type AvatarToSave, saveAvatar } from "./titan-avatar";

const realFetch = globalThis.fetch;

afterEach(() => {
	globalThis.fetch = realFetch;
});

// A GIF is sent as it is: there is no canvas here to draw a picture again.
const picture = (words: string) =>
	new Blob([`GIF89a ${words}`], { type: "image/gif" });

const AVATAR: AvatarToSave = {
	act: "stand",
	drawn: {
		motion: { frames: 2, ms: 80, sheet: picture("moves") },
		posed: true,
		still: picture("still"),
	},
	team: "red",
	tfClass: "soldier",
};

/** Saves the avatar with this answer to the last step; what got deleted. */
async function deletedAfter(status: number, code: string): Promise<string[]> {
	const deleted: string[] = [];
	let uploads = 0;
	globalThis.fetch = ((url: string, init?: RequestInit) => {
		if (init?.method === "DELETE") {
			deleted.push(String(url).split("/").at(-1) ?? "");
			return Promise.resolve(Response.json({ removed: true }));
		}
		if (String(url).endsWith(MEDIA_UPLOADS_PATH)) {
			uploads += 1;
			return Promise.resolve(Response.json({ id: `upload-${uploads}` }));
		}
		return Promise.resolve(
			Response.json({ error: { code, message: "No." } }, { status })
		);
	}) as unknown as typeof fetch;
	await expect(saveAvatar(AVATAR)).rejects.toThrow("No.");
	// The deletes run on their own.
	await new Promise((resolve) => setTimeout(resolve, 5));
	return deleted.sort();
}

test("pictures that may be the avatar by now stay", async () => {
	expect(await deletedAfter(503, "OUTCOME_UNKNOWN")).toEqual([]);
});

test("pictures of a refused avatar are deleted", async () => {
	expect(await deletedAfter(422, "NOT_YOUR_LOOK")).toEqual([
		"upload-1",
		"upload-2",
	]);
});
