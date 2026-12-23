"use client";

import type { StaffReplyRow } from "@hype/contracts/staff-content";
import { Button } from "@hype/ui/components/button";
import { TableCell, TableRow } from "@hype/ui/components/table";
import { RotateCcwIcon, Trash2Icon } from "lucide-react";
import type { MouseEvent } from "react";

import { RowCheckbox } from "@/components/admin/bulk/bulk-bar";
import type { BulkSelection } from "@/components/admin/bulk/use-bulk-selection";
import { Num } from "@/components/core/num";
import { EditHistoryButton } from "@/components/social/edit-history";
import { formatViewerDateTime } from "@/lib/utc";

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
import { RolePill } from "../kit/status-pill";
import { noActionReason } from "./forum-shared";

export type ReplyAction = "remove" | "restore";

/**
 * One reply. The text is the button that opens the detail panel; a click
 * anywhere else on the row does the same.
 */
export function ReplyRow({
	row,
	busy,
	onOpen,
	onAction,
	selection,
}: {
	row: StaffReplyRow;
	busy: boolean;
	onOpen: () => void;
	onAction: (action: ReplyAction) => void;
	/** Bulk selection of the list (#1214): a checkbox at the start. */
	selection?: BulkSelection;
}) {
	const open = (e: MouseEvent<HTMLTableRowElement>) => {
		if ((e.target as HTMLElement).closest("a, button")) {
			return;
		}
		onOpen();
	};
	return (
		<TableRow
			className="cursor-pointer"
			data-state={selection?.isPicked(row.id) ? "selected" : undefined}
			onClick={open}
		>
			{selection ? (
				<TableCell className="w-10 pl-3" onClick={(e) => e.stopPropagation()}>
					<RowCheckbox
						id={row.id}
						label={`the reply by ${row.author.name}`}
						selection={selection}
					/>
				</TableCell>
			) : null}
			<TableCell className="hidden pl-3 md:table-cell">
				<Person
					avatar={row.author.avatar}
					id={row.author.id}
					name={row.author.name}
					steamId={row.author.steamId}
					sub={row.author.steamId}
				/>
			</TableCell>
			<TableCell className="w-full max-w-0 whitespace-normal py-2.5 pl-3 md:pl-2">
				{/* Phone: the author and the time have no column of their own. */}
				<span className="block truncate text-muted-foreground text-xs tabular-nums md:hidden">
					{row.author.name}, {formatViewerDateTime(row.createdAt)}
				</span>
				<button
					className="block w-full rounded-sm text-left outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
					onClick={onOpen}
					title="Open the details"
					type="button"
				>
					<span className="line-clamp-2 break-words">
						{row.message || "No text"}
					</span>
				</button>
				<span className="mt-0.5 block truncate text-muted-foreground text-xs">
					In “{row.thread.title}”
				</span>
			</TableCell>
			<TableCell className="hidden md:table-cell">
				<StaffTime date={row.createdAt} />
			</TableCell>
			<TableCell>
				<RemovalState
					authorId={row.author.id}
					className={row.state === "visible" ? "hidden md:inline" : undefined}
					row={row}
				/>
			</TableCell>
			<TableCell className="w-10 pr-3 text-right">
				{row.can.remove ? (
					<Button
						aria-label={`Remove the reply by ${row.author.name}`}
						disabled={busy}
						onClick={() => onAction("remove")}
						size="icon-sm"
						title="Remove"
						variant="ghost"
					>
						<Trash2Icon />
					</Button>
				) : null}
				{row.can.restore ? (
					<Button
						aria-label={`Restore the reply by ${row.author.name}`}
						disabled={busy}
						onClick={() => onAction("restore")}
						size="icon-sm"
						title="Restore"
						variant="ghost"
					>
						<RotateCcwIcon />
					</Button>
				) : null}
			</TableCell>
		</TableRow>
	);
}

