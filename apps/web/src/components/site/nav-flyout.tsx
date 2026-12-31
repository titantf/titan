"use client";

import { cn } from "@hype/ui/lib/utils";
import { ChevronRightIcon } from "lucide-react";
import type { Route } from "next";
import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import {
	type FocusEvent,
	type KeyboardEvent,
	type PointerEvent,
	type ReactNode,
	useCallback,
	useEffect,
	useId,
	useRef,
	useState,
} from "react";
import { createPortal } from "react-dom";

import { preloadChunk } from "@/components/core/lazy-dialog";
import { FOCUS } from "@/components/site/nav-row";
import type { NavChild } from "@/config/nav";
import { useT } from "@/i18n/provider";
import {
	FLYOUT_CLOSE_MS,
	FLYOUT_OPEN_MS,
	isMenuKey,
	rowStep,
} from "./nav-flyout-model";
import type { FlyoutRoot } from "./nav-flyout-panel";

/* The flyout loads when the pointer or the focus first reaches a row, not
   with every page (scripts/webperf/bundle-budget.ts). */
const loadPanel = () => import("./nav-flyout-panel");
const FlyoutPanel = dynamic(() => loadPanel().then((m) => m.FlyoutPanel), {
	ssr: false,
});
const preloadPanel = preloadChunk(loadPanel);

/** How the flyout was opened: a resting pointer, the keyboard, or a tap on
 *  the chevron of the closed rail (which keeps it open until a tap outside). */
type Via = "hover" | "key" | "tap";

/** The one row whose flyout is open: opening another closes it. */
let shown: (() => void) | null = null;

/**
 * A sidebar row with pages under it (titan#893), at any depth of the tree.
 * - A small chevron at the end of the row opens or shuts its pages under it
 *   (it turns from right to down); in the closed rail of a touch screen,
 *   where it sits on the icon, it opens the flyout instead.
 * - While its pages are shut, a pointer resting on the row opens them as a
 *   flyout beside the open rail, and items with pages of their own open
 *   cascading flyouts (nav-flyout-panel.tsx).
 * - Keyboard: ArrowRight opens them (into the open group, or the flyout),
 *   ArrowLeft shuts them, Esc closes every flyout.
 * The flyouts lie outside the rail (portals), as the rail clips what
 * overflows it, and while one is open the rail stays open
 * (`[data-popup-open]`, rail.css).
 */
