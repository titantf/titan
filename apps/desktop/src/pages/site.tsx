/**
 * A titan.tf page inside the launcher (#677): the feed, player profiles and
 * the rest are the site's own pages in a native view over this page's area
 * (src-tauri/src/site_view.rs), so nothing is built twice. This draws the bar
 * above it and keeps the view in place; leaving the page closes it, so it
 * costs nothing in the background.
 */
import { Button } from "@hype/ui/components/button";
import { useQueryClient } from "@tanstack/react-query";
import { cn } from "cn";
import {
	ArrowLeftIcon,
	CircleAlertIcon,
	CloudOffIcon,
	ExternalLinkIcon,
	LoaderCircleIcon,
	RotateCwIcon,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { useBackOnline, useConnection } from "../lib/connection";
import { goBack } from "../lib/nav-history";
import { useCustomising } from "../lib/nav-layout-store";
import { useServerPings } from "../lib/pings";
import { keys, useEvent } from "../lib/queries";
import { siteArea, siteTitle, whenAnswered } from "../lib/site-view";
import { call, errorMessage } from "../lib/tauri";
import { useTheme } from "../lib/theme";
import type { SiteArea } from "../lib/types";
import { cssColorHex } from "../lib/window-chrome";

/** Menus and dialogs: the page can't be under them, so it hides. */
const COVERS =
	"[role='dialog'],[role='alertdialog'],[role='menu'],[role='listbox']";
/** Cards in the bottom corner: the page ends above them. */
const NOTES = "[data-sonner-toast],[data-site-note]";

// One call after another: a page that closes and the next that opens must
// reach the window in that order.
let last: Promise<unknown> = Promise.resolve();
function inOrder<T>(step: () => Promise<T>): Promise<T> {
	const next = last.then(step, step);
	last = next.catch(() => undefined);
	return next;
}

function boxOf(element: Element): SiteArea {
	const { height, width, x, y } = element.getBoundingClientRect();
	return { height, width, x, y };
}

const boxesOf = (selector: string) =>
	[...document.querySelectorAll(selector)]
		.map(boxOf)
		.filter((box) => box.width > 0 && box.height > 0);

type Phase = "failed" | "loading" | "offline" | "ready";

/** A page still loading after this long has failed: never endless loading. */
const OPEN_LIMIT_MS = 30_000;

/** Keeps the native view on `slot` while `shown`, clear of menus and cards. */
function usePlacement(
	slot: React.RefObject<HTMLDivElement | null>,
	shown: boolean
) {
	useEffect(() => {
		const element = slot.current;
		if (!(element && shown)) {
			return;
		}
		let sent = "";
		let frame = 0;
		const place = () => {
			frame = 0;
			const area = siteArea(boxOf(element), boxesOf(COVERS), boxesOf(NOTES));
			const key = JSON.stringify(area);
			if (key === sent) {
				return;
			}
			sent = key;
			inOrder(() => call("site_view_place", { area })).catch(() => {
				// The view is gone or going: the next change places it again.
				sent = "";
			});
		};
		const soon = () => {
			frame ||= requestAnimationFrame(place);
		};
		place();
		const size = new ResizeObserver(soon);
		size.observe(element);
		const page = new MutationObserver(soon);
		page.observe(document.body, {
			attributeFilter: ["class", "data-open", "hidden", "style"],
			attributes: true,
			childList: true,
			subtree: true,
		});
		const ends = ["animationend", "transitionend", "resize"] as const;
		for (const name of ends) {
			window.addEventListener(name, soon);
		}
		return () => {
			cancelAnimationFrame(frame);
			size.disconnect();
			page.disconnect();
			for (const name of ends) {
				window.removeEventListener(name, soon);
			}
			inOrder(() => call("site_view_place", { area: null })).catch(
				() => undefined
			);
		};
	}, [shown, slot]);
}

export function SitePage({
	feed,
	inset,
	path,
	visit,
}: {
	/** The sidebar's Feed, which the site calls Home. */
	feed: boolean;
	/** Leaves the window's right and bottom edge free to resize it by. */
	inset: boolean;
	path: string;
	/** New on each visit: Feed clicked again starts at its first page. */
	visit: object;
}) {
	const client = useQueryClient();
	// The site's server lists show the launcher's A2S ping, which a browser
	// cannot measure: ping.rs hands each result to the page (#942).
	useServerPings();
	const { resolvedTheme } = useTheme();
	const customising = useCustomising();
	const slot = useRef<HTMLDivElement>(null);
	const dark = resolvedTheme === "dark";
	const openedDark = useRef<boolean>(dark);
	const [phase, setPhase] = useState<Phase>("loading");
	const [busy, setBusy] = useState(true);
	const [title, setTitle] = useState("");
	const [round, setRound] = useState(0);
	const again = useCallback(() => setRound((n) => n + 1), []);
	// Something to show, and titan.tf answered: both are needed, or the
	// webview's own error page would flash when offline.
	const drawn = useRef<boolean>(false);
	const answered = useRef<boolean>(false);
	// Whether a page has finished loading since this one was opened, and which
	// load is the newest.
	const finished = useRef<boolean>(false);
	const newest = useRef<number>(0);
	// The visit whose page lost titan.tf while it was open: the view is still
	// on that page, so it loads again instead of starting over at `path`.
	const opened = useRef<object | null>(null);
	const lost = useRef<object | null>(null);
	const ready = useCallback(() => {
		if (drawn.current && answered.current) {
			setPhase("ready");
		}
	}, []);

	// biome-ignore lint/correctness/useExhaustiveDependencies: `visit` and `round` open the page again (Try again, signed in or out).
	useEffect(() => {
		const element = slot.current;
		if (!element) {
			return;
		}
		let stale = false;
		let stopLooking: (() => void) | undefined;
		const keep = lost.current === visit;
		lost.current = null;
		opened.current = visit;
		finished.current = false;
		newest.current += 1;
		drawn.current = false;
		answered.current = false;
		setPhase("loading");
		setBusy(true);
		setTitle("");
		const background = cssColorHex("--background") ?? "#000000";
		inOrder(() => {
			if (stale) {
				return Promise.resolve(null);
			}
			return keep
				? call("site_view_reload")
				: call("site_view_open", {
						area: boxOf(element),
						background,
						dark: openedDark.current,
						path,
					});
		}).catch((error: unknown) => {
			if (!stale) {
				setPhase("offline");
				toast.error(errorMessage(error));
			}
		});
		call("site_reachable")
			.catch(() => false)
			.then((reachable) => {
				if (stale) {
					return;
				}
				answered.current = reachable;
				if (reachable) {
					ready();
				} else {
					setPhase("offline");
					lost.current = keep ? visit : null;
					stopLooking = whenAnswered(() => call("site_reachable"), again);
				}
			});
		return () => {
			stale = true;
			newest.current += 1;
			stopLooking?.();
		};
	}, [again, path, ready, round, visit]);

	// Gone with the page. What the player did there (bought, read, followed)
	// shows in the launcher at once.
	useEffect(
		() => () => {
			inOrder(() => call("site_view_close")).catch(() => undefined);
			client.invalidateQueries({ queryKey: keys.account });
			client.invalidateQueries({ queryKey: keys.notifications });
		},
		[client]
	);

	useEffect(() => {
		if (openedDark.current !== dark) {
			openedDark.current = dark;
			inOrder(() => call("site_view_theme", { dark })).catch(() => undefined);
		}
	}, [dark]);

	// Reload, or a link on the page, without a connection: the load ends on the
	// webview's own error page, and nothing says that it failed.
	const checkLoad = useCallback(async () => {
		const load = newest.current;
		const reachable = await call("site_reachable").catch(() => false);
		if (!reachable && load === newest.current) {
			lost.current = opened.current;
			again();
		}
	}, [again]);
	const onLoading = useCallback(
		(loading: boolean) => {
			setBusy(loading);
			newest.current += 1;
			if (!loading) {
				if (finished.current && answered.current) {
					checkLoad();
				}
				finished.current = true;
				drawn.current = true;
				ready();
			}
		},
		[checkLoad, ready]
	);
	useEvent("site://loading", onLoading);
	const onTitle = useCallback(
		(next: string) => {
			if (next && next !== "about:blank") {
				setTitle(next);
				drawn.current = true;
				ready();
			}
		},
		[ready]
	);
	useEvent("site://title", onTitle);
	// It went to another site before it showed (#677): not followed.
	const onFailed = useCallback(() => setPhase("failed"), []);
	useEvent("site://failed", onFailed);
	useEffect(() => {
		if (phase !== "loading") {
			return;
		}
		const limit = setTimeout(() => setPhase("failed"), OPEN_LIMIT_MS);
		return () => clearTimeout(limit);
	}, [phase]);
	const onAuth = useCallback(() => {
		lost.current = null;
		again();
	}, [again]);
	useEvent("auth://changed", onAuth);
	const onBack = useCallback(() => {
		if (phase === "offline" || phase === "failed") {
			again();
		}
	}, [again, phase]);
	useBackOnline(onBack);
	const down = useConnection().state === "down";

	usePlacement(slot, phase === "ready" && !customising);

	const back = async () => {
		const moved = await call("site_view_back").catch(() => false);
		if (!moved) {
			goBack();
		}
	};
	const run = (command: "site_view_browser" | "site_view_reload") =>
		call(command).catch((error: unknown) => toast.error(errorMessage(error)));

	return (
		<div className="flex min-h-0 flex-1 flex-col">
			<header className="box-content flex h-12 shrink-0 items-center gap-1 px-3 pt-(--ln-caption-room)">
				<Button
					aria-label="Back"
					className="rounded-full"
					onClick={back}
					size="icon-sm"
					variant="ghost"
				>
					<ArrowLeftIcon />
				</Button>
				<Button
					aria-label="Reload"
					className="rounded-full"
					disabled={phase !== "ready"}
					onClick={() => run("site_view_reload")}
					size="icon-sm"
					variant="ghost"
				>
					{busy && (phase === "loading" || phase === "ready") ? (
						<LoaderCircleIcon className="animate-spin motion-reduce:animate-none" />
					) : (
						<RotateCwIcon />
					)}
				</Button>
				<h1 className="min-w-0 flex-1 truncate px-2 font-semibold text-sm">
					{siteTitle(title, feed)}
				</h1>
				<Button
					className="rounded-full text-muted-foreground"
					disabled={phase !== "ready"}
					onClick={() => run("site_view_browser")}
					size="sm"
					variant="ghost"
				>
					<ExternalLinkIcon data-icon="inline-start" />
					Open in browser
				</Button>
			</header>
			<div
				className={cn("flex min-h-0 flex-1 flex-col", inset && "pr-1.5 pb-1.5")}
			>
				<div
					aria-busy={phase === "loading"}
					className="flex min-h-0 flex-1 items-center justify-center"
					ref={slot}
				>
					{phase === "loading" ? (
						<LoaderCircleIcon className="size-6 animate-spin text-muted-foreground motion-reduce:animate-none" />
					) : null}
					{phase === "offline" ? (
						<div className="max-w-sm px-8 text-center" role="alert">
							<CloudOffIcon className="mx-auto size-8 text-muted-foreground" />
							<p className="mt-4 font-semibold">
								{down ? "titan.tf is down right now" : "Can't reach titan.tf"}
							</p>
							<p className="mt-1 text-muted-foreground text-sm">
								{down
									? "It's not your internet. The page opens by itself once titan.tf is back."
									: "Check your internet. The page opens by itself once titan.tf answers."}
							</p>
							<Button
								className="mt-5 rounded-full"
								onClick={again}
								variant="secondary"
							>
								Try again
							</Button>
						</div>
					) : null}
					{phase === "failed" ? (
						<div className="max-w-sm px-8 text-center" role="alert">
							<CircleAlertIcon className="mx-auto size-8 text-muted-foreground" />
							<p className="mt-4 font-semibold">This page didn't open</p>
							<p className="mt-1 text-muted-foreground text-sm">
								titan.tf took too long or sent it somewhere else.
							</p>
							<Button
								className="mt-5 rounded-full"
								onClick={again}
								variant="secondary"
							>
								Try again
							</Button>
						</div>
					) : null}
				</div>
			</div>
		</div>
	);
}
