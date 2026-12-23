/**
 * The pictures attached to a post or a comment that is being written, without
 * React (unit-tested): they upload one after another as soon as they are
 * picked, and go into the text as Markdown when it is sent.
 *
 * A picture that does not end up in a post is deleted from storage: when it
 * is taken out, when the draft is dropped, and when the page is left. One
 * that was sent with a post never is, also not while nobody knows whether
 * that post went through.
 */
import type { MediaUpload } from "@hype/contracts/media-uploads";

import type { UploadOptions } from "./media-upload";

/** Pictures of one post or comment. */
export const MAX_ATTACHED = 10;

export type AttachedState = "waiting" | "uploading" | "done" | "failed";

export interface AttachedPicture {
	/** Why it could not be sent (state "failed"). */
	error: string | null;
	/** Null for a picture the post had before it was edited (`posted`). */
	file: File | null;
	id: string;
	/**
	 * Its address in a post that is being edited (#1574): already stored, not
	 * uploaded by this draft, so never deleted by it.
	 */
	posted: string | null;
	/** An address of the picked file in this page, for the preview. */
	preview: string;
	/** How much has been sent, from 0 to 1. */
	progress: number;
	state: AttachedState;
	/** The stored picture (state "done"). */
	upload: MediaUpload | null;
	/** Went out with a post that may exist: its file stays. */
	used: boolean;
}

export interface AttachmentDeps {
	errorText: (error: unknown) => string;
	preview: (file: File) => string;
	/** Gives the preview's memory back. */
	release: (preview: string) => void;
	remove: (id: string, leaving: boolean) => Promise<void>;
	upload: (file: File, options: UploadOptions) => Promise<MediaUpload>;
}

/** The text with its pictures below it, each on a line of its own. */
export function withPictures(text: string, urls: readonly string[]): string {
	const pictures = urls.map((url) => `![](${url})`).join("\n\n");
	return [text.trim(), pictures].filter(Boolean).join("\n\n");
}

/** Characters the pictures take of the text's limit. */
export const picturesLength = (urls: readonly string[]): number =>
	urls.length > 0 ? withPictures("x", urls).length - 1 : 0;

const LAST_PICTURE_RE = /(?:^|\n\n)!\[\]\((\S+)\)$/;

/** Undoes `withPictures`: the words, and the pictures below them. */
export function splitPictures(content: string): {
	text: string;
	urls: string[];
} {
	let text = content.trim();
	const urls: string[] = [];
	for (;;) {
		const found = LAST_PICTURE_RE.exec(text);
		if (!found?.[1]) {
			return { text, urls };
		}
		urls.unshift(found[1]);
		text = text.slice(0, found.index).trimEnd();
	}
}

/** Where the picture is stored, or null while it is not. */
export const storedUrl = ({ posted, upload }: AttachedPicture) =>
	posted ?? upload?.url ?? null;

const samePictures = (a: readonly string[], b: readonly string[]) =>
	a.length === b.length && a.every((url, index) => url === b[index]);

/**
 * What an edited post says (#1574): `message` itself, letter for letter,
 * while neither its words nor its pictures changed.
 */
export function editedContent(
	message: string,
	text: string,
	urls: readonly string[]
): string {
	const was = splitPictures(message);
	return text === was.text && samePictures(urls, was.urls)
		? message
		: withPictures(text, urls);
}

