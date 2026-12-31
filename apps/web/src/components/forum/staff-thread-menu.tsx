"use client";

import { BottomSheet, SheetBody } from "@hype/ui/components/bottom-sheet";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from "@hype/ui/components/dropdown-menu";
import { usePhone } from "@hype/ui/hooks/use-media-query";
import {
	ArchiveIcon,
	ArchiveRestoreIcon,
	BookmarkIcon,
	BookmarkXIcon,
	FolderInputIcon,
	LockIcon,
	LockOpenIcon,
	PencilIcon,
	Trash2Icon,
} from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import {
	cloneElement,
	type ReactElement,
	type ReactNode,
	useState,
} from "react";
import { ThreadCategoriesDialog } from "@/components/admin/forum/thread-categories-dialog";
import { useForumActions } from "@/components/admin/forum/use-thread-actions";
import { ConfirmDialog } from "@/components/core/confirm-button";
import type { ThreadDetail } from "./types";
import type { ThreadActions } from "./use-thread-actions";

type Action = "archive" | "delete" | "lock" | "move" | "pin";

interface Item {
	action: Action | "edit";
	destructive?: boolean;
	icon: ReactNode;
	label: string;
}

/** The staff actions this viewer has on this thread, in menu order. */
function itemsOf({ thread, viewer }: ThreadDetail): Item[] {
	const items: Item[] = [];
	if (viewer.canEdit) {
		items.push({ action: "edit", icon: <PencilIcon />, label: "Edit" });
	}
	items.push(
		thread.locked
			? { action: "lock", icon: <LockOpenIcon />, label: "Unlock" }
			: { action: "lock", icon: <LockIcon />, label: "Lock" },
		thread.pinned
			? { action: "pin", icon: <BookmarkXIcon />, label: "Unpin" }
			: { action: "pin", icon: <BookmarkIcon />, label: "Pin" },
		{ action: "move", icon: <FolderInputIcon />, label: "Move…" },
		thread.archived
			? {
					action: "archive",
					icon: <ArchiveRestoreIcon />,
					label: "Unarchive",
				}
			: { action: "archive", icon: <ArchiveIcon />, label: "Archive" }
	);
	if (viewer.canDelete) {
		items.push({
			action: "delete",
			destructive: true,
			icon: <Trash2Icon />,
			label: "Delete…",
		});
	}
	return items;
}

/**
 * A thread's staff actions on the thread page itself (#1172): Edit, Lock or
 * Unlock, Pin or Unpin, Move (its categories), Archive or Unarchive (#451)
 * and Delete. A menu on a
 * computer, a bottom sheet (half the screen at most) on a phone. Lock and pin
 * use the thread's own moderation route, Move the forum manager's category
 * picker and save, Delete the thread's delete: no second set of actions.
 * A chunk of its own, mounted open on the first press (core/lazy-menu.tsx).
 */
export function StaffThreadMenu({
	detail,
	actions,
	trigger,
	icon,
}: {
	detail: ThreadDetail;
	actions: ThreadActions;
	trigger: ReactElement;
	icon: ReactNode;
}) {
	const phone = usePhone();
	const [open, setOpen] = useState(true);
	const [dialog, setDialog] = useState<"delete" | "move" | null>(null);
	const staff = useForumActions(() => {
		actions.refresh();
		actions.changed();
	});
	const menuBusy = actions.moderate.isPending || staff.busy || staff.switching;
	const { thread } = detail;
	const editHref = `/forum/thread/${thread.id}/edit` as Route;

	const run = (action: Action) => {
		setOpen(false);
		if (action === "lock") {
			actions.moderate.mutate({ locked: !thread.locked });
		} else if (action === "pin") {
			actions.moderate.mutate({ pinned: !thread.pinned });
		} else if (action === "archive") {
			staff.setFlag(thread.id, "archived", !thread.archived);
		} else {
			setDialog(action);
		}
	};
	const items = itemsOf(detail);

	const dialogs = (
		<>
			<ThreadCategoriesDialog
				onOpenChange={(next) => setDialog(next ? "move" : null)}
				onSave={(t, ids) =>
					staff.setCategories(t.id, ids, () => setDialog(null))
				}
				open={dialog === "move"}
				saving={staff.saving}
				thread={{ categories: thread.tags, id: thread.id, title: thread.title }}
			/>
			<ConfirmDialog
				confirmLabel="Delete"
				description="This thread will be removed and will no longer be available for viewing. Are you sure you want to continue?"
				destructive
				hold
				onConfirm={() => actions.remove.mutate()}
				onOpenChange={(next) => setDialog(next ? "delete" : null)}
				open={dialog === "delete"}
				title="Delete thread"
			/>
		</>
	);

	if (phone) {
		return (
			<>
				{cloneElement(
					trigger as ReactElement<{ onClick?: () => void }>,
					{ onClick: () => setOpen(true) },
					icon
				)}
				<BottomSheet onOpenChange={setOpen} open={open} title="Staff actions">
					<SheetBody className="px-2 pt-1 pb-4">
						<ul className="space-y-0.5">
							{items.map((item) => (
								<li key={item.action}>
									{item.action === "edit" ? (
										<Link
											className={ROW}
											href={editHref}
											onClick={() => setOpen(false)}
										>
											{item.icon}
											{item.label}
										</Link>
									) : (
										<button
											className={
												item.destructive ? `${ROW} text-destructive` : ROW
											}
											disabled={menuBusy}
											onClick={() => run(item.action as Action)}
											type="button"
										>
											{item.icon}
											{item.label}
										</button>
									)}
								</li>
							))}
						</ul>
					</SheetBody>
				</BottomSheet>
				{dialogs}
			</>
		);
	}

	return (
		<>
			<DropdownMenu onOpenChange={setOpen} open={open}>
				<DropdownMenuTrigger render={trigger}>{icon}</DropdownMenuTrigger>
				<DropdownMenuContent align="end" className="min-w-40">
					{items.map((item) =>
						item.action === "edit" ? (
							<DropdownMenuItem key="edit" render={<Link href={editHref} />}>
								{item.icon}
								{item.label}
							</DropdownMenuItem>
						) : (
							<FragmentItem
								destructive={item.destructive}
								disabled={menuBusy}
								icon={item.icon}
								key={item.action}
								label={item.label}
								onClick={() => run(item.action as Action)}
							/>
						)
					)}
				</DropdownMenuContent>
			</DropdownMenu>
			{dialogs}
		</>
	);
}

/** A menu row; Delete gets a line above it. */
function FragmentItem({
	destructive,
	disabled,
	icon,
	label,
	onClick,
}: {
	destructive?: boolean;
	disabled: boolean;
	icon: ReactNode;
	label: string;
	onClick: () => void;
}) {
	return (
		<>
			{destructive ? <DropdownMenuSeparator /> : null}
			<DropdownMenuItem
				disabled={disabled && !destructive}
				onClick={onClick}
				variant={destructive ? "destructive" : "default"}
			>
				{icon}
				{label}
			</DropdownMenuItem>
		</>
	);
}

const ROW =
	"flex min-h-11 w-full items-center gap-3 rounded-lg px-3 text-left text-[15px] outline-none hover:bg-tint focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 [&_svg]:size-[18px] [&_svg]:shrink-0";
