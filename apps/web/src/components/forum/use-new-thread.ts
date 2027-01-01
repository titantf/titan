"use client";

import type { ThreadDraftPart } from "@hype/contracts/social-limits";

import { EMPTY_THREAD } from "@/components/social/poll-draft";
import { useBoxDraft, useDraftWords } from "@/components/social/use-box-draft";
import type { Category } from "./types";

/** The box a new thread is written in (#240): New Thread and Home share it. */
export const NEW_THREAD_BOX = "forum:new";

/**
 * A new thread keeps itself while it is written (#240): text, title, tags,
 * poll and its switch for reactions (#6345) are back after a reload, on the New Thread page and on Home.
 * `categories` are the forum's tags (undefined: not known yet).
 */
export function useNewThread(categories: Category[] | undefined) {
	const { key, session } = useBoxDraft(NEW_THREAD_BOX, "thread");
	const { allowReactions, text, thread } = useDraftWords(session);
	const now = thread ?? EMPTY_THREAD;
	return {
		// On until its draft is there and says otherwise.
		allowReactions: allowReactions || session === null,
		key,
		message: text,
		onAllowReactions: (next: boolean) =>
			session?.edit({ allowReactions: next }),
		onMessage: (next: string) => session?.edit({ text: next }),
		onThread: (part: Partial<ThreadDraftPart>) =>
			session?.edit({
				thread: { ...(session.words().thread ?? EMPTY_THREAD), ...part },
			}),
		session,
		thread: {
			...now,
			// A tag may be gone since.
			tagIds: categories
				? now.tagIds.filter((id) => categories.some((c) => c.id === id))
				: now.tagIds,
		},
	};
}
