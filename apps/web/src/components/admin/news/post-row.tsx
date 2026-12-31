"use client";

import type {
	StaffPostRow,
	StaffPostStateInput,
	StaffPostStateResult,
} from "@hype/contracts/staff-events-news";
import { Button } from "@hype/ui/components/button";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuTrigger,
} from "@hype/ui/components/dropdown-menu";
import { TableCell, TableRow } from "@hype/ui/components/table";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
	ArrowRightIcon,
	EllipsisIcon,
	EyeOffIcon,
	PencilIcon,
	PinIcon,
	PinOffIcon,
	SendIcon,
} from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { useState } from "react";
import { ConfirmDialog } from "@/components/core/confirm-button";
import { Num } from "@/components/core/num";
import { ApiError, api } from "@/lib/api-client";
import { countLabel } from "@/lib/format";
import {
	changeLists,
	changeRows,
	instantViews,
	useInstantSave,
} from "@/lib/instant-save";
import { toast } from "@/lib/toast";
import { formatViewerDate } from "@/lib/utc";

import { Person } from "../kit/person";
import { StaffTime } from "../kit/staff-time";
import { StatusPill } from "../kit/status-pill";
import {
	POSTS_KEY,
	postEditHref,
	postName,
	postStatePath,
	publishEffect,
	UNPUBLISH_EFFECT,
} from "./post-words";

interface Pin {
	pinned: boolean;
	row: StaffPostRow;
}

const changePost = (
	list: unknown,
	id: string,
	change: (post: StaffPostRow) => StaffPostRow
) => changeRows<StaffPostRow, unknown>(list, (post) => post.id === id, change);

/** What an admin does with a blog post. */
function PostActions({ row }: { row: StaffPostRow }) {
	const queryClient = useQueryClient();
	const [confirm, setConfirm] = useState<"publish" | "unpublish" | null>(null);
	const name = postName(row);
	const published = row.state === "published";

	const refresh = () => queryClient.invalidateQueries({ queryKey: POSTS_KEY });
	const pin = useInstantSave<Pin, StaffPostStateResult>({
		failed: (tap) => `Could not change ${postName(tap.row)}`,
		onSaved: (_result, tap) =>
			toast.success(
				tap.pinned
					? `${postName(tap.row)} is pinned to the home page`
					: `${postName(tap.row)} is no longer pinned`
			),
		refresh,
		save: (tap) =>
			api.patch<StaffPostStateResult>(postStatePath(tap.row), {
				pinned: tap.pinned,
			} satisfies StaffPostStateInput),
		scope: POSTS_KEY,
		views: (client) =>
			instantViews<unknown, Pin, StaffPostStateResult>(client, POSTS_KEY, {
				saved: (list, tap, { item }) =>
					changePost(list, tap.row.id, () => item),
				show: (list, tap) =>
					changePost(list, tap.row.id, (post) => ({
						...post,
						pinned: tap.pinned,
					})),
			}),
	});
	const change = useMutation({
		mutationFn: (visible: boolean) =>
			api.patch<StaffPostStateResult>(postStatePath(row), {
				visible,
			} satisfies StaffPostStateInput),
		onError: (error) =>
			toast.error(
				error instanceof ApiError ? error.message : `Could not change ${name}`
			),
		onSuccess: (result, visible) => {
			if (visible) {
				toast.success(
					result.firstPublish
						? `${name} is published and in the feed`
						: `${name} is published again`
				);
			} else {
				toast.success(`${name} is unpublished. Players can no longer open it.`);
			}
			changeLists<StaffPostRow>(
				queryClient,
				POSTS_KEY,
				(post) => post.id === result.item.id,
				() => result.item
			);
			refresh();
		},
	});

	return (
		<div className="flex items-center justify-end gap-1">
			{published ? null : (
				<Button
					busy={change.isPending}
					className="hidden md:inline-flex"
					onClick={() => setConfirm("publish")}
					size="sm"
				>
					<SendIcon aria-hidden /> Publish
				</Button>
			)}
			<DropdownMenu>
				<DropdownMenuTrigger
					render={
						<Button
							aria-label={`Actions for ${name}`}
							busy={change.isPending}
							size="icon-sm"
							variant="ghost"
						/>
					}
				>
					<EllipsisIcon aria-hidden />
				</DropdownMenuTrigger>
				<DropdownMenuContent align="end" className="w-48" phoneTitle="Actions">
					<DropdownMenuItem render={<Link href={postEditHref(row) as Route} />}>
						<PencilIcon aria-hidden /> Edit
					</DropdownMenuItem>
					{published ? (
						<DropdownMenuItem onClick={() => setConfirm("unpublish")}>
							<EyeOffIcon aria-hidden /> Unpublish
						</DropdownMenuItem>
					) : (
						<DropdownMenuItem onClick={() => setConfirm("publish")}>
							<SendIcon aria-hidden /> Publish
						</DropdownMenuItem>
					)}
					<DropdownMenuItem
						onClick={() => pin.mutate({ pinned: !row.pinned, row })}
					>
						{row.pinned ? <PinOffIcon aria-hidden /> : <PinIcon aria-hidden />}
						{row.pinned ? "Unpin" : "Pin"}
					</DropdownMenuItem>
					<DropdownMenuItem render={<Link href={row.href as Route} />}>
						<ArrowRightIcon aria-hidden />
						{published ? "Open on the site" : "Preview on the site"}
					</DropdownMenuItem>
				</DropdownMenuContent>
			</DropdownMenu>
			<ConfirmDialog
				confirmLabel="Publish blog post"
				description={publishEffect(row)}
				onConfirm={() => change.mutate(true)}
				onOpenChange={(open) => setConfirm(open ? "publish" : null)}
				open={confirm === "publish"}
				title={`Publish “${name}”?`}
			/>
			<ConfirmDialog
				confirmLabel="Unpublish blog post"
				description={UNPUBLISH_EFFECT}
				destructive
				onConfirm={() => change.mutate(false)}
				onOpenChange={(open) => setConfirm(open ? "unpublish" : null)}
				open={confirm === "unpublish"}
				title={`Unpublish “${name}”?`}
			/>
		</div>
	);
}

