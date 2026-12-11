"use client";

import { cn } from "@hype/ui/lib/utils";
import type { LucideIcon } from "lucide-react";
import { EllipsisIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";

import { activeAdminHref } from "@/config/admin-nav";
import {
	activeAdminSection,
	adminBar,
	moreSheetSections,
	sectionHref,
	waitingIn,
} from "@/config/admin-nav-bar";
import { useFlags } from "@/hooks/use-flags";

import { AdminMoreSheet } from "./admin-more-sheet";
import { useStaffQueues } from "./admin-sidebar";

/** A slot: the tap target is the whole slot, the shape is the pill inside it. */
const ITEM =
	"group relative flex h-14 min-w-0 flex-1 items-center justify-center outline-none";
const PILL =
	"flex h-12 w-full max-w-[4.75rem] flex-col items-center justify-center gap-1 rounded-full transition-[background-color,scale] duration-200 group-focus-visible:ring-2 group-focus-visible:ring-ring group-active:scale-90";

/** Icon over a short label, the dot when work waits in the section. */
function SlotFace({
	active,
	icon: Icon,
	label,
	waiting,
}: {
	active: boolean;
	icon: LucideIcon;
	label: string;
	waiting: number;
}) {
	return (
		<span className={cn(PILL, active && "bg-background")}>
			<span className="relative">
				<Icon
					aria-hidden="true"
					className={cn(
						"size-5",
						active ? "text-foreground" : "text-foreground/75"
					)}
					strokeWidth={active ? 2.4 : 1.8}
				/>
				{waiting > 0 ? (
					<span
						aria-hidden="true"
						className={cn(
							"bg-warning absolute -top-0.5 -right-1 size-2 rounded-full ring-2",
							active ? "ring-background" : "ring-muted"
						)}
					/>
				) : null}
			</span>
			<span
				className={cn(
					"max-w-full truncate px-1 text-[11px] leading-none",
					active ? "text-foreground font-medium" : "text-foreground/75"
				)}
			>
				{label}
				{waiting > 0 ? (
					<span className="sr-only">, {waiting} waiting</span>
				) : null}
			</span>
		</span>
	);
}

/**
 * The staff console's phone bar (below `md`), in place of the sidebar: one
 * slot per main section of the sidebar and More for the rest
 * (config/admin-nav-bar.ts), each with an icon and its name. The section
 * of the open page is lit, sub-pages included. It is the site's phone bar
 * in shape (components/site/bottom-tabs.tsx: the floating pill clear of the
 * home indicator, the nav colour, the quiet look), which the console does
 * not mount; its height is the bottom padding of <main> in
 * app/(admin)/admin/layout.tsx.
 */
export function AdminBottomTabs({ role }: { role: string }) {
	const pathname = usePathname();
	const [moreOpen, setMoreOpen] = useState(false);
	const { data: queues } = useStaffQueues();
	const flags = useFlags();
	const bar = adminBar(role, flags);
	const sheet = moreSheetSections(bar);
	const active = moreOpen
		? null
		: activeAdminSection(pathname, [...bar.tabs, ...bar.more]);
	const moreActive =
		moreOpen || bar.more.some((section) => section.title === active);

	if (bar.tabs.length === 0) {
		return null;
	}

	return (
		<>
			<nav
				aria-label="Staff console"
				className="pointer-events-none fixed inset-x-0 bottom-0 z-20 flex justify-center px-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] md:hidden"
				data-quiet-bar=""
			>
				{/* The nav colour from Settings paints this pill (src/navbar.css). */}
				<div
					className="bg-muted/55 pointer-events-auto relative flex h-14 w-full max-w-md items-center rounded-full px-1.5 shadow-[0_10px_30px_-8px_rgb(0_0_0/0.28)] backdrop-blur-xl backdrop-saturate-150 dark:shadow-[0_12px_32px_-6px_rgb(0_0_0/0.7)]"
					data-navbar-surface="bar"
				>
					{bar.tabs.map((section) => {
						const isActive = section.title === active;
						return (
							<Link
								aria-current={isActive ? "page" : undefined}
								className={ITEM}
								href={sectionHref(section)}
								key={section.title}
							>
								<SlotFace
									active={isActive}
									icon={section.icon}
									label={section.title}
									waiting={waitingIn([section], queues)}
								/>
							</Link>
						);
					})}
					{sheet.length > 0 ? (
						<button
							aria-expanded={moreOpen}
							aria-haspopup="dialog"
							className={ITEM}
							onClick={() => setMoreOpen(true)}
							type="button"
						>
							<SlotFace
								active={moreActive}
								icon={EllipsisIcon}
								label="More"
								waiting={waitingIn(bar.more, queues)}
							/>
						</button>
					) : null}
				</div>
			</nav>
			{sheet.length > 0 ? (
				<AdminMoreSheet
					activeHref={activeAdminHref(pathname)}
					onOpenChange={setMoreOpen}
					open={moreOpen}
					queues={queues}
					sections={sheet}
				/>
			) : null}
		</>
	);
}
