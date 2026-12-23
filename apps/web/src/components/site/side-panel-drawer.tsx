"use client";

import { BottomSheet, SheetBody } from "@hype/ui/components/bottom-sheet";
import { cn } from "@hype/ui/lib/utils";
import { PanelBottomOpenIcon } from "lucide-react";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import {
	type MouseEvent,
	type ReactNode,
	useCallback,
	useEffect,
	useRef,
	useState,
} from "react";

import { drawerLinkHref } from "./side-panel-link";

/** The history entry the open drawer adds, so Back closes it. */
const STATE_KEY = "titanSidePanel";

const isOurs = (state: unknown) =>
	typeof state === "object" && state !== null && STATE_KEY in state;

/**
 * A page's right panel where it has no column (#760, #1383): a round button
 * that floats in the bottom right corner, just above the phone's bar, and
 * opens the whole panel (`children`, the same blocks the
 * desktop column shows) in a bottom drawer: half the screen, the panel
 * scrolls inside, Back closes the drawer instead of leaving the page. A link
 * tapped in the drawer replaces the drawer's history entry, so Back from that
 * page comes straight back here. Hide the button where the column shows
 * (`className`, e.g. `xl:hidden`); the quiet look has no column, so the
 * button shows there on every width. The other things that float in that
 * corner (back to top, the announcement pill, the popped-out chat) make room
 * for it (corner.css), and it stands left of the plus button. `onClose`: the drawer
 * closed.
 */
export function SidePanelDrawer({
	children,
	className,
	onClose,
}: {
	children: ReactNode;
	className?: string;
	onClose?: () => void;
}) {
	const router = useRouter();
	const [open, setOpen] = useState(false);
	const pushed = useRef<boolean>(false);
	const onCloseRef = useRef(onClose);
	onCloseRef.current = onClose;

	const closed = useCallback(() => {
		setOpen(false);
		onCloseRef.current?.();
	}, []);
	const show = () => {
		if (open) {
			return;
		}
		window.history.pushState({ [STATE_KEY]: true }, "");
		pushed.current = true;
		setOpen(true);
	};
	const hide = useCallback(() => {
		closed();
		if (pushed.current && isOurs(window.history.state)) {
			pushed.current = false;
			window.history.back();
		}
	}, [closed]);

	useEffect(() => {
		if (!open) {
			return;
		}
		const onPop = () => {
			pushed.current = false;
			closed();
		};
		window.addEventListener("popstate", onPop);
		return () => window.removeEventListener("popstate", onPop);
	}, [open, closed]);

	const followLink = (event: MouseEvent<HTMLDivElement>) => {
		if (event.defaultPrevented || !(event.target instanceof Element)) {
			return;
		}
		const link = event.target.closest("a[href]");
		if (!(link instanceof HTMLAnchorElement)) {
			return;
		}
		const href = drawerLinkHref(
			{
				download: link.hasAttribute("download"),
				href: link.href,
				target: link.target,
			},
			window.location,
			{
				button: event.button,
				modified:
					event.metaKey || event.ctrlKey || event.shiftKey || event.altKey,
			}
		);
		if (href === null) {
			return;
		}
		// Before the link's own handler, which would push a second entry.
		event.preventDefault();
		event.stopPropagation();
		const ours = pushed.current && isOurs(window.history.state);
		pushed.current = false;
		closed();
		if (ours) {
			router.replace(href as Route);
		} else {
			router.push(href as Route);
		}
	};

	return (
		<>
			<button
				aria-expanded={open}
				aria-haspopup="dialog"
				aria-label="Open the side panel"
				className={cn(
					"corner-float fixed right-[calc(1rem+var(--post-room,0rem))] z-30 flex size-12 items-center justify-center rounded-full bg-foreground text-background shadow-[0_8px_24px_-8px_rgb(0_0_0/0.5)] outline-none transition-transform duration-200 focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-4 active:scale-90 md:right-[calc(max(1rem,var(--rail-pad))+var(--post-room,0rem))] print:hidden",
					className
				)}
				data-panel-button=""
				data-quiet-show=""
				onClick={show}
				title="Side panel"
				type="button"
			>
				<PanelBottomOpenIcon aria-hidden="true" className="size-6" />
			</button>
			<BottomSheet
				onOpenChange={(next) => (next ? show() : hide())}
				open={open}
				title="Side panel"
			>
				<SheetBody className="px-3 pt-3 pb-2">
					<div onClickCapture={followLink}>{children}</div>
				</SheetBody>
			</BottomSheet>
		</>
	);
}
