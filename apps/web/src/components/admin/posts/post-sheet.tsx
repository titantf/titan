"use client";

import type { StaffContentRow } from "@hype/contracts/staff-content";
import { Button } from "@hype/ui/components/button";
import { RotateCcwIcon, Trash2Icon } from "lucide-react";

import { Num } from "@/components/core/num";

import {
	DetailSheet,
	Fact,
	NoActionNote,
	PlainText,
	RemovalState,
	removalLine,
	SiteLink,
} from "../content/parts";
import { Person } from "../kit/person";
import { StaffTime } from "../kit/staff-time";
import { RolePill, StatusPill } from "../kit/status-pill";
import type { RowAction } from "./post-row";
import { authorName, KIND_NOUN, noActionReason, whereLine } from "./words";

const TITLE: Record<StaffContentRow["kind"], string> = {
	comment: "Comment",
	post: "Post",
	wall: "Profile comment",
};

function Body({ row }: { row: StaffContentRow }) {
	const removal = removalLine(row);
	const where = whereLine(row);
	return (
		<>
			<div className="flex flex-wrap items-center gap-2">
				<RemovalState authorId={row.author?.id} row={row} withReason={false} />
				{row.system ? <StatusPill tone="accent">Site post</StatusPill> : null}
			</div>
			{row.state === "visible" ? null : (
				<div className="rounded-lg bg-tint p-3">
					<p className="font-medium tabular-nums">{removal}</p>
					{row.state === "removedByStaff" ? (
						<p className="mt-1 whitespace-pre-wrap break-words text-muted-foreground">
							Reason: {row.removalReason ?? "None given"}
						</p>
					) : null}
				</div>
			)}
			<PlainText text={row.message} />
			<dl className="text-sm">
				<Fact label="Author">
					{row.author ? (
						<span className="flex flex-col items-end gap-1">
							<Person
								avatar={row.author.avatar}
								id={row.author.id}
								name={row.author.name}
								size="sm"
							/>
							<span className="text-muted-foreground text-xs tabular-nums">
								{row.author.steamId}
							</span>
							{row.author.role === "user" ? null : (
								<RolePill role={row.author.role} />
							)}
						</span>
					) : (
						"Titan (the site)"
					)}
				</Fact>
				{where ? <Fact label="Where">{where}</Fact> : null}
				<Fact label="Written">
					<StaffTime className="text-right" date={row.createdAt} />
				</Fact>
				{row.editedAt ? (
					<Fact label="Edited">
						<StaffTime className="text-right" date={row.editedAt} />
					</Fact>
				) : null}
				{row.kind === "wall" ? null : (
					<Fact label="Likes">
						<span className="tabular-nums">
							<Num value={row.likeCount} />
						</span>
					</Fact>
				)}
				{row.kind === "post" ? (
					<Fact label="Comments">
						<span className="tabular-nums">
							<Num value={row.commentCount} />
						</span>
					</Fact>
				) : null}
			</dl>
			<SiteLink href={row.href} />
		</>
	);
}

/** Full text, facts and actions of one post, comment or profile comment. */
export function PostSheet({
	row,
	open,
	viewerId,
	busy,
	onClose,
	onAction,
}: {
	/** The row last opened; it stays while the panel slides out. */
	row: StaffContentRow | null;
	open: boolean;
	viewerId: string;
	busy: boolean;
	onClose: () => void;
	onAction: (row: StaffContentRow, action: RowAction) => void;
}) {
	const noun = row ? KIND_NOUN[row.kind] : "post";
	const blocked = row ? noActionReason(row, viewerId, noun) : null;
	return (
		<DetailSheet
			description={row ? `By ${authorName(row)}` : undefined}
			footer={
				row ? (
					<>
						{row.can.remove ? (
							<Button
								disabled={busy}
								onClick={() => onAction(row, "remove")}
								variant="destructive"
							>
								<Trash2Icon data-icon="inline-start" />
								Remove {noun}
							</Button>
						) : null}
						{row.can.restore ? (
							<Button disabled={busy} onClick={() => onAction(row, "restore")}>
								<RotateCcwIcon data-icon="inline-start" />
								Restore {noun}
							</Button>
						) : null}
						{blocked ? <NoActionNote>{blocked}</NoActionNote> : null}
					</>
				) : null
			}
			onOpenChange={(next) => {
				if (!next) {
					onClose();
				}
			}}
			open={open && row !== null}
			title={row ? TITLE[row.kind] : "Post"}
		>
			{row ? <Body row={row} /> : null}
		</DetailSheet>
	);
}
