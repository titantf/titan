"use client";

import type { FlairLoadout } from "@hype/contracts/flair-catalog";
import { mentionSearchTerm } from "@hype/contracts/mentions";
import type { NameTags } from "@hype/contracts/name-tags";
import type { TitleRef } from "@hype/contracts/titles-catalog";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";

import { api } from "@/lib/api-client";

/** One player the picker offers (a hit of /api/core/search/users). */
export interface MentionCandidate {
	avatar: string | null;
	/** Online, and AFK in the game now (#200). */
	away?: boolean;
	flair?: FlairLoadout | null;
	/** Career level, shown as the level chip (#1224). */
	level?: number;
	name: string;
	/** Titan+ name colour ("RRGGBB" or ""). */
	nameColor?: string | null;
	/** On the site or in game now (signed in, #1056). */
	online?: boolean;
	/** Why they are suggested ("Commented on your post"), signed in (#1056). */
	reason?: string | null;
	rebirths?: number;
	steamId: string;
	tags?: NameTags | null;
	/** The title they wear now: who they are at a glance. */
	title?: TitleRef | null;
	username?: string | null;
}

/** Rows in the list: short enough to sit above a phone keyboard. */
const PICK_LIMIT = 6;
/** Waits this long after a key before it asks the server. */
const DEBOUNCE_MS = 150;

export type MentionSearchState =
	"error" | "found" | "hint" | "none" | "searching";

/**
 * The players for what is typed after `@`, from the first letter: by name
 * or username, case and accents ignored (the server's `searchUsers`). A bare
 * `@` asks for the viewer's recent contacts and online players (#1056; signed
 * out there are none and the hint shows). `query` null asks nothing.
 */
export function useMentionSearch(query: string | null): {
	/** Why the state is `error`. */
	error: Error | null;
	players: MentionCandidate[];
	/** Asks the same again. */
	retry: () => void;
	state: MentionSearchState;
} {
	// "" (a bare `@`): the suggestions, not a search.
	const term = query === null ? null : (mentionSearchTerm(query) ?? "");
	const [asked, setAsked] = useState(term);
	useEffect(() => {
		const id = setTimeout(() => setAsked(term), DEBOUNCE_MS);
		return () => clearTimeout(id);
	}, [term]);
	const result = useQuery({
		enabled: asked !== null,
		queryFn: ({ signal }) =>
			api.get<{ items: MentionCandidate[] }>(
				"/api/core/search/users",
				{ limit: PICK_LIMIT, q: asked ?? "" },
				{ signal }
			),
		// The last list stays up while the next one loads: no flicker.
		placeholderData: (previous) => previous,
		queryKey: ["mention-search", asked],
		staleTime: 60_000,
	});
	const { error } = result;
	const retry = () => {
		result.refetch();
	};
	if (term === null) {
		return { error, players: [], retry, state: "hint" };
	}
	const players = result.data?.items ?? [];
	if (players.length > 0) {
		return { error, players, retry, state: "found" };
	}
	if (asked === term && !result.isFetching) {
		if (term === "") {
			return { error, players, retry, state: "hint" };
		}
		return { error, players, retry, state: error ? "error" : "none" };
	}
	return { error, players, retry, state: "searching" };
}
