// The downloads this tab is running (#471), one per file. They live outside
// React, so a second click never starts a second copy, every button of the
// same file shows the same state, and going to another page of the site does
// not stop one: it saves when it is done, and the button shows it on return.

import { parseApiResponse } from "@hype/contracts/http-client";

import {
	downloadErrorText,
	type FileProgress,
	FileTooLargeError,
	fileNameOf,
	headerFileName,
	IN_PAGE_MAX_BYTES,
	progressPercent,
	readWithProgress,
} from "@/lib/file-progress";
import { withTwoStep } from "@/lib/two-step-confirm";

export interface DownloadFile {
	/** Its own words for a failure; else {@link downloadErrorText}. */
	explain?: (error: unknown) => string;
	/** Where the file is. Also its identity: one download per href. */
	href: string;
	/** Stands in for the name until the server gives it. */
	label?: string;
	/** The saved file's name; else the server's, else the link's. */
	name?: string;
	/** Asks for the file another way than GET `href` (a POST that builds it). */
	open?: (signal: AbortSignal) => Promise<Response>;
	/** The size when the page knows it already. */
	size?: number | null;
}

export type DownloadState =
	/** Asked for; nothing came yet. */
	| { name: string; phase: "waiting" }
	| { name: string; phase: "reading"; progress: FileProgress }
	/** Every byte is here and the browser is saving the file. */
	| { bytes: number; name: string; phase: "done" }
	/** The browser downloads it itself, out of the page's sight. */
	| { name: string; phase: "browser" }
	| { name: string; phase: "cancelled" }
	| { message: string; name: string; phase: "failed" };

export const isRunning = (state: DownloadState | null): boolean =>
	state?.phase === "waiting" || state?.phase === "reading";

export interface DownloadDeps {
	fetch: (href: string, init: RequestInit) => Promise<Response>;
	/** Called when the first download starts and when the last one ends. */
	guard: (running: boolean) => void;
	/** Lets the browser download a link itself. */
	handOver: (href: string, name: string) => void;
	/** `setTimeout`, returning its undo. */
	later: (run: () => void, ms: number) => () => void;
	now: () => number;
	save: (blob: Blob, name: string) => void;
}

/** A finished note stays this long; a failure stays until the next try. */
export const NOTE_MS = 20_000;
/** At most this often while the percent stands still (a redraw per chunk is waste). */
const REDRAW_MS = 100;
/** A second click this soon is a double click, not a second copy. */
export const DOUBLE_CLICK_MS = 2000;

export function createDownloads(deps: DownloadDeps) {
	const states = new Map<string, DownloadState>();
	const running = new Map<string, AbortController>();
	const notes = new Map<string, () => void>();
	const handedAt = new Map<string, number>();
	const listeners = new Set<() => void>();

	function set(href: string, state: DownloadState | null) {
		notes.get(href)?.();
		notes.delete(href);
		if (state) {
			states.set(href, state);
		} else {
			states.delete(href);
		}
		if (state && !isRunning(state) && state.phase !== "failed") {
			notes.set(
				href,
				deps.later(() => set(href, null), NOTE_MS)
			);
		}
		for (const listener of listeners) {
			listener();
		}
	}

	const nameOf = (file: DownloadFile) =>
		file.name ?? file.label ?? fileNameOf(file.href) ?? "the file";

	/** Draws a step only when the player would see a difference. */
	function reporter(file: DownloadFile, name: string) {
		let drawnAt = Number.NEGATIVE_INFINITY;
		let percent: number | null = null;
		return (progress: FileProgress) => {
			const next = progressPercent(progress);
			const now = deps.now();
			if (next === percent && now - drawnAt < REDRAW_MS) {
				return;
			}
			drawnAt = now;
			percent = next;
			set(file.href, { name, phase: "reading", progress });
		};
	}

	/** Asks for the file; throws the server's refusal. */
	async function request(file: DownloadFile, signal: AbortSignal) {
		const response = file.open
			? await file.open(signal)
			: await deps.fetch(file.href, { signal });
		if (!response.ok) {
			await parseApiResponse(response);
		}
		return response;
	}

	async function run(file: DownloadFile, signal: AbortSignal) {
		// As the api client: two-step sign-in (#484) is asked, then once more.
		const response = await withTwoStep(() => request(file, signal), true);
		signal.throwIfAborted();
		const name = file.name ?? headerFileName(response.headers) ?? nameOf(file);
		const blob = await readWithProgress(response, {
			// A file that is built for one request has no link to hand over.
			maxBytes: file.open ? undefined : IN_PAGE_MAX_BYTES,
			onProgress: reporter(file, name),
			signal,
			size: file.size,
		});
		signal.throwIfAborted();
		deps.save(blob, name);
		set(file.href, { bytes: blob.size, name, phase: "done" });
	}

	/** Reads the file in the page. Does nothing while it is already running. */
	async function start(file: DownloadFile): Promise<void> {
		const { href } = file;
		if (running.has(href)) {
			return;
		}
		const name = nameOf(file);
		const controller = new AbortController();
		running.set(href, controller);
		if (running.size === 1) {
			deps.guard(true);
		}
		set(href, { name, phase: "waiting" });
		try {
			await run(file, controller.signal);
		} catch (error) {
			if (controller.signal.aborted) {
				set(href, { name, phase: "cancelled" });
			} else if (error instanceof FileTooLargeError) {
				deps.handOver(href, name);
				set(href, { name, phase: "browser" });
			} else {
				const message = (file.explain ?? downloadErrorText)(error);
				set(href, { message, name, phase: "failed" });
			}
		} finally {
			running.delete(href);
			if (running.size === 0) {
				deps.guard(false);
			}
		}
	}

	/**
	 * A click is about to give this file to the browser: says so, and returns
	 * false for the second half of a double click, which the link must ignore.
	 */
	function handToBrowser(file: DownloadFile): boolean {
		const now = deps.now();
		const before = handedAt.get(file.href);
		if (before !== undefined && now - before < DOUBLE_CLICK_MS) {
			return false;
		}
		handedAt.set(file.href, now);
		set(file.href, { name: nameOf(file), phase: "browser" });
		return true;
	}

	return {
		cancel: (href: string) => running.get(href)?.abort(),
		get: (href: string): DownloadState | null => states.get(href) ?? null,
		handToBrowser,
		start,
		subscribe: (listener: () => void) => {
			listeners.add(listener);
			return () => {
				listeners.delete(listener);
			};
		},
	};
}

function clickLink(href: string, name: string) {
	const link = document.createElement("a");
	link.href = href;
	link.download = name;
	document.body.append(link);
	link.click();
	link.remove();
}

/** Hands a file the page already holds to the browser to save. */
export function saveBlob(blob: Blob, name: string): void {
	const href = URL.createObjectURL(blob);
	clickLink(href, name);
	// Some browsers read the URL only after click() returns.
	setTimeout(() => URL.revokeObjectURL(href), 60_000);
}

/** Closing the tab would lose the file, so the browser asks first. */
const askBeforeLeaving = (event: BeforeUnloadEvent) => event.preventDefault();

export const downloads = createDownloads({
	fetch: (href, init) => fetch(href, init),
	guard: (on) =>
		on
			? window.addEventListener("beforeunload", askBeforeLeaving)
			: window.removeEventListener("beforeunload", askBeforeLeaving),
	handOver: clickLink,
	later: (run, ms) => {
		const timer = setTimeout(run, ms);
		return () => clearTimeout(timer);
	},
	now: () => performance.now(),
	save: saveBlob,
});
