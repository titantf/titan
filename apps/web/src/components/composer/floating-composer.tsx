"use client";

import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import {
	Tabs,
	TabsContent,
	TabsList,
	TabsTrigger,
} from "@hype/ui/components/tabs";
import { cn } from "@hype/ui/lib/utils";
import { MessageSquareIcon, SearchIcon, XIcon } from "lucide-react";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import {
	type CSSProperties,
	lazy,
	Suspense,
	useEffect,
	useRef,
	useState,
} from "react";
import { SEARCH_MAX, searchReady } from "@/components/core/site-search";
import { SkeletonList } from "@/components/site/query-state";
import { isSubmitEnter } from "@/lib/keys";
import { BAR_POSITION, BAR_SURFACE, useComposer } from "./composer-context";
import { COMPOSER_REPLY_EVENT } from "./composer-events";
import { type ComposerMode, searchPageHref } from "./composer-state";
import { useKeyboardInset } from "./use-keyboard-inset";

// The results (and the site search behind them) load the first time the bar
// is about to search, never with the page.
const loadResults = () => import("./composer-search-results");
const ComposerSearchResults = lazy(() =>
	loadResults().then((m) => ({ default: m.ComposerSearchResults }))
);

const RESULTS_ID = "composer-results";
const SEARCH_INPUT_ID = "composer-search";
/** The reply box's text field, whichever editor the page uses. */
const REPLY_FIELD =
	"[data-composer-reply] [contenteditable=true],[data-composer-reply] textarea";

/** Focus the first text field inside `root` (after React drew it). */
function focusIn(root: HTMLElement | null, selector: string) {
	window.requestAnimationFrame(() =>
		root?.querySelector<HTMLElement>(selector)?.focus({ preventScroll: true })
	);
}

/**
 * The bar pinned to the bottom of a post or thread page (see composer-root).
 * Two modes, as tabs: Reply (the page's own reply box, drawn in by the
 * comment list) and Search (the site search; results open in a drawer above
 * the bar, at most half the screen, scrolling inside). Phone: it rides above
 * the bottom bar, and above the keyboard while typing. Desktop: the width of
 * the content column, centred with it.
 */
