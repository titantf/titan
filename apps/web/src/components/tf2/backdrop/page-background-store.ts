"use client";

// The player's own page background: a still they rendered in Easy SFM,
// shown behind every page of the site. It is kept in this browser
// (IndexedDB for the picture, localStorage for how dim it sits), and every
// open tab hears of a change at once. Nothing is uploaded.

import { useSyncExternalStore } from "react";

const DB_NAME = "titan-page-background";
const STORE = "picture";
const KEY = "current";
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
	dim: Dim;
	/** When it was made, for the settings row. */
	made: number | null;
	/** An object URL of the picture, or null with none set. */
	url: string | null;
}

interface Saved {
	blob: Blob;
	made: number;
}

const NONE: PageBackground = { dim: DEFAULT_DIM, made: null, url: null };

let current: PageBackground = NONE;
let loaded = false;
const listeners = new Set<() => void>();
let channel: BroadcastChannel | null = null;

function open(): Promise<IDBDatabase> {
	return new Promise((resolve, reject) => {
		const request = indexedDB.open(DB_NAME, 1);
		request.onupgradeneeded = () => request.result.createObjectStore(STORE);
		request.onsuccess = () => resolve(request.result);
		request.onerror = () => reject(request.error);
	});
}

async function run<T>(
	mode: IDBTransactionMode,
	act: (store: IDBObjectStore) => IDBRequest<T>
): Promise<T> {
	const db = await open();
	try {
		return await new Promise<T>((resolve, reject) => {
			const request = act(db.transaction(STORE, mode).objectStore(STORE));
			request.onsuccess = () => resolve(request.result);
			request.onerror = () => reject(request.error);
		});
	} finally {
		db.close();
	}
}

function readDim(): Dim {
	try {
		const saved = localStorage.getItem(DIM_KEY);
		return DIMS.find((dim) => dim.id === saved)?.id ?? DEFAULT_DIM;
	} catch {
		return DEFAULT_DIM;
	}
}

function publish(next: PageBackground) {
	if (current.url && current.url !== next.url) {
		URL.revokeObjectURL(current.url);
	}
	current = next;
	for (const listener of listeners) {
		listener();
	}
}

/** Reads the saved picture again, as after another tab changed it. */
async function reload() {
	let saved: Saved | undefined;
	try {
		saved = await run<Saved | undefined>("readonly", (store) => store.get(KEY));
	} catch {
		saved = undefined;
	}
	publish({
		dim: readDim(),
		made: saved?.made ?? null,
		url: saved ? URL.createObjectURL(saved.blob) : null,
	});
}

function start() {
	if (loaded || typeof window === "undefined") {
		return;
	}
	loaded = true;
	reload();
	if ("BroadcastChannel" in window) {
		channel = new BroadcastChannel(CHANNEL);
		channel.onmessage = () => reload();
	}
}

function tellOtherTabs() {
	channel?.postMessage("changed");
}

function subscribe(listener: () => void) {
	start();
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
}

/** The page background set in this browser; none on the server. */
export function usePageBackground(): PageBackground {
	return useSyncExternalStore(
		subscribe,
		() => current,
		() => NONE
	);
}

/** Makes a picture the page background, here and in every open tab. */
export async function setPageBackground(blob: Blob): Promise<void> {
	start();
	const saved: Saved = { blob, made: Date.now() };
	await run("readwrite", (store) => store.put(saved, KEY));
	publish({ ...current, made: saved.made, url: URL.createObjectURL(blob) });
	tellOtherTabs();
}

/** Goes back to the site's own background. */
export async function clearPageBackground(): Promise<void> {
	start();
	await run("readwrite", (store) => store.delete(KEY));
	publish({ ...current, made: null, url: null });
	tellOtherTabs();
}

/** The picture now set, to put back after an undo; null with none. */
export async function pageBackgroundBlob(): Promise<Blob | null> {
	try {
		const saved = await run<Saved | undefined>("readonly", (store) =>
			store.get(KEY)
		);
		return saved?.blob ?? null;
	} catch {
		return null;
	}
}

export function setPageBackgroundDim(dim: Dim) {
	try {
		localStorage.setItem(DIM_KEY, dim);
	} catch {
		// Storage blocked: the dim holds for this page only.
	}
	publish({ ...current, dim });
	tellOtherTabs();
}
