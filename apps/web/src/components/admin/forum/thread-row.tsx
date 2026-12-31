"use client";

import type { CategoryLite } from "@hype/contracts/forum";
import type { StaffThreadRow } from "@hype/contracts/staff-content";
import { Button } from "@hype/ui/components/button";
import { TableCell, TableRow } from "@hype/ui/components/table";
import {
	ArchiveIcon,
	ArchiveRestoreIcon,
	EllipsisIcon,
	LockIcon,
	LockOpenIcon,
	PinIcon,
	PinOffIcon,
	RotateCcwIcon,
	TagsIcon,
	Trash2Icon,
} from "lucide-react";
import { lazy, type MouseEvent } from "react";
import { RowCheckbox } from "@/components/admin/bulk/bulk-bar";
import type { BulkSelection } from "@/components/admin/bulk/use-bulk-selection";
import { preloadChunk } from "@/components/core/lazy-dialog";
import { LazyMenu } from "@/components/core/lazy-menu";
import { hexColor } from "@/components/forum/author-chip";
import { countLabel } from "@/lib/format";
import { formatViewerDateTime } from "@/lib/utc";

import { RemovalState } from "../content/parts";
import { Person } from "../kit/person";
import { StaffTime } from "../kit/staff-time";
import { StatusPill } from "../kit/status-pill";

/** Categories of a thread: a colour dot and the name on a quiet fill. */
export function CategoryChips({ categories }: { categories: CategoryLite[] }) {
	if (categories.length === 0) {
		return null;
	}
	return (
		<span className="flex flex-wrap gap-1">
			{categories.map((c) => (
				<span
					className="inline-flex h-5 items-center gap-1.5 rounded-full bg-tint px-2 text-muted-foreground text-xs"
					key={c.id}
				>
					<span
						aria-hidden
						className="size-1.5 rounded-full bg-muted-foreground"
						style={{ backgroundColor: hexColor(c.color) }}
					/>
					{c.name}
				</span>
			))}
		</span>
	);
}

/** Pinned (accent), Locked (needs attention), Removed (red or grey). */
export function ThreadPills({
	row,
	withReason = true,
}: {
	row: StaffThreadRow;
	withReason?: boolean;
}) {
	const removed = row.state !== "visible";
	if (!(removed || row.pinned || row.locked || row.archivedAt)) {
		return <span className="hidden text-muted-foreground md:inline">Open</span>;
	}
	return (
		<span className="flex flex-col items-start gap-1">
			{removed ? (
				<RemovalState
					authorId={row.author.id}
					row={row}
					withReason={withReason}
				/>
			) : null}
			{row.pinned ? <StatusPill tone="accent">Pinned</StatusPill> : null}
			{row.locked ? <StatusPill tone="wait">Locked</StatusPill> : null}
			{row.archivedAt ? <StatusPill tone="neutral">Archived</StatusPill> : null}
		</span>
	);
}

export type ThreadAction =
	| "pin"
	| "unpin"
	| "lock"
	| "unlock"
	| "archive"
	| "unarchive"
	| "categories"
	| "remove"
	| "restore";

/** The actions this viewer has on a thread, in menu order. */
export function threadActions(row: StaffThreadRow): ThreadAction[] {
	const actions: ThreadAction[] = [];
	if (row.state === "visible") {
		actions.push(row.pinned ? "unpin" : "pin");
		actions.push(row.locked ? "unlock" : "lock");
		actions.push(row.archivedAt ? "unarchive" : "archive");
		actions.push("categories");
	}
	if (row.can.remove) {
		actions.push("remove");
	}
	if (row.can.restore) {
		actions.push("restore");
	}
	return actions;
}

export const ACTION_LABEL: Record<ThreadAction, string> = {
	archive: "Archive",
	categories: "Edit categories",
	lock: "Lock",
	pin: "Pin",
	remove: "Remove",
	restore: "Restore",
	unarchive: "Unarchive",
	unlock: "Unlock",
	unpin: "Unpin",
};

