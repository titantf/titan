import type { StaffThreadRow } from "@hype/contracts/staff-content";
import {
	LockIcon,
	LockOpenIcon,
	PinIcon,
	PinOffIcon,
	RotateCcwIcon,
	TagsIcon,
	Trash2Icon,
} from "lucide-react";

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
