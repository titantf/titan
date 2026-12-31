"use client";

import { cn } from "@hype/ui/lib/utils";
import { ChevronRightIcon } from "lucide-react";
import type { Route } from "next";
import { usePathname } from "next/navigation";
import {
	type KeyboardEvent,
	type MouseEvent,
	type PointerEvent,
	type ReactNode,
	useEffect,
	useId,
	useLayoutEffect,
	useRef,
	useState,
} from "react";
import { createPortal } from "react-dom";

import { isOpenHref, type NavChild } from "@/config/nav";
import { useT } from "@/i18n/provider";
import { RAIL_DEFAULT } from "@/lib/rail-width";

import { IntentLink } from "./intent-link";
import {
	FLYOUT_GAP,
	FLYOUT_OPEN_MS,
	FLYOUT_SAFE_MS,
	flyoutLeft,
	flyoutStep,
	flyoutTop,
	inSafePath,
	isMenuKey,
	openTrail,
	type Point,
	subFlyoutLeft,
} from "./nav-flyout-model";
import { useOpenQuery } from "./open-query";
import { OutsideMark } from "./outside-mark";

/** What every flyout of one sidebar row shares (nav-flyout.tsx). */
export interface FlyoutRoot {
	/** Close every flyout of the row and go back to the row's link. */
	closeAll: () => void;
	/** A link in a flyout was followed. */
	go: () => void;
	/** Marks each of the row's flyouts, so a tap in any of them is inside. */
	id: string;
	/** The pointer is over a flyout: keep them open. */
	keep: () => void;
	/** The pointer left a flyout: close them soon, if the pointer opened them. */
	release: () => void;
}

const ITEM =
	"flex items-center gap-2 rounded-md px-2.5 py-1.5 text-sm outline-none transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:bg-accent focus-visible:text-accent-foreground";

/** The panel's padding (`p-1`): a sub-flyout's first link sits level with
 *  the item it comes out of. */
const PAD = 4;

/** Beside the open rail (the first flyout) or beside its parent flyout. */
function place(
	box: HTMLElement,
	anchor: HTMLElement,
	parent: HTMLElement | null
) {
	const rect = anchor.getBoundingClientRect();
	let left = rect.right + FLYOUT_GAP;
	if (parent) {
		left = subFlyoutLeft(
			parent.getBoundingClientRect(),
			box.offsetWidth,
			window.innerWidth
		);
	} else {
		const rail = anchor.closest<HTMLElement>(".rail");
		if (rail) {
			const style = getComputedStyle(rail);
			left = flyoutLeft({
				openWidth:
					Number.parseFloat(style.getPropertyValue("--rail-open-width")) ||
					RAIL_DEFAULT,
				pad: Number.parseFloat(style.paddingLeft) || 0,
				quietRight: document.documentElement.hasAttribute("data-quiet")
					? rail.getBoundingClientRect().right
					: undefined,
				railLeft: rail.getBoundingClientRect().left,
			});
		}
	}
	const top = parent ? rect.top - PAD : rect.top;
	box.style.left = `${left}px`;
	box.style.top = `${flyoutTop(top, box.offsetHeight, window.innerHeight)}px`;
}

interface Sub {
	/** The item whose pages it shows. */
	at: number;
	el: HTMLElement;
	/** Opened from the keyboard: its first link takes the focus. */
	focus: boolean;
	parent: HTMLElement;
}

/**
 * One flyout of a sidebar row (titan#893): the row's pages, or a page's own
 * pages beside the flyout it comes out of, to any depth. An item with pages
 * shows a chevron and opens its own flyout when the pointer rests on it, on
 * ArrowRight, or on a first tap on a touch screen. On the way to an open
 * sub-flyout the pointer may cross other items (the safe path): they wait
 * instead of closing it. ArrowLeft closes this level, Esc closes them all.
 */
