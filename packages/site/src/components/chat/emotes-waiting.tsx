"use client";

import { hasRole } from "@hype/auth/role-rank";
import type { EmoteItem, EmotesResponse } from "@hype/contracts/chat";
import { Button } from "@hype/ui/components/button";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@hype/ui/components/table";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { XIcon } from "lucide-react";
import { ReasonDialog } from "@/components/core/reason-dialog";
import { Highlight } from "@/components/site/highlight";
import { useMe } from "@/hooks/use-me";
import { api } from "@/lib/api-client";
import { roleOf } from "@/lib/staff-role";
import { toast } from "@/lib/toast";

import { EmoteCell, Section, Submitter, When } from "./emote-cells";
import { EMOTES_QUERY_KEY } from "./emote-picker";
import { EmoteImage } from "./emote-text";

interface ListProps {
	items: EmoteItem[];
	/** Searched words, marked in the names and descriptions. */
	words: readonly string[];
}

/**
 * Emotes that wait for approval (#529): the viewer's own, which they can take
 * back, or for staff all of them, to approve or to reject with a reason.
 */
export function WaitingEmotes({
	deleting,
	items,
	onDecided,
	onDelete,
	words,
}: ListProps & {
	deleting: boolean;
	onDecided: () => void;
	onDelete: (id: string) => void;
}) {
	const { data: me } = useMe();
	return (
		<Section title={`Waiting for approval (${items.length})`}>
			{hasRole(roleOf(me), "mod") ? (
				<StaffList items={items} onDecided={onDecided} words={words} />
			) : (
				<OwnTable
					deleting={deleting}
					items={items}
					onDelete={onDelete}
					words={words}
				/>
			)}
		</Section>
	);
}

/**
 * All that staff decide on, with the buttons beside it (#2002): the picture
 * large and as it is in chat, and every word. On a phone the buttons go below.
 */
function StaffList({
	items,
	onDecided,
	words,
}: ListProps & { onDecided: () => void }) {
	const queryClient = useQueryClient();
	// No reason: approved.
	const decide = useMutation({
		mutationFn: ({ id, reason }: { id: string; reason?: string }) =>
			reason === undefined
				? api.post(`/api/chat/emotes/${id}/approve`)
				: api.post(`/api/chat/emotes/${id}/reject`, { reason }),
		onError: (error) => toast.error(error.message),
		// Also after an error: other staff may have decided on it.
		onSettled: () => {
			onDecided();
		},
		onSuccess: (_data, { id, reason }) => {
			// It leaves the list with the answer, not with the reload.
			queryClient.setQueryData<EmotesResponse>(
				EMOTES_QUERY_KEY,
				(emotes) =>
					emotes && {
						...emotes,
						waiting: emotes.waiting.filter((emote) => emote.id !== id),
					}
			);
			toast.success(
				reason === undefined ? "Emote approved." : "Emote rejected."
			);
		},
	});
	return (
		<ul className="divide-y">
			{items.map((emote) => (
				<li
					className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-3 p-3 sm:grid-cols-[auto_minmax(0,1fr)_auto]"
					key={emote.id}
				>
					<EmoteImage
						className="size-24 rounded-lg bg-card p-2"
						name={emote.name}
						src={emote.image}
						width={192}
					/>
					<div className="grid min-w-0 content-start gap-1.5 text-sm">
						<p className="wrap-anywhere font-medium">
							:<Highlight text={emote.name} words={words} />:
						</p>
						<p className="wrap-anywhere whitespace-pre-wrap">
							{emote.description ? (
								<Highlight text={emote.description} words={words} />
							) : (
								<span className="text-muted-foreground">No description.</span>
							)}
						</p>
						<p className="text-muted-foreground text-xs">
							In chat: <EmoteImage name={emote.name} src={emote.image} />
						</p>
						<div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
							<Submitter emote={emote} />
							<When iso={emote.createdAt} />
						</div>
					</div>
					<div className="col-span-2 grid grid-cols-2 gap-2 sm:col-span-1 sm:flex sm:items-start">
						<Button
							aria-label={`Approve ${emote.name}`}
							busy={decide.isPending}
							className="max-sm:h-11"
							onClick={() => decide.mutate({ id: emote.id })}
						>
							Approve
						</Button>
						<ReasonDialog
							confirmLabel="Reject"
							description="The player reads this reason, and the emote is deleted."
							destructive
							onConfirm={(reason) =>
								decide.mutateAsync({ id: emote.id, reason })
							}
							title={`Reject :${emote.name}:?`}
							trigger={
								<Button
									aria-label={`Reject ${emote.name}`}
									busy={decide.isPending}
									className="max-sm:h-11"
									variant="secondary"
								/>
							}
						>
							Reject
						</ReasonDialog>
					</div>
				</li>
			))}
		</ul>
	);
}

/** The viewer's own, each with a button to take it back. */
function OwnTable({
	deleting,
	items,
	onDelete,
	words,
}: ListProps & { deleting: boolean; onDelete: (id: string) => void }) {
	return (
		<>
			<p className="px-3 pt-3 text-muted-foreground text-sm">
				Only you and staff see these. They work once staff approve them.
			</p>
			<Table>
				<TableHeader>
					<TableRow>
						<TableHead>Emote</TableHead>
						<TableHead>Created</TableHead>
						<TableHead>
							<span className="sr-only">Actions</span>
						</TableHead>
					</TableRow>
				</TableHeader>
				<TableBody>
					{items.map((emote) => (
						<TableRow key={emote.id}>
							<TableCell>
								<EmoteCell emote={emote} words={words} />
							</TableCell>
							<TableCell>
								<When iso={emote.createdAt} />
							</TableCell>
							<TableCell className="text-right">
								<Button
									aria-label={`Delete ${emote.name}`}
									disabled={deleting}
									onClick={() => onDelete(emote.id)}
									size="icon-xs"
									title="Delete"
									variant="ghost"
								>
									<XIcon />
								</Button>
							</TableCell>
						</TableRow>
					))}
				</TableBody>
			</Table>
		</>
	);
}
