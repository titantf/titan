"use client";

import type { PostGuild } from "@hype/contracts/guild-social";
import { Button } from "@hype/ui/components/button";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { LockIcon, PinIcon, PinOffIcon, ShieldMinusIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { useState } from "react";
import { ConfirmDialog } from "@/components/core/confirm-button";
import { api } from "@/lib/api-client";
import { toast } from "@/lib/toast";
import { errorToast } from "./feedback";
import type { GuildFeedPost } from "./guild-feed";

/** The guild's tag in its colour and its name: opens the guild page. */
function GuildBadge({ guild }: { guild: PostGuild }) {
	return (
		<Link
			className="flex min-w-0 items-center gap-1.5 rounded-full bg-muted px-2 py-0.5 font-semibold text-foreground hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring"
			href={`/guilds/${encodeURIComponent(guild.tag)}` as Route}
			title={guild.name}
		>
			<span className="sr-only">Guild </span>
			<span
				aria-hidden="true"
				className="size-2.5 shrink-0 rounded-full ring-1 ring-foreground/20"
				style={{ backgroundColor: guild.color }}
			/>
			<span className="shrink-0">{guild.tag}</span>
			<span className="truncate font-normal text-muted-foreground max-sm:hidden">
				{guild.name}
			</span>
		</Link>
	);
}

/** Pin and remove, as on the guild page; the feed hears about the result. */
function useGuildPostTools(tag: string, onRemoved?: (id: string) => void) {
	const queryClient = useQueryClient();
	const path = `/api/guilds/${encodeURIComponent(tag)}/posts`;
	const refresh = () =>
		Promise.all([
			queryClient.invalidateQueries({ queryKey: ["guilds", tag, "posts"] }),
			queryClient.invalidateQueries({ queryKey: ["social", "feed"] }),
		]);
	const pin = useMutation({
		mutationFn: ({ id, pinned }: { id: string; pinned: boolean }) =>
			api.put(`${path}/${id}/pin`, { pinned }),
		onError: (error) => errorToast(error),
		onSuccess: async (_data, { pinned }) => {
			toast.success(pinned ? "Post pinned" : "Post unpinned");
			await refresh();
		},
	});
	const remove = useMutation({
		mutationFn: (id: string) => api.delete(`${path}/${id}`),
		onError: (error) => errorToast(error),
		onSuccess: async (_data, id) => {
			toast.success("Post removed");
			onRemoved?.(id);
			await queryClient.invalidateQueries({
				queryKey: ["guilds", tag, "posts"],
			});
		},
	});
	return { pin, remove };
}

/**
 * The line over a guild post in the home feed (#741): the guild's badge,
 * "Guild only" (only members ever get those), "Pinned", and pin and remove
 * for the guild's officers and owner. A post pinned in its guild has it on
 * its own page and in its dialog too (#1575), without the tools.
 */
export function GuildPostStrip({
	onRemoved,
	post,
}: {
	onRemoved?: (id: string) => void;
	post: GuildFeedPost;
}) {
	const { guild } = post;
	const { pin, remove } = useGuildPostTools(guild?.tag ?? "", onRemoved);
	const [asking, setAsking] = useState(false);
	if (!guild) {
		return null;
	}
	const pending = pin.isPending || remove.isPending;
	const pinWord = guild.pinned ? "Unpin" : "Pin";
	const togglePin = () => pin.mutate({ id: post.id, pinned: !guild.pinned });
	return (
		<div
			className="-mb-2 flex min-h-6 items-center gap-2 px-4 pt-3 text-muted-foreground text-xs sm:gap-3"
			data-guild-strip=""
		>
			<GuildBadge guild={guild} />
			{guild.only ? (
				<span className="flex shrink-0 items-center gap-1 font-semibold">
					<LockIcon aria-hidden="true" className="size-3.5" /> Guild only
				</span>
			) : null}
			{guild.pinned ? (
				<span className="flex shrink-0 items-center gap-1 font-semibold">
					<PinIcon aria-hidden="true" className="size-3.5" />
					<span className="max-sm:sr-only">Pinned</span>
				</span>
			) : null}
			<span className="ml-auto flex shrink-0 items-center gap-1">
				{post.canPin ? (
					<Button
						aria-label={`${pinWord} in the guild`}
						disabled={pending}
						onClick={togglePin}
						size="xs"
						variant="ghost"
					>
						{guild.pinned ? <PinOffIcon /> : <PinIcon />}
						<span className="max-sm:hidden">{pinWord}</span>
					</Button>
				) : null}
				{post.canRemove ? (
					<Button
						aria-label="Remove from the guild"
						disabled={pending}
						onClick={() => setAsking(true)}
						size="xs"
						variant="ghost"
					>
						<ShieldMinusIcon />
						<span className="max-sm:hidden">Remove</span>
					</Button>
				) : null}
			</span>
			{post.canRemove ? (
				<ConfirmDialog
					confirmLabel="Remove"
					description={`Hides ${post.author?.name ?? "this player"}'s post for everyone. The guild log shows members that you removed it.`}
					destructive
					onConfirm={() => remove.mutate(post.id)}
					onOpenChange={setAsking}
					open={asking}
					title="Remove this post?"
				/>
			) : null}
		</div>
	);
}
