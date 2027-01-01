import type { PostDraft, PostDraftInput } from "@hype/contracts/post-drafts";
import {
	type DraftKind,
	POST_DRAFTS_PATH,
} from "@hype/contracts/social-limits";

import { createPictureStore } from "@/hooks/use-picture-attachments";
import { ApiError, api, newIdempotencyKey } from "@/lib/api-client";
import {
	draftCopies,
	type FoundDraft,
	type KeptHere,
	mergeDrafts,
} from "@/lib/draft-copies";
import type { Attachments } from "@/lib/picture-attachments";
import {
	createDraftSession,
	type DraftCopies,
	type DraftSession,
	type DraftSessionStart,
	NO_WORDS,
} from "@/lib/post-draft-session";
import type { GuestbookTarget } from "./composer";

/*
 * The drafts this page writes in (#240). They outlive their box or window:
 * one whose pictures are still uploading, or that could not be saved, goes on
 * saving itself. A box of a page (Home, a guestbook, a thread) always has a
 * draft, an empty one at first, and gets back what was written in it.
 */

/** Where a box stands, and what is written there. */
export interface BoxPlace {
	/** Its name on the account, such as "home" or "comments:<postId>". */
	box: string;
	guestbook: GuestbookTarget | null;
	kind: DraftKind;
}

/** What a box shows. The same object until another draft is in the box. */
export interface BoxDraft {
	session: DraftSession;
	/** Goes up with every other draft, so the editor starts anew. */
	turn: number;
}

export interface LiveDraftDeps {
	/** What this browser remembers for player `userId`. */
	copiesOf: (userId: string) => DraftCopies & { read: () => KeptHere };
	/** The first draft of the page: from now on leaving it matters. */
	listen: () => void;
	newId: () => string;
	pictures: (posted: readonly string[]) => Attachments;
	remove: (id: string, posted: boolean) => Promise<unknown>;
	save: (id: string, body: PostDraftInput) => Promise<{ updatedAt: string }>;
	saveAfterMs?: number;
}