/** One blog post in the staff list. `canManage` = admin and up. */
export function PostRow({
	canManage,
	row,
}: {
	canManage: boolean;
	row: StaffPostRow;
}) {
	const published = row.state === "published";
	const name = postName(row);
	// Drafts open for admins only: a moderator gets plain text, not a dead link.
	const linked = published || canManage;
	return (
		<TableRow>
			<TableCell className="whitespace-normal py-2.5 pl-3">
				{linked ? (
					<Link
						className="line-clamp-2 break-words font-medium hover:underline"
						href={row.href as Route}
					>
						{name}
					</Link>
				) : (
					<span className="line-clamp-2 break-words font-medium">{name}</span>
				)}
				{/* Phone: the date and the views have no column of their own. */}
				<p className="text-muted-foreground text-xs tabular-nums md:hidden">
					{published && row.publishedAt
						? `${formatViewerDate(row.publishedAt)}, ${countLabel(row.viewCount, "view")}`
						: "Not published"}
				</p>
			</TableCell>
			<TableCell>
				<span className="flex flex-wrap gap-1">
					<StatusPill tone={published ? "good" : "neutral"}>
						{published ? "Published" : "Draft"}
					</StatusPill>
					{row.pinned ? <StatusPill tone="accent">Pinned</StatusPill> : null}
				</span>
			</TableCell>
			<TableCell className="hidden md:table-cell">
				{published ? (
					<StaffTime date={row.publishedAt} dateOnly empty="No date" />
				) : (
					<span className="text-muted-foreground">Not published</span>
				)}
			</TableCell>
			<TableCell className="hidden text-right tabular-nums md:table-cell">
				<Num value={row.viewCount} />
			</TableCell>
			<TableCell className="hidden lg:table-cell">
				{row.author ? (
					<Person
						avatar={row.author.avatar}
						id={row.author.id}
						name={row.author.name}
						size="sm"
						steamId={row.author.steamId}
					/>
				) : (
					<span className="text-muted-foreground">Unknown</span>
				)}
			</TableCell>
			{canManage ? (
				<TableCell className="pr-3">
					<PostActions row={row} />
				</TableCell>
			) : null}
		</TableRow>
	);
}
