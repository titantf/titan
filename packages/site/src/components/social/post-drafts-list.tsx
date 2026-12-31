"use client";

import type { PostDraft, PostDraftList } from "@hype/contracts/post-drafts";
import {
	type DraftKind,
	POST_DRAFTS_PATH,
} from "@hype/contracts/social-limits";
import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Trash2Icon } from "lucide-react";

import { ConfirmButton } from "@/components/core/confirm-button";
import {
	firstLoadError,
	QueryState,
	SkeletonList,
} from "@/components/site/query-state";
import { RelativeTime } from "@/components/site/relative-time";
import { errorToast } from "@/components/social/feedback";
import { api } from "@/lib/api-client";
import type { FoundDraft } from "@/lib/draft-copies";
import { draftLine } from "@/lib/post-draft-session";
import { liveDrafts } from "./live-drafts";

const pictureCount = (count: number) =>
	count === 1 ? "1 picture" : `${count} pictures`;

/** What it is known by: its title, else its words, pictures or poll. */
function lineOf({ pictures, text, thread }: PostDraft): string {
	const words = thread?.title.trim() || draftLine(text);
	if (words) {
		return words;
	}
	return pictures.length > 0 ? pictureCount(pictures.length) : "Poll";
}

/** Where the post will go, when it is not simply everyone's feed. */
function placeOf({ audience, guestbook }: PostDraft): string | null {
	if (guestbook) {
		return `${guestbook.name}'s guestbook`;
	}
	return audience === "public" ? null : "For your guild";
}

function DraftRow({
	draft,
	onDelete,
	onOpen,
}: {
	draft: FoundDraft;
	onDelete: () => void;
	onOpen: () => void;
}) {
	const [picture] = draft.pictures;
	const place = placeOf(draft);
	return (
		<li className="flex items-center gap-1 rounded-xl pr-2 transition-colors hover:bg-muted">
			<button
				className="flex min-w-0 flex-1 items-center gap-3 rounded-xl px-3 py-2.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
				onClick={onOpen}
				type="button"
			>
				<span className="min-w-0 flex-1">
					<span className="line-clamp-2 break-words text-[15px] leading-5">
						{lineOf(draft)}
					</span>
					<span className="mt-0.5 flex min-w-0 gap-1.5 text-muted-foreground text-xs">
						<RelativeTime className="shrink-0" date={draft.updatedAt} />
						{place ? <span className="truncate">{place}</span> : null}
					</span>
				</span>
				{picture ? (
					// biome-ignore lint/performance/noImgElement: the player's own upload, shown small
					<img
						alt=""
						className="size-11 shrink-0 rounded-lg bg-muted object-cover"
						decoding="async"
						height={44}
						src={picture}
						width={44}
					/>
				) : null}
			</button>
			<ConfirmButton
				className="text-muted-foreground"
				confirmLabel="Delete"
				description="It is gone on all your devices."
				destructive
				label="Delete draft"
				onConfirm={onDelete}
				size="icon-sm"
				title="Delete this draft?"
				variant="ghost"
			>
				<Trash2Icon />
			</ConfirmButton>
		</li>
	);
}

const EMPTY_TEXT = {
	comment: "What you write is kept here. Only you can see it.",
	post: "Close the window while you write and your post is kept here. Only you can see it.",
	thread:
		"Press Save draft while you write a thread and it is kept here. Only you can see it.",
} satisfies Record<DraftKind, string>;

/**
 * The writer's drafts of posts or of forum threads (#240), last saved first.
 * What is being written is saved before the list loads, so it is in it.
 */
export function PostDraftsList({
	kind,
	onDeleted,
	onOpen,
	userId,
}: {
	kind: DraftKind;
	onDeleted?: (id: string) => void;
	onOpen: (draft: FoundDraft) => void;
	userId: string;
}) {
	const queryClient = useQueryClient();
	const queryKey = ["social", "drafts", kind, userId];
	const drafts = useQuery({
		// Never an old copy: a draft goes on from what the account has now.
		gcTime: 0,
		queryFn: async () => {
			await liveDrafts.saveAll();
			try {
				const { items } = await api.get<PostDraftList>(POST_DRAFTS_PATH, {
					kind,
				});
				return liveDrafts.listed(userId, kind, items);
			} catch (error) {
				// Offline: what this browser has is better than nothing.
				const here = liveDrafts.listed(userId, kind, null);
				if (here.length > 0) {
					return here;
				}
				throw error;
			}
		},
		queryKey,
	});
	const remove = useMutation({
		mutationFn: (id: string) => liveDrafts.deleteDraft(userId, id),
		onError: (error) => {
			errorToast(error, "Couldn't delete the draft.");
			drafts.refetch();
		},
		onMutate: (id) => {
			queryClient.setQueryData<FoundDraft[]>(queryKey, (list) =>
				list?.filter((draft) => draft.id !== id)
			);
		},
		onSettled: (_done, _error, id) => onDeleted?.(id),
	});
	const items = drafts.data?.filter(({ id }) => !liveDrafts.isTaken(id)) ?? [];
	return (
		<div className="px-2 pt-1 pb-3 max-md:shrink-0 md:min-h-64 md:overflow-y-auto">
			<QueryState
				empty={
					<Empty>
						<EmptyHeader>
							<EmptyTitle>No drafts yet</EmptyTitle>
							<EmptyDescription>{EMPTY_TEXT[kind]}</EmptyDescription>
						</EmptyHeader>
					</Empty>
				}
				error={firstLoadError(drafts)}
				errorTitle="Couldn't load your drafts"
				isEmpty={items.length === 0}
				loading={drafts.isPending}
				onRetry={drafts.refetch}
				skeleton={
					<div className="flex flex-col gap-1.5 px-1">
						<SkeletonList className="h-15 rounded-xl" count={3} />
					</div>
				}
			>
				<ul className="flex flex-col gap-0.5">
					{items.map((draft) => (
						<DraftRow
							draft={draft}
							key={draft.id}
							onDelete={() => remove.mutate(draft.id)}
							onOpen={() => onOpen(draft)}
						/>
					))}
				</ul>
			</QueryState>
		</div>
	);
}
