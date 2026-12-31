"use client";

import { type Query, useQueryClient } from "@tanstack/react-query";
import type { Route } from "next";
import dynamic from "next/dynamic";
import {
	usePathname,
	useRouter,
	useSelectedLayoutSegments,
} from "next/navigation";
import {
	type ReactNode,
	useEffect,
	useEffectEvent,
	useRef,
	useState,
	useTransition,
} from "react";

import { hearBackFirst } from "@/lib/back-first";

import { closeLayerThen } from "./close-layer";
import { type DialogGuard, NOTHING_LOST } from "./context";
import { clickedAddress } from "./link-click";
import {
	type DialogRoute,
	dialogRouteOf,
	isConsolePage,
	opensOver,
	slotPath,
} from "./routes";

const loadDialog = () => import("./dialog").then((m) => m.RouteDialog);
const RouteDialog = dynamic(loadDialog, { ssr: false });

const addressOf = ({ hash, pathname, search }: URL) =>
	`${pathname}${search}${hash}` as Route;

/** The rows the server sent with the page: a refresh of it leaves them be. */
const isSeeded = ({ options }: Query) => options.initialData !== undefined;

/** The feed has the change already, and its posts must not move about. */
const KEEPS_ITS_LIST: DialogRoute = "/activity/[id]";

/**
 * The one dialog that pages open in (#2015), around the @modal slot of the
 * site and that of the staff console.
 * Its address is the page's own (routes.ts), so a refresh, a shared link and a
 * new tab get the full page, and Back closes it. A plain click on a link to
 * such a page opens the dialog at once, with the page's shape in it until the
 * page is there. A link inside it changes what it shows and keeps one step in
 * the history, so dialogs never stack and closing always leads back to the
 * page behind it, scrolled as it was. That page loads its rows again after a
 * change made in the dialog. What the table does not know (sign-in) shows as
 * the slot has it.
 */
export function RouteDialogHost({ children }: { children: ReactNode }) {
	const router = useRouter();
	const queryClient = useQueryClient();
	const pathname = usePathname();
	const segments = useSelectedLayoutSegments("modal");
	const inSlot = dialogRouteOf(slotPath(segments, isConsolePage(pathname)));
	const isHere = inSlot !== null && dialogRouteOf(pathname) !== null;
	const [isPending, startTransition] = useTransition();
	const [target, setTarget] = useState("");
	const guard = useRef<DialogGuard>(NOTHING_LOST);
	const [isClosed, setIsClosed] = useState(false);
	/** The dialog is off the screen; its step in the history is still there. */
	const [isGone, setIsGone] = useState(false);
	/** What waits for "Discard" while the dialog asks. */
	const [question, setQuestion] = useState<{ then: () => void } | null>(null);
	const isReturning = useRef(false);
	/** Something was saved in the dialog: the page behind it is out of date. */
	const isStale = useRef(false);

	const path = isPending ? target : (isHere && pathname) || "";
	const [shown, setShown] = useState(path);
	if (shown !== path) {
		// Another page in it, or Forward to it: open, whatever it was before.
		setShown(path);
		setIsClosed(false);
		setIsGone(false);
		setQuestion(null);
	}
	const route = dialogRouteOf(path);
	const isOpen = route !== null && !isClosed;

	const leave = (then: () => void) => {
		if (guard.current.dirty) {
			setQuestion({ then });
		} else if (!guard.current.busy) {
			then();
		}
	};
	const close = ({ refresh = false } = {}) => {
		guard.current = NOTHING_LOST;
		isStale.current ||= refresh;
		setIsClosed(true);
	};

	const go = (url: URL) => {
		const href = addressOf(url);
		// A comment in the page scrolls itself into view; the page behind stays.
		const options = { scroll: url.hash !== "" };
		if (dialogRouteOf(url.pathname) === null) {
			router.push(href);
			return;
		}
		setTarget(url.pathname);
		startTransition(() => {
			if (isOpen) {
				router.replace(href, options);
			} else {
				router.push(href, options);
			}
		});
	};

	const onClick = useEffectEvent((event: MouseEvent) => {
		const url = clickedAddress(event);
		if (!url) {
			return;
		}
		if (url.pathname === window.location.pathname) {
			if (isOpen && isHere) {
				// Another view of the page in it ("Edit", a comment): the same step.
				event.preventDefault();
				router.replace(addressOf(url), { scroll: url.hash !== "" });
			}
			return;
		}
		const isDialog =
			isHere || isPending
				? dialogRouteOf(url.pathname) !== null
				: opensOver(pathname, url.pathname);
		const isGuarded = isOpen && (guard.current.dirty || guard.current.busy);
		if (isDialog || isGuarded) {
			// Next's links leave a click alone that somebody took.
			event.preventDefault();
			closeLayerThen(isOpen ? null : event.target, () =>
				leave(() => {
					guard.current = NOTHING_LOST;
					go(url);
				})
			);
		}
	});

	const onPointerOver = useEffectEvent((event: PointerEvent) => {
		const link =
			event.target instanceof Element ? event.target.closest("a") : null;
		if (link?.href && dialogRouteOf(link.pathname) !== null) {
			loadDialog().catch(() => undefined);
		}
	});

	const takesBack = useEffectEvent(() => {
		if (isReturning.current) {
			isReturning.current = false;
			return true;
		}
		if (isOpen && (guard.current.dirty || guard.current.busy)) {
			// Back with a draft in the dialog: stay on it and ask. The router
			// hears of neither step.
			isReturning.current = true;
			window.history.forward();
			leave(close);
			return true;
		}
		return false;
	});

	useEffect(() => {
		const click = (event: MouseEvent) => onClick(event);
		const over = (event: PointerEvent) => onPointerOver(event);
		document.addEventListener("click", click, true);
		document.addEventListener("pointerover", over, { passive: true });
		const stopHearing = hearBackFirst(window, () => takesBack());
		return () => {
			document.removeEventListener("click", click, true);
			document.removeEventListener("pointerover", over);
			stopHearing();
		};
	}, []);

	useEffect(() => {
		// Closed before its page was there: that comes first, then the way back.
		if (!isGone || isPending) {
			return;
		}
		setIsGone(false);
		if (isHere) {
			router.back();
		}
	}, [isGone, isHere, isPending, router]);

	const keepsList = route === KEEPS_ITS_LIST;
	useEffect(() => {
		if (!isOpen || keepsList) {
			return;
		}
		return queryClient.getMutationCache().subscribe((event) => {
			if (event.type === "updated" && event.action.type === "success") {
				isStale.current = true;
			}
		});
	}, [isOpen, keepsList, queryClient]);

	useEffect(() => {
		// The dialog is gone, by its X or by Back: now the address is the page's.
		if (route === null && isStale.current) {
			isStale.current = false;
			router.refresh();
			queryClient.invalidateQueries({ predicate: isSeeded });
		}
	}, [queryClient, route, router]);

	if (route === null) {
		return inSlot === null ? children : null;
	}
	return (
		<RouteDialog
			close={close}
			guard={guard}
			isOpen={isOpen}
			isPending={isPending}
			onAnswer={(discards) => {
				setQuestion(null);
				if (discards) {
					question?.then();
				}
			}}
			onClose={() => leave(close)}
			onClosed={() => setIsGone(true)}
			path={path}
			question={question !== null}
			route={route}
		>
			{children}
		</RouteDialog>
	);
}