/** `posted`: the pictures of the post that is being edited, in its order. */
export function createAttachments(
	deps: AttachmentDeps,
	posted: readonly string[] = []
) {
	let items: readonly AttachedPicture[] = posted.map((url, index) => ({
		error: null,
		file: null,
		id: `posted-${index + 1}`,
		posted: url,
		preview: url,
		progress: 1,
		state: "done",
		upload: null,
		used: true,
	}));
	/** The one upload that runs, and how to stop it. */
	let running: { controller: AbortController; id: string } | null = null;
	let closed = false;
	let made = 0;
	const listeners = new Set<() => void>();

	const set = (changed: readonly AttachedPicture[]) => {
		items = changed;
		for (const listener of listeners) {
			listener();
		}
	};
	const change = (id: string, part: Partial<AttachedPicture>) =>
		set(items.map((item) => (item.id === id ? { ...item, ...part } : item)));
	const find = (id: string) => items.find((item) => item.id === id);

	const deleteFile = (upload: MediaUpload | null, leaving = false) => {
		if (upload) {
			// Best effort: nobody waits for it, and the player is told nothing.
			deps.remove(upload.id, leaving).catch(() => undefined);
		}
	};
	/** The picture leaves the draft: its upload stops and its file goes. */
	const drop = (item: AttachedPicture, leaving = false) => {
		if (!item.posted) {
			deps.release(item.preview);
		}
		if (running?.id === item.id && item.progress < 1) {
			running.controller.abort();
		}
		if (!item.used) {
			deleteFile(item.upload, leaving);
		}
	};

	const next = async (): Promise<void> => {
		const item = items.find(({ state }) => state === "waiting");
		if (running || !item?.file) {
			return;
		}
		const controller = new AbortController();
		const mine = { controller, id: item.id };
		running = mine;
		change(item.id, { progress: 0, state: "uploading" });
		try {
			const upload = await deps.upload(item.file, {
				onProgress: (progress) => {
					if (find(item.id)?.state === "uploading") {
						change(item.id, { progress });
					}
				},
				signal: controller.signal,
			});
			if (find(item.id)?.state === "uploading" && running === mine) {
				change(item.id, { progress: 1, state: "done", upload });
			} else {
				// Taken out when all of it was already sent.
				deleteFile(upload);
			}
		} catch (error) {
			if (running === mine) {
				change(item.id, { error: deps.errorText(error), state: "failed" });
			}
		}
		if (running === mine) {
			running = null;
			await next();
		}
	};

	const clear = (leaving = false) => {
		const all = items;
		for (const item of all) {
			drop(item, leaving);
		}
		running = null;
		set([]);
	};

	return {
		/** Takes picked files; the answer is how many were left out. */
		add(files: readonly File[]): number {
			const taken = files.slice(0, Math.max(0, MAX_ATTACHED - items.length));
			if (taken.length > 0) {
				set([
					...items,
					...taken.map((file): AttachedPicture => {
						made += 1;
						return {
							error: null,
							file,
							id: `picture-${made}`,
							posted: null,
							preview: deps.preview(file),
							progress: 0,
							state: "waiting",
							upload: null,
							used: false,
						};
					}),
				]);
				next();
			}
			return files.length - taken.length;
		},
		/** The draft is dropped. */
		clear: () => clear(),
		/** The composer is gone from the page. */
		close() {
			closed = true;
			const kept = items.filter((item) => item.posted);
			clear();
			// A page the router only hides comes back with its edit: without these
			// a save would take the post's own pictures out.
			if (kept.length > 0) {
				set(kept);
			}
		},
		/**
		 * The post with `sent` was refused: the pictures are the draft's again.
		 * `uncertain`: it may exist all the same, so their files stay.
		 */
		failed(sent: readonly AttachedPicture[], uncertain: boolean) {
			const ids = new Set(sent.map(({ id }) => id));
			set(
				items.map((item) =>
					ids.has(item.id) ? { ...item, used: uncertain } : item
				)
			);
		},
		get: () => items,
		/** The page goes away, perhaps to come back (`returned`). */
		leaving() {
			for (const item of items) {
				if (item.upload && !item.used) {
					deleteFile(item.upload, true);
				}
			}
		},
		/**
		 * Puts the picture at place `to` (from 0): the post's pictures go out in
		 * this order (`urls`, `withPictures`). Uploads go on as they were.
		 */
		move(id: string, to: number) {
			const from = items.findIndex((entry) => entry.id === id);
			const item = items[from];
			const place = Math.min(Math.max(0, to), items.length - 1);
			if (!item || from === place) {
				return;
			}
			const moved = items.filter((other) => other.id !== id);
			moved.splice(place, 0, item);
			set(moved);
		},
		open() {
			closed = false;
		},
		/** The post with `sent` is there: they are its pictures now. */
		posted(sent: readonly AttachedPicture[]) {
			const ids = new Set(sent.map(({ id }) => id));
			for (const item of sent) {
				if (!item.posted) {
					deps.release(item.preview);
				}
			}
			set(items.filter(({ id }) => !ids.has(id)));
		},
		/**
		 * Pictures taken with `take` come back to the draft after a refusal, or
		 * are deleted when there is no draft to come back to.
		 */
		putBack(
			sent: readonly AttachedPicture[],
			uncertain: boolean,
			wanted: boolean
		) {
			const back = sent.map((item) => ({ ...item, used: uncertain }));
			if (wanted && !closed) {
				set([...back, ...items]);
				return;
			}
			for (const item of back) {
				drop(item);
			}
		},
		remove(id: string) {
			const item = find(id);
			if (!item) {
				return;
			}
			const ran = running?.id === id;
			drop(item);
			set(items.filter((other) => other.id !== id));
			if (ran) {
				running = null;
				next();
			}
		},
		retry(id: string) {
			if (find(id)?.state === "failed") {
				change(id, { error: null, progress: 0, state: "waiting" });
				next();
			}
		},
		/** The page came back after `leaving`: the files are sent again. */
		returned() {
			set(
				items.map((item) =>
					item.upload && !item.used
						? { ...item, progress: 0, state: "waiting", upload: null }
						: item
				)
			);
			next();
		},
		/** The post goes out now: its pictures, which are no longer deleted. */
		send(): readonly AttachedPicture[] {
			set(items.map((item) => ({ ...item, used: true })));
			return items;
		},
		subscribe(listener: () => void) {
			listeners.add(listener);
			return () => {
				listeners.delete(listener);
			};
		},
		/** Like `send`, and the draft is empty at once (comments). */
		take(): readonly AttachedPicture[] {
			const sent = items.map((item) => ({ ...item, used: true }));
			set([]);
			return sent;
		},
	};
}

export type Attachments = ReturnType<typeof createAttachments>;