export function createLiveDrafts(deps: LiveDraftDeps) {
	const live = new Map<string, DraftSession>();
	const boxes = new Map<string, BoxDraft>();
	/** Sent, moved to the list or deleted here: no box shows them again. */
	const left = new Set<string>();
	const listeners = new Set<() => void>();
	let writer: string | null = null;
	let copies = deps.copiesOf("");
	let retried = false;

	/** Another player signed in on this page: the drafts are not theirs. */
	const writtenBy = (userId: string) => {
		if (writer === userId) {
			return;
		}
		for (const session of live.values()) {
			session.release();
		}
		live.clear();
		boxes.clear();
		left.clear();
		retried = false;
		writer = userId;
		copies = deps.copiesOf(userId);
	};

	const remove = async (id: string, posted: boolean) => {
		const { forget } = copies;
		await deps.remove(id, posted);
		forget(id);
	};

	const create = (start: DraftSessionStart): DraftSession => {
		const session = createDraftSession(
			{ copies, remove, save: deps.save, saveAfterMs: deps.saveAfterMs },
			start
		);
		deps.listen();
		live.set(session.id, session);
		return session;
	};
	const empty = (place: Omit<BoxPlace, "box"> & { box: string | null }) =>
		create({
			...place,
			base: "",
			id: deps.newId(),
			pictures: deps.pictures([]),
			saved: false,
			// Players react to a thread unless its writer turns that off (#6345).
			words: { ...NO_WORDS, allowReactions: place.kind === "thread" },
		});
	/** `box`: where it is shown from now on (null: in the window). */
	const reopen = (draft: FoundDraft, box: string | null) =>
		create({
			base: draft.base,
			box,
			// That player is gone: it is an ordinary post now.
			guestbook: draft.guestbook?.steamId ? draft.guestbook : null,
			id: draft.id,
			kind: draft.kind,
			pictures: deps.pictures(draft.pictures),
			saved: draft.local || draft.box !== box ? null : true,
			words: {
				// What this browser kept from before #6345 does not say it.
				allowReactions: draft.allowReactions ?? draft.kind === "thread",
				approveReplies: draft.approveReplies,
				audience: draft.audience,
				cardOff: draft.cardOff,
				replyAudience: draft.replyAudience,
				replyTo: draft.replyTo,
				text: draft.text,
				thread: draft.thread,
			},
		});

	const show = (box: string, session: DraftSession) => {
		boxes.set(box, { session, turn: (boxes.get(box)?.turn ?? -1) + 1 });
		for (const listener of [...listeners]) {
			listener();
		}
	};
	const boxOf = (session: DraftSession): string | null => {
		for (const [box, shown] of boxes) {
			if (shown.session === session) {
				return box;
			}
		}
		return null;
	};
	const untouched = (session: DraftSession) =>
		session.state().empty && !session.unsaved() && !session.taken();

	/** The box is done with `session` and shows an empty one, or one that waited. */
	const fresh = (session: DraftSession) => {
		left.add(session.id);
		const box = boxOf(session);
		if (box === null) {
			return;
		}
		const waiting = [...live.values()].findLast(
			(other) =>
				other !== session &&
				other.box() === box &&
				!(other.taken() || other.state().empty)
		);
		show(
			box,
			waiting ??
				empty({ box, guestbook: session.guestbook, kind: session.kind })
		);
	};

	/** The merged drafts; tells the account again what is gone. */
	const merged = (
		items: readonly PostDraft[] | null,
		belongs: (draft: PostDraft) => boolean
	): FoundDraft[] => {
		const here = copies.read();
		const { drafts, stale } = mergeDrafts(items, here, belongs);
		for (const id of stale) {
			if (!live.has(id)) {
				copies.forget(id);
			}
		}
		if (!retried && items) {
			retried = true;
			for (const [id, how] of here.gone) {
				if (!live.has(id)) {
					remove(id, how === "posted").catch(() => undefined);
				}
			}
		}
		return drafts;
	};

	return {
		/** Deletes a draft for good, with its pictures. */
		async deleteDraft(userId: string, id: string): Promise<void> {
			writtenBy(userId);
			const session = live.get(id);
			left.add(id);
			if (session) {
				fresh(session);
			}
			try {
				await (session?.drop() ?? remove(id, false));
			} catch (error) {
				// The account still has it, so the list shows it again.
				if (session) {
					copies.forget(id);
				}
				live.delete(id);
				throw error;
			}
		},
		fresh,
		/** What the box of this place shows. */
		inBox(userId: string, place: BoxPlace): BoxDraft {
			writtenBy(userId);
			const shown = boxes.get(place.box) ?? { session: empty(place), turn: 0 };
			boxes.set(place.box, shown);
			return shown;
		},
		/** It is on its way out, or gone: the list leaves it out. */
		isTaken: (id: string) => live.get(id)?.taken() ?? false,
		/** Puts the drafts away that are saved and no longer shown. */
		keepOnly(shown: DraftSession) {
			for (const session of [...live.values()]) {
				if (
					session !== shown &&
					boxOf(session) === null &&
					!(session.unsaved() || session.taken())
				) {
					session.release();
					live.delete(session.id);
				}
			}
		},
		/** The page goes away. */
		leave() {
			for (const session of live.values()) {
				session.leave();
			}
		},
		/** The drafts of one list, with what only this browser has. */
		listed(
			userId: string,
			kind: DraftKind,
			items: readonly PostDraft[] | null
		): FoundDraft[] {
			writtenBy(userId);
			return merged(items, (draft) => draft.kind === kind);
		},
		/**
		 * What the account has in the boxes (null: it did not answer). The box
		 * takes its draft when nothing is written in it yet, or a newer state of
		 * the draft it shows, from another device.
		 */
		offer(userId: string, box: string, items: readonly PostDraft[] | null) {
			writtenBy(userId);
			const session = boxes.get(box)?.session;
			const drafts = merged(items, (draft) => draft.box === box).filter(
				(draft) => draft.box === box
			);
			if (!session || session.taken() || session.unsaved()) {
				return;
			}
			const same = drafts.find(({ id }) => id === session.id);
			if (same) {
				if (session.base() !== "" && same.base > session.base()) {
					session.release();
					show(box, reopen(same, box));
				}
				return;
			}
			const found = drafts.find(({ id }) => !(live.has(id) || left.has(id)));
			if (found && untouched(session)) {
				live.delete(session.id);
				show(box, reopen(found, box));
			}
		},
		/** Goes on with a draft of the list in the window. */
		openDraft(userId: string, draft: FoundDraft): DraftSession {
			writtenBy(userId);
			const here = live.get(draft.id);
			left.add(draft.id);
			if (here && !here.taken() && (boxOf(here) !== null || here.unsaved())) {
				here.move(null);
				fresh(here);
				return here;
			}
			here?.release();
			return reopen(draft, null);
		},
		/** Goes on with a draft of the list in a box; what was there is kept. */
		openInBox(userId: string, box: string, draft: FoundDraft) {
			writtenBy(userId);
			const shown = boxes.get(box)?.session;
			if (shown?.id === draft.id) {
				return;
			}
			if (shown && !shown.state().empty) {
				shown.move(null);
				left.add(shown.id);
			}
			left.delete(draft.id);
			const here = live.get(draft.id);
			if (here?.unsaved()) {
				here.move(box);
				show(box, here);
			} else {
				here?.release();
				show(box, reopen(draft, box));
			}
		},
		/** It was refused: back into its box, unless that has other words by now. */
		putBack(session: DraftSession) {
			const box = session.box();
			const shown = box === null ? undefined : boxes.get(box)?.session;
			left.delete(session.id);
			if (box && shown && shown !== session && untouched(shown)) {
				live.delete(shown.id);
				show(box, session);
			}
		},
		/** Saves all that is not saved yet, before a list loads. */
		async saveAll(): Promise<void> {
			await Promise.all([...live.values()].map((session) => session.save()));
		},
		/** "Save draft": from its box into the list. False: it stays there. */
		async shelve(session: DraftSession): Promise<boolean> {
			const box = session.box();
			session.move(null);
			if (await session.save()) {
				fresh(session);
				return true;
			}
			session.move(box);
			return false;
		},
		/**
		 * What the window opens with: the draft for this place that is not saved
		 * yet, else an empty one.
		 */
		startDraft(
			userId: string,
			guestbook: GuestbookTarget | null
		): DraftSession {
			writtenBy(userId);
			const unsaved = [...live.values()].findLast(
				(session) =>
					session.kind === "post" &&
					session.box() === null &&
					boxOf(session) === null &&
					session.unsaved() &&
					session.guestbook?.steamId === guestbook?.steamId
			);
			return unsaved ?? empty({ box: null, guestbook, kind: "post" });
		},
		subscribe(listener: () => void) {
			listeners.add(listener);
			return () => {
				listeners.delete(listener);
			};
		},
		/** A picture that is not up yet is only in this page. */
		uploading: () => [...live.values()].some((session) => session.uploading()),
	};
}

