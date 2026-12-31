"use client";

import { cn } from "@hype/ui/lib/utils";
import { UserRoundIcon } from "lucide-react";
import { type CSSProperties, useEffect, useRef, useState } from "react";
import {
	BAR_POSITION,
	BAR_SURFACE,
	useComposer,
} from "@/components/composer/composer-context";
import { COMPOSER_REPLY_EVENT } from "@/components/composer/composer-events";
import { canFold, replyPrompt } from "@/components/composer/composer-state";
import { AuthorAvatar } from "@/components/social/author";
import { useMe } from "@/hooks/use-me";
import { useKeyboardInset } from "./use-keyboard-inset";

const REPLY_ID = "composer-reply";
/** The reply box's text field, whichever editor the page uses. */
const REPLY_FIELD =
	"[data-composer-reply] [contenteditable=true],[data-composer-reply] textarea";
/** Signed out there is no field: the sign-in button takes the focus. */
const REPLY_FIRST = `${REPLY_FIELD},[data-composer-reply] a[href],[data-composer-reply] button`;

/** A window or menu the box opened over the page (the item picker, #1429). */
const WINDOW = '[role="dialog"],[role="menu"],[role="listbox"]';

/** Focus the first match inside `root` (after React drew it). */
function focusIn(root: HTMLElement | null, selector: string) {
	window.requestAnimationFrame(() =>
		root?.querySelector<HTMLElement>(selector)?.focus({ preventScroll: true })
	);
}

/**
 * The reply bar pinned to the bottom of a post or thread page (see
 * composer-root), as in Threads: folded, one round pill with your picture
 * and "Reply to <name>…"; a tap opens the page's reply box in its place
 * (drawn in by the comment list), at most half the screen, scrolling inside.
 * It folds back once the box is empty and you tap, click or tab away, press
 * Escape, or your reply is posted. No search here: that is in the header
 * (#487). Phone: it rides above the bottom bar, and above the keyboard while
 * typing. Desktop and the launcher: the width of the content column.
 */
export function FloatingComposer({
	replyTo,
}: {
	/** Who a reply answers: the post's or the thread's author. */
	replyTo?: string | null;
}) {
	const composer = useComposer();
	const me = useMe();
	const bar = useRef<HTMLDivElement>(null);
	const [focused, setFocused] = useState(false);
	const inset = useKeyboardInset(focused);
	const dispatch = composer?.dispatch;
	const open = composer?.state.open ?? false;
	const foldable = composer ? canFold(composer.state) : false;

	// A comment's Reply or the post's comment button: open, focused.
	useEffect(() => {
		if (!dispatch) {
			return;
		}
		const onReply = () => {
			dispatch({ type: "reply" });
			focusIn(bar.current, REPLY_FIRST);
		};
		window.addEventListener(COMPOSER_REPLY_EVENT, onReply);
		return () => window.removeEventListener(COMPOSER_REPLY_EVENT, onReply);
	}, [dispatch]);

	// Your reply is posted and the box folds: the focus goes to the pill
	// instead of getting lost with the box.
	const sending = composer?.state.status === "sending";
	const wasSending = useRef(sending);
	useEffect(() => {
		if (wasSending.current && !(sending || open)) {
			const at = document.activeElement;
			if (!at || at === document.body || bar.current?.contains(at)) {
				focusIn(bar.current, "[data-composer-pill]");
			}
		}
		wasSending.current = sending;
	}, [sending, open]);

	// An empty box folds back to the pill when you tap, click or tab away. A
	// window or menu over the page is not away: a pick there goes in the box.
	useEffect(() => {
		if (!(open && foldable && dispatch)) {
			return;
		}
		const away = (event: Event) => {
			const target = event.target as Node;
			const inWindow = target instanceof Element && target.closest(WINDOW);
			if (!(inWindow || bar.current?.contains(target))) {
				dispatch({ type: "close" });
			}
		};
		document.addEventListener("pointerdown", away);
		document.addEventListener("focusin", away);
		return () => {
			document.removeEventListener("pointerdown", away);
			document.removeEventListener("focusin", away);
		};
	}, [open, foldable, dispatch]);

	// Focus anywhere in the bar (keyboard tracking), and Escape folds an empty
	// box. Native listeners: the wrapper is not a control itself.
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
			if (event.key === "Escape" && open && foldable) {
				event.stopPropagation();
				dispatch({ type: "close" });
				focusIn(root, "[data-composer-pill]");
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
	}, [open, foldable, dispatch]);

	if (!composer) {
		return null;
	}
	const { state, setReplySlot } = composer;
	const keyboardUp = inset.keyboard > 0;
	const viewer = me.data;

	return (
		<div
			className={cn(
				BAR_POSITION,
				// Typing on a phone: on top of the keyboard instead.
				"data-keyboard:bottom-[calc(var(--composer-kb)+0.5rem)]"
			)}
			data-floating-composer=""
			data-keyboard={keyboardUp ? "" : undefined}
			data-open={open ? "" : undefined}
			ref={bar}
			style={{ "--composer-kb": `${inset.keyboard}px` } as CSSProperties}
		>
			<div className={cn(BAR_SURFACE, !open && "rounded-full")}>
				{open ? null : (
					<button
						aria-controls={REPLY_ID}
						aria-expanded={false}
						className="flex h-11 w-full min-w-0 items-center gap-3 rounded-full pr-4 pl-3 text-left outline-none transition-colors hover:bg-tint focus-visible:ring-2 focus-visible:ring-ring"
						data-composer-pill=""
						data-tap=""
						onClick={() => {
							composer.dispatch({ type: "open" });
							focusIn(bar.current, REPLY_FIRST);
						}}
						type="button"
					>
						{viewer ? (
							// 28px, set in from the round end, so the December hat stays
							// inside the pill's curve (#487, #1472).
							<AuthorAvatar
								author={{
									avatar: viewer.profile?.avatar || viewer.user.image || "",
									flair: viewer.flair,
									name: viewer.user.name,
									plus: false,
									steamId: viewer.user.steamId ?? undefined,
								}}
								className="size-7"
							/>
						) : (
							<span
								aria-hidden="true"
								className="flex size-7 shrink-0 items-center justify-center rounded-full bg-tint-strong text-muted-foreground"
							>
								<UserRoundIcon className="size-4" />
							</span>
						)}
						<span className="min-w-0 flex-1 truncate text-base text-muted-foreground md:text-sm">
							{replyPrompt(replyTo)}
						</span>
					</button>
				)}
				<div
					className={cn(
						"max-h-[50dvh] overflow-y-auto overscroll-contain",
						!open && "hidden"
					)}
					data-composer-reply=""
					id={REPLY_ID}
					style={
						keyboardUp
							? {
									maxHeight: `min(50dvh, ${Math.max(inset.visible - 96, 120)}px)`,
								}
							: undefined
					}
				>
					{/* The comment list draws its reply box (or the sign-in) here. */}
					<div className="min-h-11" ref={setReplySlot} />
					{state.error ? (
						<p className="px-3 pb-1.5 text-destructive text-sm" role="alert">
							{state.error}
						</p>
					) : null}
				</div>
			</div>
		</div>
	);
}
