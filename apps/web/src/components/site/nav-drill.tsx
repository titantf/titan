"use client";

import { cn } from "@hype/ui/lib/utils";
import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import type { Route } from "next";
import { type ReactNode, useEffect, useRef } from "react";

import { FOCUS } from "@/components/site/nav-row";
import { isOpenHref, type NavChild } from "@/config/nav";

import { IntentLink } from "./intent-link";
import { openTrail } from "./nav-flyout-model";
import { NavMark } from "./nav-mark";
import { useOpenQuery } from "./open-query";
import { OutsideMark } from "./outside-mark";

/** One step into the phone drawer's menu: a page and the pages under it. */
export interface DrillLevel {
	/** Off for a submenu: a title over its pages, with no page of its own. */
	head?: boolean;
	href: Route;
	items: NavChild[];
	title: string;
}

/** The chevron at the end of a drawer row that steps into its pages. */
export function DrillButton({
	onClick,
	title,
}: {
	onClick: () => void;
	title: string;
}) {
	return (
		<button
			aria-label={`${title} pages`}
			className={cn(
				"absolute inset-y-0 right-1 my-auto grid size-10 place-items-center rounded-full text-muted-foreground transition-colors hover:text-foreground",
				FOCUS
			)}
			onClick={onClick}
			type="button"
		>
			<ChevronRightIcon
				aria-hidden="true"
				className="size-5"
				strokeWidth={1.8}
			/>
		</button>
	);
}

/** A drawer row that is only a way in: a submenu has no page of its own. */
export function DrillRow({
	children,
	className,
	onClick,
	title,
}: {
	children: ReactNode;
	className: string;
	onClick: () => void;
	title: string;
}) {
	return (
		<button
			aria-label={`${title} pages`}
			className={cn(className, "w-full text-left")}
			onClick={onClick}
			type="button"
		>
			{children}
			<ChevronRightIcon
				aria-hidden="true"
				className="mr-1 ml-auto size-5 shrink-0 text-muted-foreground"
				strokeWidth={1.8}
			/>
		</button>
	);
}

/**
 * The phone drawer one step in (titan#893): a Back row, the page itself,
 * then its pages, each with pages of its own stepping in again, to any
 * depth. It replaces the list in the same bottom drawer, as nested pop-ups
 * do not fit a phone.
 */
export function DrillStep({
	level,
	onBack,
	onDrill,
	onNavigate,
	pathname,
}: {
	level: DrillLevel;
	onBack: () => void;
	onDrill: (level: DrillLevel) => void;
	onNavigate?: () => void;
	pathname: string;
}) {
	const back = useRef<HTMLButtonElement>(null);
	const search = useOpenQuery();
	const trail = openTrail(level.items, (href) =>
		isOpenHref(pathname, search, href)
	);

	// Each step starts at its top, with the focus on Back.
	useEffect(() => {
		const row = back.current;
		if (level.href && row) {
			row.focus({ preventScroll: true });
			row.scrollIntoView({ block: "nearest" });
		}
	}, [level.href]);

	return (
		<div className="nav-drill-in" key={level.href}>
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
			{level.head === false ? (
				<p className="truncate p-3 font-bold text-[19px] leading-6">
					{level.title}
				</p>
			) : (
				<IntentLink
					aria-current={pathname === level.href ? "page" : undefined}
					className={cn(
						"flex items-center rounded-full p-3 font-bold text-[19px] leading-6 transition-colors hover:bg-muted",
						FOCUS,
						pathname === level.href && "bg-muted"
					)}
					href={level.href}
					onClick={onNavigate}
				>
					<span className="truncate">{level.title}</span>
				</IntentLink>
			)}
			<ul className="mt-0.5 space-y-px">
				{level.items.map((item) => {
					const pages = item.pages ?? [];
					const lit = trail[0] === item.href;
					return (
						<li className="relative" key={item.href}>
							<IntentLink
								aria-current={trail.at(-1) === item.href ? "page" : undefined}
								className={cn(
									"flex items-center rounded-full px-3 py-2.5 text-[17px] leading-6 transition-colors hover:bg-muted",
									FOCUS,
									pages.length > 0 && "pr-14",
									lit
										? "bg-muted font-semibold text-foreground"
										: "text-muted-foreground"
								)}
								href={item.href}
								onClick={onNavigate}
							>
								<span className="truncate">{item.title}</span>
								<NavMark className="ml-2" page={item} />
								<OutsideMark className="ml-auto" href={item.href} />
							</IntentLink>
							{pages.length > 0 ? (
								<DrillButton
									onClick={() =>
										onDrill({
											href: item.href,
											items: pages,
											title: item.title,
										})
									}
									title={item.title}
								/>
							) : null}
						</li>
					);
				})}
			</ul>
		</div>
	);
}
