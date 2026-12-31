// The page background on the account (`/api/page-background`), and what a
// browser does with its own copy once it knows what the account has.

import {
	PAGE_BACKGROUND_FIELD,
	PAGE_BACKGROUND_PATH,
	type PageBackgroundRemoved,
	type PageBackgroundSaved,
} from "@hype/contracts/page-background";

import { api, parseApiResponse } from "@/lib/api-client";
import { siteFetch } from "@/lib/platform";
import { sendForm } from "@/lib/send-form";

import type { SavedPicture } from "./page-background-db";

const NO_CONTENT = 204;
const NOT_MODIFIED = 304;

/** What the account has: nothing, what this browser has, or a picture. */
export type AccountPicture = "none" | "same" | { blob: Blob; etag?: string };

/** Asks for the account's picture; with `etag`, only if it is another one. */
export async function fetchAccountPicture(
	etag?: string
): Promise<AccountPicture> {
	const res = await siteFetch(PAGE_BACKGROUND_PATH, {
		cache: "no-store",
		credentials: "include",
		headers: etag ? { "If-None-Match": etag } : undefined,
	});
	if (res.status === NOT_MODIFIED) {
		return "same";
	}
	if (res.status === NO_CONTENT) {
		return "none";
	}
	if (!res.ok) {
		// Throws the API's own error.
		await parseApiResponse(res);
	}
	return { blob: await res.blob(), etag: res.headers.get("etag") ?? undefined };
}

/** Puts a picture on the signed-in account, in place of any it had. */
export function putAccountPicture(blob: Blob): Promise<PageBackgroundSaved> {
	const form = new FormData();
	form.append(PAGE_BACKGROUND_FIELD, blob, "background");
	return sendForm<PageBackgroundSaved>("PUT", PAGE_BACKGROUND_PATH, form);
}

export function deleteAccountPicture(): Promise<PageBackgroundRemoved> {
	return api.delete<PageBackgroundRemoved>(PAGE_BACKGROUND_PATH);
}

/**
 * The picture this browser should show, given what the account has. A
 * picture that was never saved to an account exists only here, so it always
 * stays; any other copy follows the account of whoever is signed in.
 */
export function afterSync(
	local: SavedPicture | null,
	account: AccountPicture,
	userId: string,
	now: number
): SavedPicture | null {
	if (local && !local.account) {
		return local;
	}
	if (account === "same") {
		return local && { ...local, account: userId };
	}
	if (account === "none") {
		return null;
	}
	return { ...account, account: userId, made: now };
}