/** Remove or restore, or why this viewer can do neither. */
function ReplySheetFooter({
	row,
	viewerId,
	busy,
	onAction,
}: {
	row: StaffReplyRow;
	viewerId: string;
	busy: boolean;
	onAction: (row: StaffReplyRow, action: ReplyAction) => void;
}) {
	const blocked = noActionReason(row, viewerId, "reply");
	return (
		<>
			{row.can.remove ? (
				<Button
					disabled={busy}
					onClick={() => onAction(row, "remove")}
					variant="destructive"
				>
					<Trash2Icon data-icon="inline-start" />
					Remove reply
				</Button>
			) : null}
			{row.can.restore ? (
				<Button disabled={busy} onClick={() => onAction(row, "restore")}>
					<RotateCcwIcon data-icon="inline-start" />
					Restore reply
				</Button>
			) : null}
			{blocked ? <NoActionNote>{blocked}</NoActionNote> : null}
		</>
	);
}

/** Who removed the reply and when, with staff's reason. */
function ReplyRemoval({ row }: { row: StaffReplyRow }) {
	const removal = removalLine(row);
	if (!removal) {
		return null;
	}
	return (
		<div className="rounded-lg bg-tint p-3">
			<p className="font-medium tabular-nums">{removal}</p>
			{row.state === "removedByStaff" ? (
				<p className="mt-1 whitespace-pre-wrap break-words text-muted-foreground">
					Reason: {row.removalReason ?? "None given"}
				</p>
			) : null}
		</div>
	);
}

/** The reply's text and facts. */
function ReplySheetBody({ row }: { row: StaffReplyRow }) {
	return (
		<>
			<RemovalState authorId={row.author.id} row={row} withReason={false} />
			<ReplyRemoval row={row} />
			<PlainText text={row.message} />
			<dl className="text-sm">
				<Fact label="Author">
					<span className="flex flex-col items-end gap-1">
						<Person
							avatar={row.author.avatar}
							id={row.author.id}
							name={row.author.name}
							size="sm"
							steamId={row.author.steamId}
						/>
						<span className="text-muted-foreground text-xs tabular-nums">
							{row.author.steamId}
						</span>
						{row.author.role === "user" ? null : (
							<RolePill role={row.author.role} />
						)}
					</span>
				</Fact>
				<Fact label="Thread">
					<span className="break-words">{row.thread.title}</span>
				</Fact>
				<Fact label="Kind">
					{row.nested ? "Answer to another reply" : "Reply to the thread"}
				</Fact>
				<Fact label="Written">
					<StaffTime className="text-right" date={row.createdAt} />
				</Fact>
				<Fact label="Likes">
					<span className="tabular-nums">
						<Num value={row.likeCount} />
					</span>
				</Fact>
			</dl>
			<div className="flex flex-wrap items-center gap-x-5 gap-y-2">
				<SiteLink href={row.href} />
				<EditHistoryButton id={row.id} type="reply" />
			</div>
		</>
	);
}

/** Full text, facts and actions of one reply. */
export function ReplySheet({
	row,
	open,
	viewerId,
	busy,
	onClose,
	onAction,
}: {
	/** The row last opened; it stays while the panel slides out. */
	row: StaffReplyRow | null;
	open: boolean;
	viewerId: string;
	busy: boolean;
	onClose: () => void;
	onAction: (row: StaffReplyRow, action: ReplyAction) => void;
}) {
	return (
		<DetailSheet
			description={row ? `By ${row.author.name}` : undefined}
			footer={
				row ? (
					<ReplySheetFooter
						busy={busy}
						onAction={onAction}
						row={row}
						viewerId={viewerId}
					/>
				) : null
			}
			onOpenChange={(next) => {
				if (!next) {
					onClose();
				}
			}}
			open={open && row !== null}
			title="Reply"
		>
			{row ? <ReplySheetBody row={row} /> : null}
		</DetailSheet>
	);
}
