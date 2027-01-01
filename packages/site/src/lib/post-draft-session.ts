/**
 * One post, forum thread or comment that is being written (#240), without
 * React (unit-tested): it saves itself to the writer's account while they
 * write, when its window closes and when the page is left. It lives longer
 * than its box, so a picture that was still on its way is saved as well.
 */
import { plainMentions } from "@hype/contracts/mentions";
import type { PostDraft, PostDraftInput } from "@hype/contracts/post-drafts";
import { type DraftKind, hasDraftContent } from "@hype/contracts/social-limits";

import { type Attachments, storedUrl } from "./picture-attachments";

/** Wait after a change before it is saved. */
const SAVE_AFTER_MS = 2000;
/** Waits before a failed save is tried again. */
const RETRY_AFTER_MS = [5000, 15_000, 45_000];

/** What the account has: no draft, or nobody knows after a failed save. */
const NOTHING = "";
const UNKNOWN = "?";

/** What the writer chose, apart from the pictures. */
export type DraftWords = Pick<
	PostDraft,
	| "allowReactions"
	| "approveReplies"
	| "audience"
	| "cardOff"
	| "replyAudience"
	| "replyTo"
	| "text"
	| "thread"
>;

export const NO_WORDS: DraftWords = {
	allowReactions: false,
	approveReplies: false,
	audience: "public",
	cardOff: null,
	replyAudience: "anyone",
	replyTo: null,
	text: "",
	thread: null,
};

/** What this browser keeps while the account does not have it. */
export interface DraftCopies {
	/** The account has it, or it is gone there: no copy is needed. */
	forget: (id: string) => void;
	/** It was posted or deleted, and must not come back. */
	gone: (id: string, posted: boolean) => void;
	keep: (draft: PostDraft) => void;
}

export interface DraftSessionDeps {
	copies?: DraftCopies;
	/** `posted`: its pictures belong to the post now and stay. */
	remove: (id: string, posted: boolean) => Promise<unknown>;
	/** Answers when the account saved it. */
	save: (id: string, body: PostDraftInput) => Promise<{ updatedAt: string }>;
	saveAfterMs?: number;
}

export interface DraftSessionStart {
	/** When the account saved what it starts with ("": never). */
	base: string;
	/** The box it comes back to by itself (null: it waits in the list). */
	box: string | null;
	/** Whose guestbook it is for (null: an ordinary post). */
	guestbook: PostDraft["guestbook"];
	/** Made by the browser: saving again updates the same draft. */
	id: string;
	kind: DraftKind;
	pictures: Attachments;
	/** The account has it already, exactly like this (null: nobody knows). */
	saved: boolean | null;
	words: DraftWords;
}

/** "@Name " alone, which the Reply button puts in an empty box. */
const MENTION_RE = /^\s*(?:@\[[^\]]*\]\([^)]*\)|@\S+)\s*$/;