export function FlyoutPanel({
	anchor,
	aside,
	depth,
	focusFirst,
	head,
	id,
	isOpen,
	items,
	label,
	onBack,
	onEnter,
	parent,
	root,
}: {
	/** The row (first flyout) or the item it comes out of. */
	anchor: HTMLElement;
	/** Shown after an item's title (the staff console's waiting counts). */
	aside?: (href: string) => ReactNode;
	depth: number;
	focusFirst: boolean;
	/** The section's own page, first and bold (the first flyout only). */
	head?: { href: Route; title: string };
	id: string;
	/** Whether a page is open; the site's own rule (isOpenHref) by default. */
	isOpen?: (href: string) => boolean;
	items: NavChild[];
	label: string;
	onBack: () => void;
	/** The pointer reached it: the parent's pending switch is called off. */
	onEnter?: () => void;
	/** The flyout it comes out of, if any. */
	parent: HTMLElement | null;
	root: FlyoutRoot;
}) {
	const t = useT();
	const pathname = usePathname();
	const search = useOpenQuery();
	const box = useRef<HTMLDivElement>(null);
	const [sub, setSub] = useState<Sub | null>(null);
	const timer = useRef<number | undefined>(undefined);
	/** Where the pointer was at its last move, for the safe path. */
	const last = useRef<Point | null>(null);
	/** The last press came from a touch screen or pen (no hover there). */
	const touch = useRef<boolean>(false);
	const subId = useId();
	const trail = openTrail(
		items,
		isOpen ?? ((href) => isOpenHref(pathname, search, href))
	);

	useLayoutEffect(() => {
		const el = box.current;
		if (!el) {
			return;
		}
		place(el, anchor, parent);
		if (focusFirst) {
			el.querySelector<HTMLElement>("a")?.focus();
		}
	}, [anchor, parent, focusFirst]);

	useEffect(() => () => window.clearTimeout(timer.current), []);

	const linkAt = (at: number) =>
		box.current?.querySelector<HTMLElement>(`a[data-i="${at}"]`) ?? null;
	const hasPages = (at: number) => (items[at]?.pages?.length ?? 0) > 0;

	/** Open item `at`'s own flyout, or close the open one (null). */
	const show = (at: number | null, focus = false) => {
		window.clearTimeout(timer.current);
		const el = at === null ? null : linkAt(at);
		const self = box.current;
		setSub(
			at !== null && el && self && hasPages(at)
				? { at, el, focus, parent: self }
				: null
		);
	};

	/** The pointer is on item `at`: it takes over after a rest, or after a
	 *  longer one while the pointer heads into the open sub-flyout. */
	const aim = (at: number, event: PointerEvent) => {
		if (event.pointerType !== "mouse") {
			return;
		}
		window.clearTimeout(timer.current);
		if (sub?.at === at) {
			return;
		}
		const open = sub
			? document.querySelector<HTMLElement>(
					`[data-flyout-root="${root.id}"][data-depth="${depth + 1}"]`
				)
			: null;
		const from = last.current;
		const heading =
			open && from
				? inSafePath(
						from,
						{ x: event.clientX, y: event.clientY },
						open.getBoundingClientRect()
					)
				: false;
		timer.current = window.setTimeout(
			() => show(at),
			heading ? FLYOUT_SAFE_MS : FLYOUT_OPEN_MS
		);
	};

	const onKeyDown = (event: KeyboardEvent) => {
		const self = box.current;
		if (
			!(
				self &&
				isMenuKey(event) &&
				event.target instanceof Node &&
				self.contains(event.target)
			)
		) {
			return;
		}
		const links = [...self.querySelectorAll<HTMLElement>("a")];
		const index = links.indexOf(document.activeElement as HTMLElement);
		const at = Number(links[index]?.dataset.i ?? -1);
		const step = flyoutStep(
			event.key,
			index,
			links.length,
			at >= 0 && hasPages(at)
		);
		if (step === null) {
			return;
		}
		event.preventDefault();
		event.stopPropagation();
		if (step === "close-all") {
			root.closeAll();
		} else if (step === "back") {
			onBack();
		} else if (step === "open") {
			show(at, true);
		} else {
			if (sub) {
				show(null);
			}
			links[step]?.focus();
		}
	};

	const follow = (at: number) => (event: MouseEvent) => {
		// A touch screen has no hover: the first tap on an item with pages
		// opens them, the next one opens the page.
		if (touch.current && hasPages(at) && sub?.at !== at) {
			event.preventDefault();
			show(at);
			return;
		}
		root.go();
	};
	const press = (event: PointerEvent) => {
		touch.current = event.pointerType !== "mouse";
	};

	const open = sub ? items[sub.at] : undefined;
	return (
		// biome-ignore lint/a11y/useSemanticElements: a group of links, not a form
		// biome-ignore lint/a11y/noNoninteractiveElementInteractions: the keys come from the links inside; the pointer only keeps it open
		<div
			aria-label={label}
			className="rail-flyout fixed z-50 flex max-h-[calc(100dvh-1rem)] w-60 flex-col rounded-lg bg-popover text-popover-foreground shadow-md"
			data-depth={depth}
			data-flyout-root={root.id}
			id={id}
			onKeyDown={onKeyDown}
			onPointerDown={press}
			onPointerEnter={(event) => {
				if (event.pointerType === "mouse") {
					root.keep();
					onEnter?.();
				}
			}}
			onPointerLeave={(event) => {
				if (event.pointerType === "mouse") {
					root.release();
				}
			}}
			onPointerMove={(event) => {
				if (event.pointerType === "mouse") {
					root.keep();
					last.current = { x: event.clientX, y: event.clientY };
				}
			}}
			ref={box}
			role="group"
		>
			{/* The list scrolls inside the panel: `.rail-flyout` runs its open
			    animation on the panel, which would drop the shared scroll fade
			    (#1120) if the panel scrolled itself. */}
			<div className="flex min-h-0 flex-col overflow-y-auto overscroll-contain p-1">
				{head ? (
					<IntentLink
						aria-current={pathname === head.href ? "page" : undefined}
						className={cn(ITEM, "font-bold")}
						href={head.href}
						onClick={root.go}
					>
						{head.title}
					</IntentLink>
				) : null}
				<ul className={head ? "mt-1" : undefined}>
					{items.map((item, at) => {
						const pages = hasPages(at);
						const showing = sub?.at === at;
						return (
							<li key={item.href}>
								<IntentLink
									aria-controls={showing ? subId : undefined}
									aria-current={trail.at(-1) === item.href ? "page" : undefined}
									aria-expanded={pages ? showing : undefined}
									className={cn(
										ITEM,
										trail[0] === item.href
											? "font-semibold text-foreground"
											: "text-muted-foreground",
										showing && "bg-accent text-accent-foreground"
									)}
									data-i={at}
									href={item.href}
									onClick={follow(at)}
									onPointerEnter={(event) => aim(at, event)}
									onPointerMove={(event) => aim(at, event)}
								>
									<span className="min-w-0 flex-1 truncate">{item.title}</span>
									{aside?.(item.href)}
									<OutsideMark href={item.href} />
									{pages ? (
										<ChevronRightIcon
											aria-hidden="true"
											className="size-4 shrink-0 text-muted-foreground"
											strokeWidth={2}
										/>
									) : null}
								</IntentLink>
							</li>
						);
					})}
				</ul>
			</div>
			{sub && open
				? createPortal(
						<FlyoutPanel
							anchor={sub.el}
							aside={aside}
							depth={depth + 1}
							focusFirst={sub.focus}
							id={subId}
							isOpen={isOpen}
							items={open.pages ?? []}
							key={sub.at}
							label={t("{title} pages", { title: open.title })}
							onBack={() => {
								const { at } = sub;
								show(null);
								linkAt(at)?.focus();
							}}
							onEnter={() => window.clearTimeout(timer.current)}
							parent={sub.parent}
							root={root}
						/>,
						document.body
					)
				: null}
		</div>
	);
}
