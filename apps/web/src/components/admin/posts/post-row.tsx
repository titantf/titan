"use client";

import type { StaffContentRow } from "@hype/contracts/staff-content";
import { Button } from "@hype/ui/components/button";
import { TableCell, TableRow } from "@hype/ui/components/table";
import { RotateCcwIcon, Trash2Icon } from "lucide-react";
import type { MouseEvent } from "react";

import { RowCheckbox } from "@/components/admin/bulk/bulk-bar";
import type { BulkSelection } from "@/components/admin/bulk/use-bulk-selection";
import { countLabel } from "@/lib/format";
import { formatViewerDateTime } from "@/lib/utc";

import { RemovalState } from "../content/parts";
import { Person } from "../kit/person";
import { StaffTime } from "../kit/staff-time";
import { StatusPill } from "../kit/status-pill";
import { authorName, KIND_NOUN, whereLine } from "./words";

export type RowAction = "remove" | "restore";

/** Likes and comments of a row, for the wide layout (wall comments have neither). */
function Counts({ row }: { row: StaffContentRow }) {
	return (
		<>
			<span className="block">{countLabel(row.likeCount, "like")}</span>
			{row.kind === "post" ? (
				<span className="block text-muted-foreground text-xs">
					{countLabel(row.commentCount, "comment")}
				</span>
			) : null}
		</>
	);
}

/**
 * One post, comment or profile comment. The text is the button that opens
 * the detail panel (keyboard and screen readers); a click anywhere else on
 * the row does the same.
 */
export function PostRow({
	row,
	selection,
	showCounts,
	busy,
	onOpen,
	onAction,
}: {
	row: StaffContentRow;
	selection: BulkSelection;
	/** The list has a likes and comments column (not for profile comments). */
	showCounts: boolean;
	busy: boolean;
	onOpen: () => void;
	onAction: (action: RowAction) => void;
}) {
	const noun = KIND_NOUN[row.kind];
	const name = authorName(row);
	const where = whereLine(row);
	const open = (e: MouseEvent<HTMLTableRowElement>) => {
		if ((e.target as HTMLElement).closest("a, button, [role=checkbox]")) {
			return;
		}
		onOpen();
	};
	return (
		<TableRow
			className="cursor-pointer"
			data-state={selection.isPicked(row.id) ? "selected" : undefined}
			onClick={open}
		>
			<TableCell className="w-8 pl-3">
				<RowCheckbox
					disabled={busy}
					id={row.id}
					label={`the ${noun} by ${name}`}
					selection={selection}
				/>
			</TableCell>
			<TableCell className="hidden md:table-cell">
				{row.author ? (
					<Person
						avatar={row.author.avatar}
						id={row.author.id}
						name={row.author.name}
						steamId={row.author.steamId}
						sub={row.author.steamId}
					/>
				) : (
					<span className="text-muted-foreground">Titan (the site)</span>
				)}
			</TableCell>
			<TableCell className="w-full max-w-0 whitespace-normal py-2.5">
				{/* Phone: the author and the time have no column of their own. */}
				<span className="flex gap-2 text-muted-foreground text-xs tabular-nums md:hidden">
					<span className="min-w-0 truncate">{name}</span>
					<span className="shrink-0">
						{formatViewerDateTime(row.createdAt)}
					</span>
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
				{row.system || where ? (
					<span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-muted-foreground text-xs">
						{row.system ? (
							<StatusPill tone="accent">Site post</StatusPill>
						) : null}
						{where ? <span className="truncate">{where}</span> : null}
					</span>
				) : null}
			</TableCell>
			{showCounts ? (
				<TableCell className="hidden text-right tabular-nums lg:table-cell">
					<Counts row={row} />
				</TableCell>
			) : null}
			<TableCell className="hidden md:table-cell">
				<StaffTime date={row.createdAt} />
			</TableCell>
			<TableCell>
				<RemovalState
					authorId={row.author?.id}
					className={row.state === "visible" ? "hidden md:inline" : undefined}
					row={row}
				/>
			</TableCell>
			<TableCell className="w-10 pr-3 text-right">
				{row.can.remove ? (
					<Button
						aria-label={`Remove the ${noun} by ${name}`}
						busy={busy}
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
						aria-label={`Restore the ${noun} by ${name}`}
						busy={busy}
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