const ACTION_ICON = {
	archive: ArchiveIcon,
	categories: TagsIcon,
	lock: LockIcon,
	pin: PinIcon,
	remove: Trash2Icon,
	restore: RotateCcwIcon,
	unarchive: ArchiveRestoreIcon,
	unlock: LockOpenIcon,
	unpin: PinOffIcon,
} satisfies Record<ThreadAction, unknown>;

export function ThreadActionIcon({ action }: { action: ThreadAction }) {
	const Icon = ACTION_ICON[action];
	return <Icon aria-hidden />;
}

/* The row's actions menu loads on its first press. */
const loadMenu = () => import("./thread-actions-menu");
const ThreadActionsMenu = lazy(() =>
	loadMenu().then((m) => ({ default: m.ThreadActionsMenu }))
);
const preloadMenu = preloadChunk(loadMenu);

/**
 * One thread. The title is the button that opens the detail panel (keyboard
 * and screen readers); a click anywhere else on the row does the same.
 */
export function ThreadRow({
	row,
	busy,
	onOpen,
	onAction,
	selection,
}: {
	row: StaffThreadRow;
	busy: boolean;
	onOpen: () => void;
	onAction: (action: ThreadAction) => void;
	/** Bulk selection of the list (#1214): a checkbox before the title. */
	selection?: BulkSelection;
}) {
	const actions = threadActions(row);
	const trigger = (
		<Button
			aria-label={`Actions for the thread ${row.title}`}
			busy={busy}
			size="icon-sm"
			variant="ghost"
		/>
	);
	const open = (e: MouseEvent<HTMLTableRowElement>) => {
		if ((e.target as HTMLElement).closest("a, button, [role=menu]")) {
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
						label={`the thread ${row.title}`}
						selection={selection}
					/>
				</TableCell>
			) : null}
			<TableCell className="w-full max-w-0 whitespace-normal py-2.5 pl-3">
				<button
					className="block w-full rounded-sm text-left font-medium outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
					onClick={onOpen}
					title="Open the details"
					type="button"
				>
					<span className="line-clamp-2 break-words">{row.title}</span>
				</button>
				{/* No room for their columns: the author, the last activity, the counts. */}
				<span className="block break-words text-muted-foreground text-xs tabular-nums @4xl:hidden">
					{row.author.name}, active {formatViewerDateTime(row.lastActivityAt)}
				</span>
				<span className="block truncate text-muted-foreground text-xs tabular-nums @5xl:hidden">
					{countLabel(row.commentCount, "reply", "replies")},{" "}
					{countLabel(row.viewCount, "view")}
				</span>
				<span className="mt-1 block empty:hidden">
					<CategoryChips categories={row.categories} />
				</span>
			</TableCell>
			<TableCell className="hidden @4xl:table-cell">
				<Person
					avatar={row.author.avatar}
					id={row.author.id}
					name={row.author.name}
					steamId={row.author.steamId}
					sub={row.author.steamId}
				/>
			</TableCell>
			<TableCell className="hidden text-right tabular-nums @5xl:table-cell">
				<span className="block">
					{countLabel(row.commentCount, "reply", "replies")}
				</span>
				<span className="block text-muted-foreground text-xs">
					{countLabel(row.viewCount, "view")}
				</span>
			</TableCell>
			<TableCell className="hidden @4xl:table-cell">
				<StaffTime date={row.lastActivityAt} />
			</TableCell>
			<TableCell>
				<ThreadPills row={row} />
			</TableCell>
			{/* The menu is a portal: its clicks must not reach the row. */}
			<TableCell
				className="w-10 pr-3 text-right"
				onClick={(e) => e.stopPropagation()}
			>
				{actions.length > 0 ? (
					<LazyMenu
						popup={
							<ThreadActionsMenu
								actions={actions}
								onAction={onAction}
								trigger={trigger}
							/>
						}
						preload={preloadMenu}
						trigger={trigger}
					>
						<EllipsisIcon aria-hidden />
					</LazyMenu>
				) : null}
			</TableCell>
		</TableRow>
	);
}
