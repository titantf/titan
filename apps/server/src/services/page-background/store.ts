// Where each account's page background is kept: the user uploads storage
// (services/workshop/upload-storage.ts, GridFS) in a bucket of its own. One
// object per account, named from the session's user id alone, so nothing a
// client sends ever reaches a storage key; a new picture replaces the old.

import { createHash } from "node:crypto";

import { PAGE_BACKGROUND_TYPE } from "@hype/contracts/page-background";
import type { UploadStorage } from "../workshop/upload-storage";
import { gridFsStorage } from "../workshop/upload-storage";

/** GridFS bucket of the page backgrounds (`page_backgrounds.files` / `.chunks`). */
export const PAGE_BACKGROUND_BUCKET = "page_backgrounds";

/** A Better Auth user id: 24 hex digits. */
const USER_ID = /^[a-f0-9]{24}$/u;

let storage: UploadStorage = gridFsStorage(PAGE_BACKGROUND_BUCKET);

/** Swap the driver (tests: a storage that fails). Returns the previous one. */
export function setPageBackgroundStorage(next: UploadStorage): UploadStorage {
	const previous = storage;
	storage = next;
	return previous;
}

/** The storage key of an account's picture; refuses anything but a user id. */
export function pageBackgroundKey(userId: string): string {
	if (!USER_ID.test(userId)) {
		throw new Error("Page background: not a user id");
	}
	return `page-background/${userId}.webp`;
}

export interface StoredPicture {
	bytes: Uint8Array<ArrayBuffer>;
	/** Strong validator of the bytes, quoted, for ETag. */
	etag: string;
}

/** The account's picture, or null when it has none. */
export async function readPageBackground(
	userId: string
): Promise<StoredPicture | null> {
	const bytes = await storage.get(pageBackgroundKey(userId));
	if (!bytes) {
		return null;
	}
	const hash = createHash("sha256").update(bytes).digest("base64url");
	return { bytes, etag: `"${hash}"` };
}

/** Keeps `webp` as the account's picture, replacing any it had. */
export async function writePageBackground(
	userId: string,
	webp: Uint8Array
): Promise<void> {
	await storage.put(pageBackgroundKey(userId), webp, {
		contentType: PAGE_BACKGROUND_TYPE,
	});
}

/** Clears the account's picture; answers whether there was one. */
export async function removePageBackground(userId: string): Promise<boolean> {
	const key = pageBackgroundKey(userId);
	const had = (await storage.get(key)) !== null;
	if (had) {
		await storage.delete(key);
	}
	return had;
}
