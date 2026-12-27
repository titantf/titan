"use client";

import { cn } from "@hype/ui/lib/utils";
import type { Route } from "next";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import {
	type MouseEvent,
	type ReactNode,
	type RefObject,
	Suspense,
	useEffect,
	useRef,
} from "react";

import { NewBadge } from "./new-badge";

export interface SubNavItem {
	/**
	 * The lit tab, when the page knows it better than the URL does (a tab
	 * switched in place, another guild's HQ). Leave it out to follow the URL.
	 */
	active?: boolean;
	/** Exact match only (for index routes). */
	exact?: boolean;
	/**
	 * A path, or a path with a query for a tab inside a page
	 * (`/page?period=week`): that tab is current while the URL has
	 * those params, and the page's plain tab is not.
	 */
	href: string;
	/**
	 * Switches in place on a plain click (no page load); a modified click
	 * still opens the link itself, so every tab keeps its own address.
	 */
	onSelect?: () => void;
	/** This link drops the carried search params (they mean nothing there). */
	plain?: boolean;
	/** The tab's name; may carry a small count after it (`SubNavCount`). */
	title: ReactNode;
}

interface SubNavProps {
	className?: string;
	items: SubNavItem[];
	/** Search params carried over to every link (e.g. the MvM dataset). */
	keepQuery?: string[];
	/** The nav landmark's name for screen readers. */
	label?: string;
	/** False: loads no tab ahead (a bar that is only a picture). */
	prefetch?: false;
	/** False: switching tabs keeps the scroll position (no jump to the top). */
	scroll?: boolean;
}

type Params = Pick<URLSearchParams, "get">;

/**
 * A bar wider than its box scrolls sideways (phones): the lit tab is
 * scrolled into view on load (sideways only; the page itself never moves).
 * Its edges fade while more tabs wait past them through the shared scroll
 * fade (#1120, packages/ui/src/styles/scroll-fade.css). The observer hands
 * over both places after the browser's own layout: asked for here, on a page
 * that still draws, they made it lay out everything one more time (#1459).
 */
function useLitTabInView(ref: RefObject<HTMLElement | null>, active: string) {
	useEffect(() => {
		const el = ref.current;
		const lit = active && el?.querySelector('[aria-current="page"]');
		if (!(el && lit) || typeof IntersectionObserver === "undefined") {
			return;
		}
		const observer = new IntersectionObserver(
			([seen]) => {
				observer.disconnect();
				const box = seen?.rootBounds;
				const tab = seen?.boundingClientRect;
				if (box && tab && (tab.left < box.left || tab.right > box.right)) {
					el.scrollLeft += tab.left - box.left - (box.width - tab.width) / 2;
				}
			},
			{ root: el }
		);
		observer.observe(lit);
		return () => observer.disconnect();
	}, [ref, active]);
}

const NO_PARAMS: Params = new URLSearchParams();

const splitHref = (href: string) => {
	const at = href.indexOf("?");
	return at < 0
		? { path: href, query: null }
		: {
				path: href.slice(0, at),
				query: new URLSearchParams(href.slice(at + 1)),
			};
};

/** A plain click switches in place; a modified click opens the link itself. */
const isPlainClick = (event: MouseEvent) =>
	event.button === 0 &&
	!(event.metaKey || event.ctrlKey || event.shiftKey || event.altKey);

/**
 * The one sub-navigation of the site: tabs between the sibling pages of a
 * feature (or the URL tabs of one page), the active tab underlined by a bar
 * of the accent colour. Every section uses this, never its own tab row.
 * It reads the search params only when a tab or `keepQuery` needs them, so
 * a static page needs no Suspense boundary for it.
 */
export function SubNav(props: SubNavProps) {
	const needsQuery =
		(props.keepQuery?.length ?? 0) > 0 ||
		props.items.some(
			(item) => item.active === undefined && item.href.includes("?")
		);
	if (!needsQuery) {
		return <SubNavBar {...props} params={NO_PARAMS} />;
	}
	return (
		<Suspense fallback={<SubNavBar {...props} params={NO_PARAMS} />}>
			<SubNavWithQuery {...props} />
		</Suspense>
	);
}

function SubNavWithQuery(props: SubNavProps) {
	const params = useSearchParams();
	return <SubNavBar {...props} params={params} />;
}

function SubNavBar({
	items,
	keepQuery = [],
	scroll = true,
	label = "Section",
	className,
	params,
	prefetch,
}: SubNavProps & { params: Params }) {
	const pathname = usePathname();
	const navRef = useRef<HTMLElement>(null);
	const onPath = (item: SubNavItem, path: string) =>
		item.exact
			? pathname === path
			: pathname === path || pathname.startsWith(`${path}/`);
	// A tab inside a page (href with a query) that the URL is on.
	const queryTab = items.find((item) => {
		const { path, query } = splitHref(item.href);
		return (
			query !== null &&
			pathname === path &&
			[...query].every(([key, value]) => params.get(key) === value)
		);
	});
	const isActive = (item: SubNavItem) => {
		if (item.active !== undefined) {
			return item.active;
		}
		if (queryTab) {
			return item === queryTab;
		}
		const { path, query } = splitHref(item.href);
		return query === null && onPath(item, path);
	};
	useLitTabInView(navRef, items.find(isActive)?.href ?? "");
	const carried = new URLSearchParams();
	for (const key of keepQuery) {
		const v = params.get(key);
		if (v) {
			carried.set(key, v);
		}
	}
	const qs = carried.toString();
	const hrefOf = (item: SubNavItem) => {
		if (!qs || item.plain) {
			return item.href;
		}
		return `${item.href}${item.href.includes("?") ? "&" : "?"}${qs}`;
	};
	return (
		<nav
			aria-label={label}
			className={cn(
				// The tabs' own padding hangs outside: the first name starts on the
				// page's left edge, like the heading and the cards (#1760).
				"-mx-2 mb-6 flex gap-1 overflow-x-auto text-sm",
				className
			)}
			ref={navRef}
		>
			{items.map((item) => {
				const active = isActive(item);
				return (
					<Link
						aria-current={active ? "page" : undefined}
						className={cn(
							// The focus ring is drawn inside the tab: the bar scrolls
							// sideways and cuts off all that is outside it.
							"relative inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-2 py-2 text-muted-foreground -outline-offset-2 transition-colors after:absolute after:inset-x-2 after:bottom-0 after:h-0.5 after:rounded-full hover:text-foreground focus-visible:outline-2",
							active && "font-medium text-foreground after:bg-brand"
						)}
						href={hrefOf(item) as Route}
						key={item.href}
						onClick={
							item.onSelect
								? (event) => {
										if (isPlainClick(event)) {
											event.preventDefault();
											item.onSelect?.();
										}
									}
								: undefined
						}
						// A tab that switches in place never opens its page: loading that
						// ahead built the whole profile once per tab (#1459).
						prefetch={item.onSelect ? false : prefetch}
						scroll={scroll}
					>
						{item.title}
						{/* The tab leads to something new (#2914). */}
						<NewBadge href={item.href} />
					</Link>
				);
			})}
		</nav>
	);
}

/** A small count after a tab's name (open offers, received offers). */
export function SubNavCount({ value }: { value: ReactNode }) {
	return (
		<span className="rounded-full bg-foreground/10 px-1.5 text-foreground text-xs tabular-nums">
			{value}
		</span>
	);
}