export function NavFlyout({
	aside,
	children,
	expanded,
	head = true,
	href,
	isOpen,
	items,
	onNavigate,
	onToggle,
	title,
}: {
	/** Shown after a flyout item's title (FlyoutPanel). */
	aside?: (href: string) => ReactNode;
	/** The row's own link. */
	children: ReactNode;
	/** Its pages show under it in the sidebar. */
	expanded: boolean;
	/**
	 * The flyout starts with the row's own page, in bold. Off for a row that
	 * stands for a group with no page of its own (the staff console's).
	 */
	head?: boolean;
	href: Route;
	/** Whether a page is open (FlyoutPanel); the site's own rule by default. */
	isOpen?: (href: string) => boolean;
	/** The pages under the row that this viewer may see. */
	items: NavChild[];
	onNavigate?: () => void;
	onToggle: (expanded: boolean) => void;
	title: string;
}) {
	const t = useT();
	const pathname = usePathname();
	const [via, setVia] = useState<{ focus: boolean; how: Via } | null>(null);
	const open = via !== null;
	const row = useRef<HTMLDivElement>(null);
	const timer = useRef<number | undefined>(undefined);
	const rootId = useId();
	const panelId = useId();

	const close = useCallback(() => {
		window.clearTimeout(timer.current);
		if (shown === close) {
			shown = null;
		}
		setVia(null);
	}, []);
	const show = useCallback(
		(how: Via, focus = false) => {
			window.clearTimeout(timer.current);
			if (shown && shown !== close) {
				shown();
			}
			shown = close;
			setVia({ focus, how });
		},
		[close]
	);
	const later = (run: () => void, ms: number) => {
		window.clearTimeout(timer.current);
		timer.current = window.setTimeout(run, ms);
	};
	const rowLink = () => row.current?.querySelector<HTMLElement>("a") ?? null;
	const inside = useCallback(
		(node: EventTarget | null) =>
			node instanceof Element &&
			Boolean(
				row.current?.contains(node) ||
					node.closest(`[data-flyout-root="${rootId}"]`)
			),
		[rootId]
	);

	// A new page closes it, also one opened from the flyout.
	const at = useRef(pathname);
	useEffect(() => {
		if (at.current !== pathname) {
			at.current = pathname;
			close();
		}
	}, [pathname, close]);

	useEffect(
		() => () => {
			window.clearTimeout(timer.current);
			if (shown === close) {
				shown = null;
			}
		},
		[close]
	);

	// Closes on a tap or click outside it, Esc, a new window size, or the
	// rail's list scrolling under it. The page's own scroll moves neither.
	useEffect(() => {
		if (!open) {
			return;
		}
		const down = (event: globalThis.PointerEvent) => {
			if (!inside(event.target)) {
				close();
			}
		};
		const key = (event: globalThis.KeyboardEvent) => {
			if (event.key === "Escape") {
				close();
			}
		};
		const scroll = (event: Event) => {
			const box = event.target;
			if (box instanceof Element && row.current && box.contains(row.current)) {
				close();
			}
		};
		document.addEventListener("pointerdown", down);
		document.addEventListener("keydown", key);
		document.addEventListener("scroll", scroll, true);
		window.addEventListener("resize", close);
		return () => {
			document.removeEventListener("pointerdown", down);
			document.removeEventListener("keydown", key);
			document.removeEventListener("scroll", scroll, true);
			window.removeEventListener("resize", close);
		};
	}, [open, close, inside]);

	const root: FlyoutRoot = {
		closeAll: () => {
			close();
			rowLink()?.focus();
		},
		go: () => {
			close();
			onNavigate?.();
		},
		id: rootId,
		keep: () => window.clearTimeout(timer.current),
		release: () => {
			if (via?.how === "hover") {
				later(close, FLYOUT_CLOSE_MS);
			}
		},
	};

	const onPointerEnter = (event: PointerEvent) => {
		preloadPanel();
		if (event.pointerType !== "mouse") {
			return;
		}
		if (open) {
			window.clearTimeout(timer.current);
		} else if (!expanded) {
			later(() => show("hover"), FLYOUT_OPEN_MS);
		}
	};
	const onPointerLeave = (event: PointerEvent) => {
		if (event.pointerType !== "mouse") {
			return;
		}
		if (open) {
			root.release();
		} else {
			window.clearTimeout(timer.current);
		}
	};
	const onBlur = (event: FocusEvent) => {
		if (!inside(event.relatedTarget) && via?.how !== "hover") {
			close();
		}
	};
	const onKeyDown = (event: KeyboardEvent) => {
		// Keys from the flyouts reach here through React's tree: not ours.
		if (
			!(event.target instanceof Node && row.current?.contains(event.target))
		) {
			return;
		}
		const step = isMenuKey(event)
			? rowStep(event.key, { expanded, open })
			: null;
		if (step === null) {
			return;
		}
		event.preventDefault();
		if (step === "open") {
			const first = document.querySelector<HTMLElement>(
				`[data-flyout-root="${rootId}"][data-depth="0"] a`
			);
			if (first) {
				first.focus();
			} else {
				show("key", true);
			}
		} else if (step === "first-child") {
			row.current?.nextElementSibling?.querySelector<HTMLElement>("a")?.focus();
		} else if (step === "close") {
			close();
		} else {
			onToggle(false);
		}
	};
	const toggle = () => {
		const line = row.current;
		// The closed rail (a touch screen; a pointer opens it on the way here)
		// has no room for the pages under the row: they open as the flyout.
		const railShut =
			line !== null &&
			getComputedStyle(line).getPropertyValue("--rail-open").trim() === "0";
		if (railShut) {
			if (open && via?.how !== "hover") {
				close();
			} else {
				show("tap");
			}
			return;
		}
		close();
		onToggle(!expanded);
	};

	return (
		// biome-ignore lint/a11y/noStaticElementInteractions: the focus, keys and pointer come from the row's link and chevron inside; the box only watches them
		// biome-ignore lint/a11y/noNoninteractiveElementInteractions: the focus, keys and pointer come from the row's link and chevron inside; the box only watches them
		<div
			className="relative w-fit max-w-full"
			data-popup-open={open || undefined}
			onBlur={onBlur}
			onFocus={preloadPanel}
			onKeyDown={onKeyDown}
			onPointerEnter={onPointerEnter}
			onPointerLeave={onPointerLeave}
			onPointerMove={(event) => {
				if (open && event.pointerType === "mouse") {
					window.clearTimeout(timer.current);
				}
			}}
			ref={row}
		>
			{children}
			{/* Not a tab stop: ArrowRight and ArrowLeft open and shut it from
			    the row's link. */}
			<button
				aria-expanded={expanded}
				aria-label={t("{title} pages", { title })}
				className={cn("rail-chevron", FOCUS)}
				onClick={toggle}
				tabIndex={-1}
				type="button"
			>
				<ChevronRightIcon
					aria-hidden="true"
					className={cn(
						"size-4 transition-transform duration-200",
						expanded && "rotate-90"
					)}
					strokeWidth={2}
				/>
			</button>
			{open && row.current
				? createPortal(
						<FlyoutPanel
							anchor={row.current}
							aside={aside}
							depth={0}
							focusFirst={via.focus}
							head={head ? { href, title } : undefined}
							id={panelId}
							isOpen={isOpen}
							items={items}
							label={t("{title} pages", { title })}
							onBack={root.closeAll}
							parent={null}
							root={root}
						/>,
						document.body
					)
				: null}
		</div>
	);
}