export function createDraftSession(
	deps: DraftSessionDeps,
	start: DraftSessionStart
) {
	const { guestbook, id, kind, pictures, saved } = start;
	let { base, box, words } = start;
	const listeners = new Set<() => void>();
	/** Posted, deleted or put away: it never saves again. */
	let ended = false;
	/** The post itself is on its way. */
	let sending = false;
	let timer: ReturnType<typeof setTimeout> | undefined;
	let failures = 0;
	let problem: unknown = null;
	let running: Promise<boolean> | null = null;
	/** The content that is being saved right now. */
	let flying: string | null = null;

	const stored = () => pictures.get().flatMap((item) => storedUrl(item) ?? []);
	const body = (): PostDraftInput | null => {
		const now = { ...words, pictures: stored() };
		const onlyMention =
			words.replyTo !== null &&
			now.pictures.length === 0 &&
			MENTION_RE.test(words.text);
		return hasDraftContent(now) && !onlyMention
			? {
					...now,
					box,
					guestbookSteamId: guestbook?.steamId ?? null,
					kind,
				}
			: null;
	};
	const content = () => {
		const now = body();
		return now ? JSON.stringify(now) : NOTHING;
	};
	const uploading = () =>
		pictures
			.get()
			.some(({ state }) => state === "uploading" || state === "waiting");

	const opened = content();
	let kept = saved ? opened : NOTHING;
	if (saved === null) {
		kept = UNKNOWN;
	}

	const dirty = () => {
		if (ended) {
			return false;
		}
		const now = content();
		// Its only picture is still on its way: not an empty draft.
		return now !== kept && !(now === NOTHING && uploading());
	};

	/** This browser remembers it until the account has heard of it. */
	const keepHere = () => {
		if (body()) {
			deps.copies?.keep({
				...words,
				box,
				guestbook,
				id,
				kind,
				pictures: stored(),
				updatedAt: base,
			});
		} else if (kept === NOTHING) {
			deps.copies?.forget(id);
		} else {
			deps.copies?.gone(id, false);
		}
	};

	const send = async (): Promise<boolean> => {
		const now = body();
		const sent = content();
		flying = sent;
		try {
			if (now) {
				({ updatedAt: base } = await deps.save(id, now));
			} else {
				await deps.remove(id, false);
			}
			kept = sent;
			failures = 0;
			problem = null;
			// What was typed since is still only here.
			if (!ended && content() === sent) {
				deps.copies?.forget(id);
			}
			return true;
		} catch (error) {
			kept = UNKNOWN;
			failures += 1;
			problem = error;
			if (!ended) {
				keepHere();
			}
			return false;
		} finally {
			if (flying === sent) {
				flying = null;
			}
		}
	};
	/** `posted` and `drop` wait for every save that is still on its way. */
	const track = async (task: Promise<boolean>): Promise<boolean> => {
		const before = running;
		const all = before ? before.then(() => task) : task;
		running = all;
		const done = await all;
		if (running === all) {
			running = null;
		}
		later();
		return done;
	};

	const rest = () => {
		clearTimeout(timer);
		timer = undefined;
	};
	const later = () => {
		if (timer !== undefined || running || sending || !dirty()) {
			return;
		}
		const wait =
			failures > 0
				? RETRY_AFTER_MS[failures - 1]
				: (deps.saveAfterMs ?? SAVE_AFTER_MS);
		if (wait !== undefined) {
			timer = setTimeout(() => {
				timer = undefined;
				once();
			}, wait);
		}
	};
	/** One save at a time; what changed meanwhile waits for the next. */
	const once = (): Promise<boolean> => {
		rest();
		return track(send());
	};

	const save = async (): Promise<boolean> => {
		if (running) {
			await running;
			return save();
		}
		if (sending || !dirty()) {
			return true;
		}
		return (await once()) ? save() : false;
	};

	const end = () => {
		ended = true;
		rest();
		unsubscribe();
	};
	const unsubscribe = pictures.subscribe(later);
	const write = (next: DraftWords) => {
		words = next;
		if (failures > 0) {
			failures = 0;
			rest();
		}
		later();
		for (const listener of [...listeners]) {
			listener();
		}
	};
	/** The browser remembers it is gone until the account does. */
	const mark = (posted: boolean) => {
		if (kept !== NOTHING || running) {
			deps.copies?.gone(id, posted);
		} else {
			deps.copies?.forget(id);
		}
	};
	if (saved === null) {
		later();
	}

	return {
		/** When the account saved it last ("": never). */
		base: () => base,
		box: () => box,
		/** The writer deleted it in the list. */
		async drop(): Promise<void> {
			mark(false);
			end();
			await running;
			pictures.clear();
			await deps.remove(id, false);
		},
		/** Changes a part of it. */
		edit: (part: Partial<DraftWords>) => write({ ...words, ...part }),
		guestbook,
		id,
		kind,
		/** The page goes away: what is not saved yet goes out at once. */
		leave() {
			if (sending || !dirty()) {
				return;
			}
			// The next page may ask before this has arrived.
			keepHere();
			if (flying !== content()) {
				rest();
				// The page may stay after all: a failed one is tried again.
				track(send());
			}
		},
		/** Into another box, or into the list (null). */
		move(next: string | null) {
			box = next;
			later();
		},
		pictures,
		/** It is posted: the draft goes, its pictures are the post's. */
		async posted(): Promise<void> {
			mark(true);
			end();
			await running;
			if (kept === NOTHING) {
				deps.copies?.forget(id);
			} else {
				await deps.remove(id, true);
			}
		},
		/** Why the last save failed. */
		problem: () => problem,
		/** Its window shows another draft: gives the previews' memory back. */
		release() {
			if (dirty()) {
				keepHere();
			}
			end();
			// The account has the files: they are not deleted.
			pictures.send();
			pictures.clear();
		},
		/** Saves what is not saved yet. False: it could not be saved. */
		save,
		/** The post went out (true), or was refused (false). */
		sending(now: boolean) {
			sending = now;
			if (now) {
				rest();
			} else {
				later();
			}
		},
		/** For what the writer is told when the window closes. */
		state: () => ({
			/** Since it was opened. */
			changed: content() !== opened,
			empty: content() === NOTHING,
			/** A picture could not be sent, so the draft is without it. */
			failedPicture: pictures.get().some(({ state }) => state === "failed"),
			uploading: uploading(),
		}),
		/** Hears of every change of the words. */
		subscribe(listener: () => void) {
			listeners.add(listener);
			return () => {
				listeners.delete(listener);
			};
		},
		/** Not for the list: it is being posted, or is gone. */
		taken: () => sending || ended,
		/** Something in it is only here: this window must not lose it. */
		unsaved: () =>
			!(ended || sending) &&
			(running !== null ||
				dirty() ||
				pictures.get().some(({ state }) => state !== "done")),
		uploading: () => !ended && uploading(),
		words: () => words,
		write,
	};
}

export type DraftSession = ReturnType<typeof createDraftSession>;

const PICTURE_RE = /!\[[^\]]*\]\([^)]*\)/g;
const MARKS_RE = /[*_`~]+|\[([^\]]*)\]\([^)]*\)|^\s*(?:>|#{1,6}|[-+])\s+/gm;
const SPACES_RE = /\s+/g;

/** A draft's words on one line, without the marks of its formatting. */
export const draftLine = (text: string): string =>
	plainMentions(text)
		.replace(PICTURE_RE, " ")
		.replace(MARKS_RE, (_mark, label?: string) => label ?? "")
		.replace(SPACES_RE, " ")
		.trim();
