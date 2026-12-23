"use client";

import type { StaffQueues } from "@hype/contracts/staff-queues";
import { Button } from "@hype/ui/components/button";
import { Sidebar } from "@hype/ui/components/sidebar/panel";
import { useSidebar } from "@hype/ui/components/sidebar/provider";
import { cn } from "@hype/ui/lib/utils";
import { ArrowLeftIcon, ChevronLeftIcon, XIcon } from "lucide-react";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { IntentLink } from "@/components/site/intent-link";
import { LogoMark } from "@/components/site/logo";
import { DrillButton } from "@/components/site/nav-drill";
import { FOCUS, RowIcon, rowClass } from "@/components/site/nav-row";
import type { AdminNavGroup } from "@/config/admin-nav";
import { sectionHref } from "@/config/admin-nav-bar";

const shown = (count: number) => (count > 99 ? "99+" : String(count));

/** Work waiting in a section or on a page. */
function waitingOn(
	items: AdminNavGroup["items"],
	queues: StaffQueues | undefined
): number {
	return items.reduce(
		(sum, item) => sum + (item.queue ? (queues?.[item.queue] ?? 0) : 0),
		0
	);
}

/**
 * One section stepped into, as the site drawer's steps (nav-drill.tsx): Back,
 * the section's name, then its pages with the work waiting on each.
 */
function SectionStep({
	activeHref,
	group,
	onBack,
	onNavigate,
	queues,
}: {
	activeHref: string | null;
	group: AdminNavGroup;
	onBack: () => void;
	onNavigate: () => void;
	queues: StaffQueues | undefined;
}) {
	const back = useRef<HTMLButtonElement>(null);
	useEffect(() => {
		back.current?.focus({ preventScroll: true });
	}, []);
	return (
		<div className="nav-drill-in">
			<button
				className={cn(
					"flex w-full items-center gap-4 rounded-full p-3 text-left text-[17px] text-muted-foreground leading-6 transition-colors hover:bg-muted",
					FOCUS
				)}
				onClick={onBack}
				ref={back}
				type="button"
			>
				<ChevronLeftIcon
					aria-hidden="true"
					className="size-6 shrink-0"
					strokeWidth={1.8}
				/>
				<span className="truncate">Back</span>
			</button>
			<p className="p-3 font-bold text-[19px] leading-6">{group.title}</p>
			<ul className="mt-0.5 space-y-px">
				{group.items.map((item) => {
					const current = item.href === activeHref;
					const waiting = waitingOn([item], queues);
					return (
						<li key={item.href}>
							<IntentLink
								aria-current={current ? "page" : undefined}
								className={cn(
									"flex items-center gap-3 rounded-full px-3 py-2.5 text-[17px] leading-6 transition-colors hover:bg-muted",
									FOCUS,
									current
										? "bg-muted font-semibold text-foreground"
										: "text-muted-foreground"
								)}
								href={item.href}
								onClick={onNavigate}
							>
								<span className="min-w-0 flex-1 truncate">{item.title}</span>
								{waiting > 0 ? (
									<span className="shrink-0 font-semibold text-[15px] text-brand-text tabular-nums">
										{shown(waiting)}
										<span className="sr-only"> waiting</span>
									</span>
								) : null}
							</IntentLink>
						</li>
					);
				})}
			</ul>
		</div>
	);
}

/**
 * The staff console on a phone: the site's phone drawer (app-sidebar.tsx),
 * the same sheet with the logo row and its close button, opened by the last
 * slot of the console's bottom bar. Each section is a row that opens its
 * first page, with a chevron that steps into its pages, as the site's rows
 * do; "Back to titan.tf" sits right under Support. It closes on every page
 * change.
 */
export function AdminDrawer({
	activeHref,
	groups,
	name,
	queues,
}: {
	activeHref: string | null;
	groups: AdminNavGroup[];
	/** "Owner Console": `consoleName` of the staff member's role. */
	name: string;
	queues: StaffQueues | undefined;
}) {
	const pathname = usePathname();
	const { setOpenMobile } = useSidebar();
	const [step, setStep] = useState<string | null>(null);
	const close = () => setOpenMobile(false);
	const drawerPath = useRef(pathname);
	useEffect(() => {
		if (drawerPath.current !== pathname) {
			drawerPath.current = pathname;
			setStep(null);
			setOpenMobile(false);
		}
	}, [pathname, setOpenMobile]);
	const open = groups.find((group) => group.title === step);

	return (
		<Sidebar collapsible="offcanvas" side="right">
			<div className="flex h-14 shrink-0 items-center justify-between gap-2 border-sidebar-border border-b pr-2 pl-4">
				<IntentLink
					aria-label={name}
					className="flex min-w-0 items-center gap-2.5"
					href="/admin"
					onClick={close}
				>
					<LogoMark className="size-9 shrink-0" small />
					<span aria-hidden="true" className="grid min-w-0 gap-1">
						<span className="font-black font-display text-[1.25rem] text-foreground uppercase leading-none">
							Titan
						</span>
						<span className="truncate font-bold font-display text-[11px] text-muted-foreground uppercase leading-none tracking-[0.1em]">
							{name}
						</span>
					</span>
				</IntentLink>
				<Button
					aria-label="Close menu"
					onClick={close}
					size="icon"
					variant="ghost"
				>
					<XIcon />
				</Button>
			</div>
			<div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 pt-2 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
				<nav aria-label="Staff pages" className="flex flex-col">
					{open ? (
						<SectionStep
							activeHref={activeHref}
							group={open}
							key={open.title}
							onBack={() => setStep(null)}
							onNavigate={close}
							queues={queues}
						/>
					) : (
						<ul className="space-y-0.5">
							{groups.map((group) => {
								const inGroup = group.items.some(
									(item) => item.href === activeHref
								);
								const pages = group.items.length > 1;
								const waiting = waitingOn(group.items, queues);
								return (
									<li className="relative" key={group.title}>
										<IntentLink
											aria-current={!pages && inGroup ? "page" : undefined}
											className={cn(
												rowClass("drawer"),
												inGroup && "bg-muted font-bold",
												pages && "pr-14"
											)}
											href={sectionHref(group)}
											onClick={close}
											title={
												waiting > 0
													? `${group.title}: ${waiting} waiting`
													: group.title
											}
										>
											<RowIcon
												active={inGroup}
												badge={waiting}
												icon={group.icon}
											/>
											<span className="truncate">{group.title}</span>
										</IntentLink>
										{pages ? (
											<DrillButton
												onClick={() => setStep(group.title)}
												title={group.title}
											/>
										) : null}
									</li>
								);
							})}
							<li>
								<IntentLink
									className={rowClass("drawer")}
									href="/"
									onClick={close}
								>
									<RowIcon active={false} icon={ArrowLeftIcon} />
									<span className="truncate">Back to titan.tf</span>
								</IntentLink>
							</li>
						</ul>
					)}
				</nav>
			</div>
		</Sidebar>
	);
}
