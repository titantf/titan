"use client";

import {
	DropdownMenu,
	DropdownMenuCheckboxItem,
	DropdownMenuContent,
	DropdownMenuTrigger,
} from "@hype/ui/components/dropdown-menu";
import type { ReactElement, ReactNode } from "react";

/**
 * A thread's Pinned / Locked switches for moderators. A chunk of its own:
 * thread-view.tsx draws a stand-in button and mounts this, open, on the first
 * press (see core/lazy-menu.tsx).
 */
export function ModerationMenu({
	trigger,
	icon,
	pinned,
	locked,
	onChange,
}: {
	trigger: ReactElement;
	icon: ReactNode;
	pinned: boolean;
	locked: boolean;
	onChange: (patch: { locked?: boolean; pinned?: boolean }) => void;
}) {
	return (
		<DropdownMenu defaultOpen>
			<DropdownMenuTrigger render={trigger}>{icon}</DropdownMenuTrigger>
			<DropdownMenuContent align="end">
				<DropdownMenuCheckboxItem
					checked={pinned}
					onCheckedChange={(v) => onChange({ pinned: Boolean(v) })}
				>
					Pinned
				</DropdownMenuCheckboxItem>
				<DropdownMenuCheckboxItem
					checked={locked}
					onCheckedChange={(v) => onChange({ locked: Boolean(v) })}
				>
					Locked
				</DropdownMenuCheckboxItem>
			</DropdownMenuContent>
		</DropdownMenu>
	);
}
