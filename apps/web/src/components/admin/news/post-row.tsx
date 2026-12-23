"use client";

import type {
	StaffPostKind,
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
import { toast } from "@/lib/toast";
import { formatUtcDate, formatViewerDate } from "@/lib/utc";

import { Person } from "../kit/person";
import { StaffTime } from "../kit/staff-time";
import { StatusPill } from "../kit/status-pill";
import {
	postEditHref,
	postName,
	postStatePath,
	postsKey,
	publishEffect,
	UNPUBLISH_EFFECT,
} from "./post-words";

/** What an admin does with a blog post. Patch notes are read-only (#1421). */
function PostActions({ row }: { row: StaffPostRow }) {
	const queryClient = useQueryClient();
	const [confirm, setConfirm] = useState<"publish" | "unpublish" | null>(null);
	const name = postName(row);
	const published = row.state === "published";

	const change = useMutation({
		mutationFn: (input: StaffPostStateInput) =>
			api.patch<StaffPostStateResult>(postStatePath(row), input),
		onError: (error) =>
			toast.error(
				error instanceof ApiError ? error.message : `Could not change ${name}`
			),
		onSuccess: (result, input) => {
			if (input.visible === true) {
				toast.success(
					result.firstPublish
						? `${name} is published and in the feed`
						: `${name} is published again`
				);
			} else if (input.visible === false) {
				toast.success(`${name} is unpublished. Players can no longer open it.`);
			} else {
				toast.success(
					input.pinned
						? `${name} is pinned to the home page news`
						: `${name} is no longer pinned`
				);
			}
			queryClient.invalidateQueries({ queryKey: postsKey("blog") });
		},
	});

	return (
		<div className="flex items-center justify-end gap-1">
			{published ? null : (
				<Button
					className="hidden md:inline-flex"
					disabled={change.isPending}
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
							disabled={change.isPending}
							size="icon-sm"
							variant="ghost"
						/>
					}
				>
					<EllipsisIcon aria-hidden />
				</DropdownMenuTrigger>
				<DropdownMenuContent align="end" className="w-48">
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
						onClick={() => change.mutate({ pinned: !row.pinned })}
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
				onConfirm={() => change.mutate({ visible: true })}
				onOpenChange={(open) => setConfirm(open ? "publish" : null)}
				open={confirm === "publish"}
				title={`Publish “${name}”?`}
			/>
			<ConfirmDialog
				confirmLabel="Unpublish blog post"
				description={UNPUBLISH_EFFECT}
				destructive
				onConfirm={() => change.mutate({ visible: false })}
				onOpenChange={(open) => setConfirm(open ? "unpublish" : null)}
				open={confirm === "unpublish"}
				title={`Unpublish “${name}”?`}
			/>
		</div>
	);
}

/** One blog post or patch note in the staff list. `canManage` = admin and up. */
export function PostRow({
	canManage,
	kind,
	row,
}: {
	canManage: boolean;
	kind: StaffPostKind;
	row: StaffPostRow;
}) {
	const published = row.state === "published";
	const name = postName(row);
	// Drafts open for admins only: a moderator gets plain text, not a dead link.
	const linked = published || canManage;
	// Patch notes are dated by day, the same day for everybody.
	const patch = kind !== "blog";
	const dateText = patch ? formatUtcDate : formatViewerDate;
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
				{row.number && row.title ? (
					<p className="line-clamp-1 break-words text-muted-foreground text-sm">
						{row.title}
					</p>
				) : null}
				{/* Phone: the date and the views have no column of their own. */}
				<p className="text-muted-foreground text-xs tabular-nums md:hidden">
					{published && row.publishedAt
						? `${dateText(row.publishedAt)}, ${countLabel(row.viewCount, "view")}`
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
					<StaffTime
						date={row.publishedAt}
						dateOnly
						empty="No date"
						utcDay={patch}
					/>
				) : (
					<span className="text-muted-foreground">Not published</span>
				)}
			</TableCell>
			<TableCell className="hidden text-right tabular-nums md:table-cell">
				<Num value={row.viewCount} />
			</TableCell>
			<TableCell className="hidden lg:table-cell">
				{row.author ? (
					<Person id={row.author.id} name={row.author.name} size="sm" />
				) : (
					<span className="text-muted-foreground">Unknown</span>
				)}
			</TableCell>
			{canManage && kind === "blog" ? (
				<TableCell className="pr-3">
					<PostActions row={row} />
				</TableCell>
			) : null}
		</TableRow>
	);
}