export type LiveDrafts = ReturnType<typeof createLiveDrafts>;

/** Browsers refuse more than 64 kB in requests that outlive the page. */
const KEEPALIVE_MAX_BYTES = 60_000;
const outlives = (body: PostDraftInput) =>
	new TextEncoder().encode(JSON.stringify(body)).length < KEEPALIVE_MAX_BYTES;

let listening = false;

/** The drafts of this page. */
export const liveDrafts: LiveDrafts = createLiveDrafts({
	copiesOf: (userId) => draftCopies(userId),
	/** Nothing is lost by a reload or a closed tab. */
	listen() {
		if (listening) {
			return;
		}
		listening = true;
		window.addEventListener("pagehide", liveDrafts.leave);
		document.addEventListener("visibilitychange", () => {
			if (document.visibilityState === "hidden") {
				liveDrafts.leave();
			}
		});
		window.addEventListener("beforeunload", (event) => {
			// A picture that is not up yet is only in this page: the browser asks.
			if (liveDrafts.uploading()) {
				event.preventDefault();
			}
		});
	},
	newId: newIdempotencyKey,
	pictures: createPictureStore,
	// `keepalive`: the request goes on after the page is left.
	async remove(id, posted) {
		const remove = () =>
			api.delete(
				`${POST_DRAFTS_PATH}/${id}${posted ? "?posted=1" : ""}`,
				undefined,
				{ keepalive: true }
			);
		try {
			await remove();
		} catch (error) {
			if (error instanceof ApiError && error.status < 500) {
				throw error;
			}
			await remove();
		}
	},
	save: (id, body) =>
		api.put<PostDraft>(`${POST_DRAFTS_PATH}/${id}`, body, {
			keepalive: outlives(body),
		}),
});