export function FloatingComposer({ className }: { className?: string }) {
	const composer = useComposer();
	const router = useRouter();
	const bar = useRef<HTMLDivElement>(null);
	const [focused, setFocused] = useState(false);
	const inset = useKeyboardInset(focused);
	const dispatch = composer?.dispatch;

	// A comment's Reply or the post's comment button: back to Reply, focused.
	useEffect(() => {
		if (!dispatch) {
			return;
		}
		const onReply = () => {
			dispatch({ type: "reply" });
			focusIn(bar.current, REPLY_FIELD);
		};
		window.addEventListener(COMPOSER_REPLY_EVENT, onReply);
		return () => window.removeEventListener(COMPOSER_REPLY_EVENT, onReply);
	}, [dispatch]);

	const resultsOpen = composer
		? composer.state.mode === "search" && composer.state.resultsOpen
		: false;
	// A tap or click outside the bar folds the results away.
	useEffect(() => {
		if (!(resultsOpen && dispatch)) {
			return;
		}
		const onDown = (event: PointerEvent) => {
			if (!bar.current?.contains(event.target as Node)) {
				dispatch({ type: "closeResults" });
			}
		};
		document.addEventListener("pointerdown", onDown);
		return () => document.removeEventListener("pointerdown", onDown);
	}, [resultsOpen, dispatch]);

	// Focus anywhere in the bar (keyboard tracking), and Escape folds the
	// results. Native listeners: the wrapper is not a control itself.
	useEffect(() => {
		const root = bar.current;
		if (!(root && dispatch)) {
			return;
		}
		const onIn = () => setFocused(true);
		const onOut = (event: FocusEvent) => {
			if (!root.contains(event.relatedTarget as Node | null)) {
				setFocused(false);
			}
		};
		const onKey = (event: KeyboardEvent) => {
			if (event.key === "Escape" && resultsOpen) {
				event.stopPropagation();
				dispatch({ type: "closeResults" });
			}
		};
		root.addEventListener("focusin", onIn);
		root.addEventListener("focusout", onOut);
		root.addEventListener("keydown", onKey);
		return () => {
			root.removeEventListener("focusin", onIn);
			root.removeEventListener("focusout", onOut);
			root.removeEventListener("keydown", onKey);
		};
	}, [resultsOpen, dispatch]);

	if (!composer) {
		return null;
	}
	const { state, setReplySlot } = composer;
	const switchTo = (mode: ComposerMode) => {
		composer.dispatch({ type: "mode", mode });
		focusIn(
			bar.current,
			mode === "search" ? `#${SEARCH_INPUT_ID}` : REPLY_FIELD
		);
	};
	const keyboardUp = inset.keyboard > 0;

	return (
		<div
			className={cn(
				BAR_POSITION,
				// Typing on a phone: on top of the keyboard instead.
				"data-keyboard:bottom-[calc(var(--composer-kb)+0.5rem)]",
				className
			)}
			data-floating-composer=""
			data-keyboard={keyboardUp ? "" : undefined}
			ref={bar}
			style={{ "--composer-kb": `${inset.keyboard}px` } as CSSProperties}
		>
			<div className={BAR_SURFACE}>
				{resultsOpen ? (
					<div
						className="mb-1 max-h-[calc(50dvh-4rem)] overflow-y-auto overscroll-contain"
						id={RESULTS_ID}
						style={
							keyboardUp
								? {
										maxHeight: `min(calc(50dvh - 4rem), ${Math.max(inset.visible - 160, 120)}px)`,
									}
								: undefined
						}
					>
						<Suspense
							fallback={
								<div className="space-y-1.5 p-2">
									<SkeletonList className="h-9 rounded-lg" count={4} />
								</div>
							}
						>
							<ComposerSearchResults
								onPick={() => composer.dispatch({ type: "closeResults" })}
								query={state.query}
							/>
						</Suspense>
					</div>
				) : null}
				<Tabs
					className="items-end gap-1.5 data-horizontal:flex-row"
					onValueChange={(value) => switchTo(value as ComposerMode)}
					value={state.mode}
				>
					{state.replyable ? (
						<TabsList
							aria-label="Reply or search"
							className="mb-0.5 h-10! shrink-0 rounded-full"
						>
							<TabsTrigger className="rounded-full px-2.5" value="reply">
								<MessageSquareIcon aria-hidden="true" />
								<span className="max-sm:sr-only">Reply</span>
							</TabsTrigger>
							<TabsTrigger
								className="rounded-full px-2.5"
								onFocus={loadResults}
								onPointerEnter={loadResults}
								value="search"
							>
								<SearchIcon aria-hidden="true" />
								<span className="max-sm:sr-only">Search</span>
							</TabsTrigger>
						</TabsList>
					) : null}
					{state.replyable ? (
						<TabsContent
							className="max-h-[50dvh] min-w-0 overflow-y-auto overscroll-contain px-1.5"
							data-composer-reply=""
							keepMounted
							value="reply"
						>
							{/* The comment list draws its reply box (or the sign-in) here. */}
							<div className="min-h-10" ref={setReplySlot} />
							{state.error ? (
								<p
									className="px-1 pb-1.5 text-destructive text-sm"
									role="alert"
								>
									{state.error}
								</p>
							) : null}
						</TabsContent>
					) : null}
					<TabsContent className="min-w-0" value="search">
						<SearchField
							onOpenAll={() => {
								if (searchReady(state.query.trim())) {
									composer.dispatch({ type: "closeResults" });
									router.push(searchPageHref(state.query) as Route);
								}
							}}
							onQuery={(query) => composer.dispatch({ query, type: "query" })}
							open={resultsOpen}
							query={state.query}
						/>
					</TabsContent>
				</Tabs>
			</div>
		</div>
	);
}

function SearchField({
	query,
	open,
	onQuery,
	onOpenAll,
}: {
	query: string;
	open: boolean;
	onQuery: (query: string) => void;
	onOpenAll: () => void;
}) {
	return (
		<div className="relative">
			<SearchIcon
				aria-hidden="true"
				className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground"
			/>
			<Input
				aria-controls={open ? RESULTS_ID : undefined}
				aria-expanded={open}
				aria-label="Search players, servers, items, posts and threads"
				autoComplete="off"
				className="h-10 rounded-full border-transparent bg-muted pr-10 pl-9 text-base md:text-sm"
				enterKeyHint="search"
				id={SEARCH_INPUT_ID}
				inputMode="search"
				maxLength={SEARCH_MAX}
				onChange={(e) => onQuery(e.target.value)}
				onFocus={() => {
					loadResults();
					// Back in the box: show the results of the words still in it.
					if (!open && searchReady(query.trim())) {
						onQuery(query);
					}
				}}
				onKeyDown={(e) => {
					// Not the Enter that confirms IME text (Chinese, Japanese, Korean).
					if (isSubmitEnter(e)) {
						e.preventDefault();
						onOpenAll();
					}
				}}
				placeholder="Search players, servers, items…"
				type="text"
				value={query}
			/>
			{query ? (
				<Button
					aria-label="Clear search"
					className="absolute top-1/2 right-1 -translate-y-1/2 rounded-full"
					onClick={() => onQuery("")}
					size="icon-sm"
					type="button"
					variant="ghost"
				>
					<XIcon />
				</Button>
			) : null}
		</div>
	);
}
