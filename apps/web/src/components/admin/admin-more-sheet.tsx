"use client";

import type { StaffQueues } from "@hype/contracts/staff-queues";
import {
	Dialog,
	DialogContent,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { cn } from "@hype/ui/lib/utils";
import { ArrowLeftIcon } from "lucide-react";
import Link from "next/link";

import type { AdminNavGroup } from "@/config/admin-nav";

/** A page row: the sidebar's row, as tall as a thumb needs (44px). */
const ROW =
	"flex min-h-11 items-center gap-3 rounded-lg px-3 text-[15px] text-foreground/80 tracking-[-0.01em] outline-none hover:bg-foreground/[0.04] hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring active:bg-foreground/[0.06]";

/**
 * The phone bar's More sheet (a drawer from the bottom on a phone, like
 * every dialog): the sections without a slot in the bar, then the other
 * pages of the bar's sections, in the sidebar's words and order, with the
 * same waiting counts.
 */
export function AdminMoreSheet({
	activeHref,
	onOpenChange,
	open,
	queues,
	sections,
}: {
	activeHref: string | null;
	onOpenChange: (open: boolean) => void;
	open: boolean;
	queues: StaffQueues | undefined;
	sections: AdminNavGroup[];
}) {
	const close = () => onOpenChange(false);
	return (
		<Dialog onOpenChange={onOpenChange} open={open}>
			<DialogContent className="gap-0 px-2 sm:max-w-sm">
				<DialogHeader className="px-3 pb-2">
					<DialogTitle>More</DialogTitle>
				</DialogHeader>
				<nav aria-label="More staff pages" className="grid gap-2">
					{sections.map((section) => (
						<section key={section.title}>
							<h3 className="text-foreground/45 flex h-8 items-center px-3 text-[13px]">
								{section.title}
							</h3>
							<ul className="grid">
								{section.items.map((item) => {
									const waiting = item.queue ? (queues?.[item.queue] ?? 0) : 0;
									const active = item.href === activeHref;
									return (
										<li key={item.href}>
											<Link
												aria-current={active ? "page" : undefined}
												className={cn(
													ROW,
													active &&
														"bg-foreground/[0.07] text-foreground font-medium"
												)}
												href={item.href}
												onClick={close}
											>
												<item.icon
													aria-hidden="true"
													className="text-foreground/55 size-4 shrink-0"
												/>
												<span className="min-w-0 flex-1 truncate">
													{item.title}
												</span>
												{waiting > 0 ? (
													<span className="text-warning text-[13px] font-semibold tabular-nums">
														<span className="sr-only">Waiting: </span>
														{waiting > 99 ? "99+" : String(waiting)}
													</span>
												) : null}
											</Link>
										</li>
									);
								})}
							</ul>
						</section>
					))}
				</nav>
				<Link
					className={cn(ROW, "text-foreground/55 mt-2")}
					href="/"
					onClick={close}
				>
					<ArrowLeftIcon aria-hidden="true" className="size-4 shrink-0" />
					<span>Back to titan.tf</span>
				</Link>
			</DialogContent>
		</Dialog>
	);
}
