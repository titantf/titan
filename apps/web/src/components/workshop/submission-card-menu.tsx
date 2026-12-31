"use client";

import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuTrigger,
} from "@hype/ui/components/dropdown-menu";
import { LibraryIcon, Link2Icon } from "lucide-react";
import type { ReactElement } from "react";

/** The menu of a workshop card's "More" button, open as it loads (LazyMenu). */
export function SubmissionCardMenu({
	onAdd,
	onCopy,
	trigger,
}: {
	onAdd: () => void;
	onCopy: () => void;
	trigger: ReactElement;
}) {
	return (
		<DropdownMenu defaultOpen>
			<DropdownMenuTrigger render={trigger} />
			<DropdownMenuContent align="end">
				<DropdownMenuItem onClick={onAdd}>
					<LibraryIcon />
					Add to collection
				</DropdownMenuItem>
				<DropdownMenuItem onClick={onCopy}>
					<Link2Icon />
					Copy link
				</DropdownMenuItem>
			</DropdownMenuContent>
		</DropdownMenu>
	);
}
