"use client";

import type { CategoryLite } from "@hype/contracts/forum";
import type { StaffThreadRow } from "@hype/contracts/staff-content";
import { Button } from "@hype/ui/components/button";
import { TableCell, TableRow } from "@hype/ui/components/table";
import {
	EllipsisIcon,
	LockIcon,
	LockOpenIcon,
	PinIcon,
	PinOffIcon,
	RotateCcwIcon,
	TagsIcon,
	Trash2Icon,
} from "lucide-react";
import type { MouseEvent } from "react";
import { lazy } from "react";
import { preloadChunk } from "@/components/core/lazy-dialog";
import { LazyMenu } from "@/components/core/lazy-menu";
import { hexColor } from "@/components/forum/author-chip";
import { countLabel } from "@/lib/format";
import { formatUtcDateTime } from "@/lib/utc";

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
					className="bg-tint text-muted-foreground inline-flex h-5 items-center gap-1.5 rounded-full px-2 text-xs"
					key={c.id}
				>
					<span
						aria-hidden
						className="bg-muted-foreground size-1.5 rounded-full"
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
	if (!(removed || row.pinned || row.locked)) {
		return <span className="text-muted-foreground hidden md:inline">Open</span>;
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
		</span>
	);
}

export type ThreadAction =
	| "pin"
	| "unpin"
	| "lock"
	| "unlock"
	| "categories"
	| "remove"
	| "restore";

/** The actions this viewer has on a thread, in menu order. */
export function threadActions(row: StaffThreadRow): ThreadAction[] {
	const actions: ThreadAction[] = [];
	if (row.state === "visible") {
		actions.push(row.pinned ? "unpin" : "pin");
		actions.push(row.locked ? "unlock" : "lock");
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
	categories: "Edit categories",
	lock: "Lock",
	pin: "Pin",
	remove: "Remove",
	restore: "Restore",
	unlock: "Unlock",
	unpin: "Unpin",
};

const ACTION_ICON = {
	categories: TagsIcon,
	lock: LockIcon,
	pin: PinIcon,
	remove: Trash2Icon,
	restore: RotateCcwIcon,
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
}: {
	row: StaffThreadRow;
	busy: boolean;
	onOpen: () => void;
	onAction: (action: ThreadAction) => void;
}) {
	const actions = threadActions(row);
	const trigger = (
		<Button
			aria-label={`Actions for the thread ${row.title}`}
			disabled={busy}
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
		<TableRow className="cursor-pointer" onClick={open}>
			<TableCell className="w-full max-w-0 py-2.5 pl-3 whitespace-normal">
				<button
					className="focus-visible:ring-ring block w-full rounded-sm text-left font-medium outline-none hover:underline focus-visible:ring-2"
					onClick={onOpen}
					title="Open the details"
					type="button"
				>
					<span className="line-clamp-2 break-words">{row.title}</span>
				</button>
				{/* Phone: the author and the last activity have no column of their own. */}
				<span className="text-muted-foreground block truncate text-xs tabular-nums md:hidden">
					{row.author.name}, active {formatUtcDateTime(row.lastActivityAt)}
				</span>
				<span className="mt-1 block empty:hidden">
					<CategoryChips categories={row.categories} />
				</span>
			</TableCell>
			<TableCell className="hidden md:table-cell">
				<Person
					avatar={row.author.avatar}
					id={row.author.id}
					name={row.author.name}
					sub={row.author.steamId}
				/>
			</TableCell>
			<TableCell className="hidden text-right tabular-nums lg:table-cell">
				<span className="block">
					{countLabel(row.commentCount, "reply", "replies")}
				</span>
				<span className="text-muted-foreground block text-xs">
					{countLabel(row.viewCount, "view")}
				</span>
			</TableCell>
			<TableCell className="hidden md:table-cell">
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
