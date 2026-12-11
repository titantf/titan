"use client";

import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuTrigger,
} from "@hype/ui/components/dropdown-menu";
import { EllipsisIcon } from "lucide-react";
import type { ReactElement } from "react";
import type { ThreadAction } from "./thread-action";
import { ACTION_LABEL, ThreadActionIcon } from "./thread-action";

/**
 * A thread row's actions menu. A chunk of its own: thread-row.tsx draws a
 * stand-in button and mounts this, open, on the first press (see
 * core/lazy-menu.tsx).
 */
export function ThreadActionsMenu({
	trigger,
	actions,
	onAction,
}: {
	trigger: ReactElement;
	actions: ThreadAction[];
	onAction: (action: ThreadAction) => void;
}) {
	return (
		<DropdownMenu defaultOpen>
			<DropdownMenuTrigger render={trigger}>
				<EllipsisIcon aria-hidden />
			</DropdownMenuTrigger>
			<DropdownMenuContent align="end" className="w-48">
				{actions.map((action) => (
					<DropdownMenuItem
						key={action}
						onClick={() => onAction(action)}
						variant={action === "remove" ? "destructive" : "default"}
					>
						<ThreadActionIcon action={action} />
						{ACTION_LABEL[action]}
					</DropdownMenuItem>
				))}
			</DropdownMenuContent>
		</DropdownMenu>
	);
}
