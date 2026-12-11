"use client";

import type { StaffContentRow } from "@hype/contracts/staff-content";
import { Button } from "@hype/ui/components/button";
import { Checkbox } from "@hype/ui/components/checkbox";
import { TableCell, TableRow } from "@hype/ui/components/table";
import { cn } from "@hype/ui/lib/utils";
import { RotateCcwIcon, Trash2Icon } from "lucide-react";
import type { MouseEvent } from "react";

import { countLabel } from "@/lib/format";
import { formatUtcDateTime } from "@/lib/utc";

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
				<span className="text-muted-foreground block text-xs">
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
	selectable,
	showCounts,
	selected,
	busy,
	onSelect,
	onOpen,
	onAction,
}: {
	row: StaffContentRow;
	/** The list has a checkbox column (something on the page can be removed). */
	selectable: boolean;
	/** The list has a likes and comments column (not for profile comments). */
	showCounts: boolean;
	selected: boolean;
	busy: boolean;
	onSelect: (checked: boolean) => void;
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
			data-state={selected ? "selected" : undefined}
			onClick={open}
		>
			{selectable ? (
				<TableCell className="w-8 pl-3">
					{row.can.remove ? (
						<Checkbox
							aria-label={`Select the ${noun} by ${name}`}
							checked={selected}
							disabled={busy}
							onCheckedChange={(checked) => onSelect(checked === true)}
						/>
					) : null}
				</TableCell>
			) : null}
			<TableCell
				className={cn("hidden md:table-cell", selectable ? null : "pl-3")}
			>
				{row.author ? (
					<Person
						avatar={row.author.avatar}
						id={row.author.id}
						name={row.author.name}
						sub={row.author.steamId}
					/>
				) : (
					<span className="text-muted-foreground">Titan (the site)</span>
				)}
			</TableCell>
			<TableCell
				className={cn(
					"w-full max-w-0 py-2.5 whitespace-normal",
					selectable ? null : "pl-3 md:pl-2"
				)}
			>
				{/* Phone: the author and the time have no column of their own. */}
				<span className="text-muted-foreground block truncate text-xs tabular-nums md:hidden">
					{name}, {formatUtcDateTime(row.createdAt)}
				</span>
				<button
					className="focus-visible:ring-ring block w-full rounded-sm text-left outline-none hover:underline focus-visible:ring-2"
					onClick={onOpen}
					title="Open the details"
					type="button"
				>
					<span className="line-clamp-2 break-words">
						{row.message || "No text"}
					</span>
				</button>
				{row.system || where ? (
					<span className="text-muted-foreground mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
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
						aria-label={`Restore the ${noun} by ${name}`}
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
