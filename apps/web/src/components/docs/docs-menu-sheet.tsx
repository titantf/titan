"use client";

import { BottomSheet, SheetBody } from "@hype/ui/components/bottom-sheet";
import { BookOpenIcon, ChevronsUpDownIcon } from "lucide-react";
import { usePathname } from "next/navigation";
import { useState } from "react";

import type { DocsMenuGroup } from "@/lib/docs/menu";
import { isSamePage } from "@/lib/docs/shared";

import { DocsMenu } from "./docs-menu";

/** The title of the page at `pathname`, as the menu names it. */
function pageTitle(groups: DocsMenuGroup[], pathname: string): string {
	for (const group of groups) {
		for (const entry of group.entries) {
			if (entry.url && isSamePage(entry.url, pathname)) {
				return entry.title;
			}
			const page = entry.pages.find((item) => isSamePage(item.url, pathname));
			if (page) {
				return page.title;
			}
		}
	}
	return "Docs";
}

/**
 * The docs menu on a phone or a narrow window, where it does not fit beside
 * the article: a pill that stays at the top of the screen, names the page
 * being read and opens the menu (with its search field) as a drawer.
 */
export function DocsMenuSheet({ groups }: { groups: DocsMenuGroup[] }) {
	const pathname = usePathname();
	const [open, setOpen] = useState(false);
	return (
		<div className="sticky top-[calc(env(safe-area-inset-top)+0.5rem)] z-20 mb-5 lg:hidden">
			<button
				aria-haspopup="dialog"
				className="flex h-11 w-full items-center gap-2.5 rounded-full bg-popover px-4 text-left text-[15px] shadow-black/10 shadow-lg outline-none focus-visible:ring-2 focus-visible:ring-ring"
				onClick={() => setOpen(true)}
				type="button"
			>
				<BookOpenIcon
					aria-hidden="true"
					className="size-[18px] shrink-0 text-brand-text"
				/>
				<span className="sr-only">Docs menu, now reading: </span>
				<span className="min-w-0 flex-1 truncate font-semibold">
					{pageTitle(groups, pathname)}
				</span>
				<ChevronsUpDownIcon
					aria-hidden="true"
					className="size-4 shrink-0 text-muted-foreground"
				/>
			</button>
			<BottomSheet onOpenChange={setOpen} open={open} title="Docs">
				<SheetBody className="px-3 pt-4 pb-6">
					<DocsMenu groups={groups} onNavigate={() => setOpen(false)} />
				</SheetBody>
			</BottomSheet>
		</div>
	);
}
