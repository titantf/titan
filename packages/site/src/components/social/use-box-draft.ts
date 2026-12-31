"use client";

import type { PostDraftList } from "@hype/contracts/post-drafts";
import {
	type DraftKind,
	POST_DRAFTS_PATH,
} from "@hype/contracts/social-limits";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useSyncExternalStore } from "react";

import type { ComposerContextValue } from "@/components/composer/composer-context";
import { useMe } from "@/hooks/use-me";
import { api } from "@/lib/api-client";
import {
	type DraftSession,
	type DraftWords,
	NO_WORDS,
} from "@/lib/post-draft-session";
import type { GuestbookTarget } from "./composer";
import { liveDrafts } from "./live-drafts";

const NOTHING = () => () => undefined;
const noWords = () => NO_WORDS;

/** The words of a draft as they are now (without one: no words). */
export const useDraftWords = (
	session: DraftSession | null | undefined
): DraftWords =>
	useSyncExternalStore(
		session?.subscribe ?? NOTHING,
		session?.words ?? noWords,
		session?.words ?? noWords
	);

/**
 * The draft a box of a page writes in (#240): it saves itself to the
 * account, and what was written there before is back in it, also after a
 * reload or on another device. `session` is null for a signed-out visitor and
 * while the page comes from the server. `key` is for the editor: it changes
 * with every other draft, but not when the first one, still empty, takes over
 * the box that came with the page. A quick player is writing in that (#5263).
 */
export function useBoxDraft(
	box: string,
	kind: DraftKind,
	guestbook: GuestbookTarget | null = null
): { key: string; session: DraftSession | null } {
	const userId = useMe().data?.user.id ?? null;
	const shown = useSyncExternalStore(
		liveDrafts.subscribe,
		() =>
			userId === null
				? null
				: liveDrafts.inBox(userId, { box, guestbook, kind }),
		() => null
	);
	const session = shown?.session ?? null;
	const { data, isError } = useQuery({
		enabled: userId !== null,
		queryFn: () => api.get<PostDraftList>(`${POST_DRAFTS_PATH}/boxes`),
		queryKey: ["social", "drafts", "boxes", userId],
		retry: 1,
		staleTime: 60_000,
	});
	useEffect(() => {
		if (userId !== null && (data || isError)) {
			liveDrafts.offer(userId, box, data?.items ?? null);
		}
	}, [userId, box, data, isError]);
	// Sent the last time this page was open: the box starts empty again.
	useEffect(() => {
		if (session?.taken()) {
			liveDrafts.fresh(session);
		}
	}, [session]);
	return { key: String(shown?.turn ?? 0), session };
}

/** The page's reply bar opens by itself when its box got text back (#240). */
export function useOpenBar(
	bar: ComposerContextValue | null,
	session: DraftSession | null
) {
	const dispatch = bar?.dispatch;
	useEffect(() => {
		if (session && !session.state().empty) {
			dispatch?.({ type: "open" });
		}
	}, [dispatch, session]);
}
