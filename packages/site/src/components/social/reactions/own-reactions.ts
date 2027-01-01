"use client";

/*
 * The viewer's own reactions on a post or a comment (#6345). They show on the
 * tap, and are kept beside the lists, so they are there on Back and after a
 * list was read again. The server's word comes with the live counts.
 */
import type { ReactionGroup } from "@hype/contracts/forum";
import {
	type Mark,
	type Marks,
	type OwnReaction,
	withMarks,
} from "@hype/contracts/reaction-state";
import type { SocialReactionResponse } from "@hype/contracts/reactions";
import {
	type QueryClient,
	useMutation,
	useQuery,
	useQueryClient,
} from "@tanstack/react-query";
import { api } from "@/lib/api-client";
import { errorToast } from "../feedback";
import { changeKnownCounts, type LiveCounts } from "../known-counts";
import { readCountsAgain } from "../use-live-counts";

const NONE: Marks = {};
/** As long as someone may take to go back to a page the router still has. */
const KEEP_MS = 30 * 60_000;

const marksKey = (id: string) => ["social", "own-reactions", id] as const;

/** Puts `next` in the place of `mark`, unless the viewer did more since. */
function settle(
	client: QueryClient,
	id: string,
	mark: Mark,
	next: Mark | null
) {
	const key = mark.emote.id;
	client.setQueryData<Marks>(marksKey(id), (marks = NONE) => {
		if (marks[key] !== mark) {
			return marks;
		}
		const { [key]: _done, ...others } = marks;
		return next ? { ...others, [key]: next } : others;
	});
}

export function useOwnReactions({
	address,
	counts,
	groups,
	id,
	saidAt,
}: {
	/** The post or comment; its reactions are saved under it. */
	address: string | undefined;
	counts: LiveCounts | null;
	/** As loaded. */
	groups: ReactionGroup[];
	id: string;
	/** When the server said `counts`. */
	saidAt: number;
}) {
	const client = useQueryClient();
	const { data: marks = NONE } = useQuery<Marks>({
		enabled: false,
		gcTime: KEEP_MS,
		queryFn: () => NONE,
		queryKey: marksKey(id),
		staleTime: Number.POSITIVE_INFINITY,
	});
	const save = useMutation({
		mutationFn: ({ emote, reacted }: Mark) =>
			api.put<SocialReactionResponse>(`${address}/reactions`, {
				emoteId: emote.id,
				reacted,
			}),
		onError: (error, mark) => {
			settle(client, id, mark, null);
			errorToast(error);
			readCountsAgain(client, [id]);
		},
		onSuccess: ({ reactions }, mark) => {
			settle(client, id, mark, { ...mark, at: Date.now() });
			changeKnownCounts(client, [id], (old) => ({ ...old, reactions }));
			readCountsAgain(client, [id]);
		},
		// One after the other: the last tap is the one that counts.
		scope: { id: `reactions-${id}` },
	});
	return {
		react: (reaction: OwnReaction) => {
			const mark: Mark = { ...reaction, at: null };
			client.setQueryData<Marks>(marksKey(id), (old = NONE) => ({
				...old,
				[reaction.emote.id]: mark,
			}));
			save.mutate(mark);
		},
		shown: counts?.reactions
			? withMarks(counts.reactions, marks, saidAt)
			: withMarks(groups, marks, 0),
	};
}
