"use client";

import {
	type RefObject,
	useEffect,
	useLayoutEffect,
	useRef,
	useState,
} from "react";
import { scrollBehavior } from "@/lib/a11y";
import type { useDrawnLines } from "./use-drawn-lines";
import type { useUnread } from "./use-unread";

/** Closer to the bottom than this (px), the list follows new messages. */
const AT_BOTTOM = 40;
/** Scrolled up further than this (px), "Jump to latest" shows. */
const SCROLLED_UP = 200;
/** Room left above the divider when the list scrolls to it (px). */
const DIVIDER_GAP = 16;

/** Where the list scrolls to put the "New messages" divider at the top. */
function dividerOffset(el: HTMLElement): number | null {
	const divider = el.querySelector<HTMLElement>("[data-unread-divider]");
	if (!divider) {
		return null;
	}
	const top =
		divider.getBoundingClientRect().top -
		el.getBoundingClientRect().top +
		el.scrollTop -
		DIVIDER_GAP;
	return Math.max(top, 0);
}

/**
 * The same, or null when there is no divider or the unread lines fit on
 * screen anyway (scrolling to the bottom shows the divider too).
 */
function dividerTop(el: HTMLElement): number | null {
	const top = dividerOffset(el);
	return top !== null && top < el.scrollHeight - el.clientHeight ? top : null;
}

const goToEnd = (el: HTMLElement) => {
	el.scrollTop = el.scrollHeight;
};

/**
 * Where an open channel's list is scrolled to: on the newest line while the
 * reader is there, at the "New messages" divider when it opens or comes back
 * with more unread lines than fit, and otherwise where the reader left it,
 * also while older lines are added above.
 */
export function useChannelScroll({
	drawing: { above, below, drawn, drawNewest, filling },
	stickToBottom,
	unread: { markSeen, returning, showDivider },
}: {
	drawing: ReturnType<typeof useDrawnLines>;
	/** The reader has the newest line in view. */
	stickToBottom: RefObject<boolean>;
	unread: Pick<
		ReturnType<typeof useUnread>,
		"markSeen" | "returning" | "showDivider"
	>;
}) {
	const scroller = useRef<HTMLDivElement>(null);
	const content = useRef<HTMLDivElement>(null);
	const prependAnchor = useRef<number | null>(null);
	/** Where the divider was put while lines below it are still to come. */
	const heldAt = useRef<number | null>(null);
	/** The last draw: the height of the list and the lines missing above. */
	const drawnHeight = useRef<number>(0);
	const drawnAbove = useRef<number>(0);
	const [offBottom, setOffBottom] = useState(false);
	const [scrolledUp, setScrolledUp] = useState(false);

	// Lines around the reader were drawn (useDrawnLines): what is being read
	// stays where it is. Runs before the effect below, which moves the list to
	// the newest line or the divider once the newest lines are there.
	useLayoutEffect(() => {
		const el = scroller.current;
		if (!el || drawn.length === 0) {
			return;
		}
		const grownBy =
			above < drawnAbove.current ? el.scrollHeight - drawnHeight.current : 0;
		drawnAbove.current = above;
		drawnHeight.current = el.scrollHeight;
		if (below > 0) {
			if (stickToBottom.current || heldAt.current !== null) {
				stickToBottom.current = false;
				el.scrollTop = dividerOffset(el) ?? 0;
				heldAt.current = el.scrollTop;
			}
			return;
		}
		if (heldAt.current !== null) {
			heldAt.current = null;
			stickToBottom.current = true;
		}
		if (grownBy > 0 && !stickToBottom.current) {
			el.scrollTop += grownBy;
		}
	}, [above, below, drawn, stickToBottom]);

	// Keep pinned to the bottom when already there; keep position when
	// prepending. Unread lines that came in while the page was hidden (or
	// were new when the channel opened) and do not fit below the divider:
	// show the divider at the top instead, so reading starts there.
	// `returning`: the catch-up read after coming back is in.
	useLayoutEffect(() => {
		const el = scroller.current;
		if (!el || returning || drawn.length === 0) {
			return;
		}
		if (prependAnchor.current !== null) {
			el.scrollTop = el.scrollHeight - prependAnchor.current;
			prependAnchor.current = null;
			return;
		}
		// Never at the bottom while newer lines are still to be drawn.
		if (!stickToBottom.current) {
			return;
		}
		const top = showDivider.current ? dividerTop(el) : null;
		if (top !== null) {
			showDivider.current = false;
			stickToBottom.current = false;
			el.scrollTop = top;
			// No scroll event when the list was already there.
			setOffBottom(true);
			setScrolledUp(
				el.scrollHeight - el.scrollTop - el.clientHeight > SCROLLED_UP
			);
			return;
		}
		goToEnd(el);
		markSeen();
	}, [drawn, markSeen, returning, showDivider, stickToBottom]);

	// Avatars, emotes and the window itself change size after the messages
	// land: stay on the newest message while the reader is at the bottom.
	useEffect(() => {
		const el = scroller.current;
		const body = content.current;
		if (!(el && body) || typeof ResizeObserver === "undefined") {
			return;
		}
		const observer = new ResizeObserver(() => {
			drawnHeight.current = el.scrollHeight;
			if (stickToBottom.current) {
				goToEnd(el);
			}
		});
		observer.observe(el);
		observer.observe(body);
		return () => observer.disconnect();
	}, [stickToBottom]);

	const onScroll = () => {
		const el = scroller.current;
		if (!el) {
			return;
		}
		if (below > 0) {
			// The end of the list is not the newest line yet. Moved away from the
			// divider: stay where the reader is.
			if (Math.abs(el.scrollTop - (heldAt.current ?? el.scrollTop)) > 1) {
				heldAt.current = null;
			}
			setOffBottom(true);
			return;
		}
		const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
		stickToBottom.current = distance < AT_BOTTOM;
		setOffBottom(distance >= AT_BOTTOM);
		setScrolledUp(distance > SCROLLED_UP);
		if (stickToBottom.current) {
			// Read down to the newest line: the divider stays where it is.
			markSeen();
		}
	};

	/** Follow the newest line from now on; draw it first when it is not yet. */
	const followNewest = () => {
		stickToBottom.current = true;
		if (below > 0) {
			heldAt.current = null;
			showDivider.current = false;
			setOffBottom(false);
			drawNewest();
		}
	};

	const scrollToBottom = () => {
		if (below > 0) {
			followNewest();
			return;
		}
		const el = scroller.current;
		el?.scrollTo({ behavior: scrollBehavior(), top: el.scrollHeight });
	};

	/** Older messages are about to be added on top: hold the place. */
	const beforePrepend = () => {
		const el = scroller.current;
		prependAnchor.current = el ? el.scrollHeight - el.scrollTop : null;
	};

	return {
		beforePrepend,
		content,
		// Few lines in a tall window start at the bottom, where they are once
		// the older ones are above them. Styles, not classes: a class that
		// changes here restyles every line, 100 ms on a fast PC (#2814).
		contentStyle: {
			justifyContent: above > 0 && below === 0 ? "flex-end" : undefined,
		},
		followNewest,
		offBottom,
		onScroll,
		scrolledUp,
		scroller,
		// The place is kept here meanwhile, also where browsers do not do it.
		scrollerStyle: { overflowAnchor: filling ? "none" : undefined } as const,
		scrollToBottom,
	};
}
