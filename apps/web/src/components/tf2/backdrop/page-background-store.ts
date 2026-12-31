"use client";

// The player's own page background: a still they rendered in Easy SFM,
// shown behind every page of the site. Signed in, it is saved to the account
// (page-background-account.ts) and follows the player to every device. This
// browser keeps a copy (page-background-db.ts) that shows at once, also when
// the account could not be reached. The copy of an account shows only to its
// player; a picture made while signed out is this browser's, for anyone.
// How dim it sits is this browser's alone. Every open tab hears of a change
// at once.

import { useSyncExternalStore } from "react";

import { useMe } from "@/hooks/use-me";

import {
	afterSync,
	deleteAccountPicture,
	fetchAccountPicture,
	putAccountPicture,
} from "./page-background-account";
import { pictureSlot, type SavedPicture } from "./page-background-db";

const DIM_KEY = "titan-page-background-dim";
const CHANNEL = "titan-page-background";

/** How far the page colour covers the picture. */
export const DIMS = [
	{ id: "low", name: "Bright" },
	{ id: "mid", name: "Medium" },
	{ id: "high", name: "Dim" },
] as const;

export type Dim = (typeof DIMS)[number]["id"];

const DEFAULT_DIM: Dim = "mid";

export interface PageBackground {
	/** The user id whose account has the picture; null: only this browser. */
	account: string | null;
	dim: Dim;
	/** On its way to the account. */
	sending: boolean;
	/** An object URL of the picture, or null with none set. */
	url: string | null;
}

const NONE: PageBackground = {
	account: null,
	dim: DEFAULT_DIM,
	sending: false,
	url: null,
};

let current: PageBackground = NONE;
let picture: SavedPicture | null = null;
let ready: Promise<void> | null = null;
/** Writes to the account go one after the other, in the order they came. */
let queue: Promise<unknown> = Promise.resolve();
/** Whose account this page load has already asked. */
let syncedFor: string | null = null;
const listeners = new Set<() => void>();
let channel: BroadcastChannel | null = null;

function readDim(): Dim {
	try {
		const saved = localStorage.getItem(DIM_KEY);
		return DIMS.find((dim) => dim.id === saved)?.id ?? DEFAULT_DIM;
	} catch {
		return DEFAULT_DIM;
	}
}

function publish(change: Partial<PageBackground>) {
	current = { ...current, ...change };
	for (const listener of listeners) {
		listener();
	}
}

/** Shows `next`; the same picture keeps its URL, so nothing flickers. */
function show(next: SavedPicture | null) {
	const old = current.url;
	const same = Boolean(old) && picture?.made === next?.made;
	picture = next;
	const url = next && !same ? URL.createObjectURL(next.blob) : null;
	publish({ account: next?.account ?? null, url: same ? old : url });
	if (old && !same) {
		URL.revokeObjectURL(old);
	}
}

/** Reads the saved picture again, as after another tab changed it. */
async function reload() {
	const saved = await pictureSlot.read();
	publish({ dim: readDim() });
	show(saved);
}

function start(): Promise<void> {
	if (typeof window === "undefined") {
		return Promise.resolve();
	}
	if (!ready) {
		ready = reload();
		if ("BroadcastChannel" in window) {
			channel = new BroadcastChannel(CHANNEL);
			channel.onmessage = () => reload();
		}
	}
	return ready;
}

function tellOtherTabs() {
	channel?.postMessage("changed");
}

/** Keeps and shows `next`; storage that is off keeps it for this page only. */
async function keep(next: SavedPicture | null): Promise<void> {
	show(next);
	try {
		await pictureSlot.write(next);
		tellOtherTabs();
	} catch {
		// The picture still shows until the page is left.
	}
}

function subscribe(listener: () => void) {
	start();
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
}

/**
 * Whether `viewer` may see the picture of `account`: a user id, null while
 * signed out, undefined while it is not known who looks.
 */
export const showsTo = (
	account: string | null | undefined,
	viewer: string | null | undefined
): boolean => !account || viewer === undefined || account === viewer;

/**
 * The page background of who looks, in this browser; none on the server, and
 * none while the copy here is another player's.
 */
export function usePageBackground(): PageBackground {
	const { data: me } = useMe();
	const set = useSyncExternalStore(
		subscribe,
		() => current,
		() => NONE
	);
	const viewer = me === undefined ? undefined : (me?.user.id ?? null);
	return showsTo(set.account, viewer)
		? set
		: { ...set, account: null, url: null };
}

function inOrder<T>(act: () => Promise<T>): Promise<T> {
	const done = queue.then(act);
	queue = done.catch(() => undefined);
	return done;
}

/**
 * Brings the account's picture here, once per page load. A failure leaves
 * this browser's copy as it is.
 */
export async function syncPageBackground(userId: string): Promise<void> {
	if (syncedFor === userId) {
		return;
	}
	syncedFor = userId;
	await start();
	await inOrder(async () => {
		const before = picture;
		if (before && !before.account) {
			return;
		}
		// Another player's copy (a shared computer) is no answer to "same".
		const etag = before?.account === userId ? before.etag : undefined;
		const account = await fetchAccountPicture(etag);
		const next = afterSync(before, account, userId, Date.now());
		// A picture set while the answer was on its way wins.
		if (picture === before && next !== before && account !== "same") {
			await keep(next);
		}
	}).catch(() => undefined);
}

/**
 * Sends the picture of this browser to the account. False when it could not
 * be saved there (offline, refused, too large): it then stays only here.
 */
export async function savePictureToAccount(userId: string): Promise<boolean> {
	await start();
	return inOrder(async () => {
		const sent = picture;
		if (!sent || sent.account === userId) {
			return true;
		}
		publish({ sending: true });
		try {
			await putAccountPicture(sent.blob);
			if (picture?.made === sent.made) {
				await keep({ ...sent, account: userId, etag: undefined });
			}
			return true;
		} catch {
			return false;
		} finally {
			publish({ sending: false });
		}
	});
}

/**
 * Makes a picture the page background: at once in this browser and its open
 * tabs, then on the account of `userId` (null while signed out).
 */
export async function setPageBackground(
	blob: Blob,
	userId: string | null
): Promise<void> {
	await start();
	await keep({ blob, made: Date.now() });
	if (userId) {
		savePictureToAccount(userId);
	}
}

/**
 * Goes back to the site's own background, here and on the account. Throws,
 * and removes nothing, when the account still has it and can't be reached:
 * the picture would be back on the next page.
 */
export async function clearPageBackground(
	userId: string | null
): Promise<void> {
	await start();
	await inOrder(async () => {
		if (userId) {
			try {
				await deleteAccountPicture();
			} catch (error) {
				if (picture?.account === userId) {
					throw error;
				}
			}
		}
		await keep(null);
	});
}

/**
 * The picture `viewer` has now, to put back after an undo; null with none.
 * Another player's is not theirs to put back.
 */
export async function pageBackgroundBlob(
	viewer?: string | null
): Promise<Blob | null> {
	await start();
	return picture && showsTo(picture.account, viewer) ? picture.blob : null;
}

export function setPageBackgroundDim(dim: Dim) {
	try {
		localStorage.setItem(DIM_KEY, dim);
	} catch {
		// Storage blocked: the dim holds for this page only.
	}
	publish({ dim });
	tellOtherTabs();
}
