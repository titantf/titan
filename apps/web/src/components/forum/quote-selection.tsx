"use client";

import { Button } from "@hype/ui/components/button";
import { QuoteIcon } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";

/** On the words of a reply (reply-source.tsx): only they can be quoted. */
const WORDS = "[data-reply-words]";
/** The button waits until the selection stands still this long (ms). */
const SETTLE_MS = 150;
/** Room for the button above the words, below the site's header, at a side. */
const ABOVE = 40;
const HEADER = 72;
const SIDE = 48;

interface Picked {
	html: string;
	/** The reply the words are in. */
	id: string;
	left: number;
	top: number;
}

const elementOf = (node: Node): Element | null =>
	node instanceof Element ? node : node.parentElement;

/** The words selected in one reply inside `area`, and where the button goes. */
function readSelection(area: HTMLElement): Picked | null {
	const selection = document.getSelection();
	if (!selection || selection.isCollapsed || selection.rangeCount === 0) {
		return null;
	}
	const range = selection.getRangeAt(0).cloneRange();
	const words = elementOf(range.startContainer)?.closest(WORDS);
	const row = words?.closest<HTMLElement>("[data-comment-id]");
	const id = row?.dataset.commentId;
	if (
		!(
			words &&
			row &&
			id &&
			area.contains(row) &&
			row.contains(range.endContainer)
		)
	) {
		return null;
	}
	// A triple click ends just after the last line.
	if (!words.contains(range.endContainer)) {
		range.setEnd(words, words.childNodes.length);
	}
	const within = elementOf(range.commonAncestorContainer);
	// Somebody else's words, which the reply quotes.
	if (!range.toString().trim() || within?.closest("blockquote")) {
		return null;
	}
	const copy = document.createElement("div");
	copy.append(range.cloneContents());
	const at = range.getBoundingClientRect();
	const base = area.getBoundingClientRect();
	const middle = at.left + at.width / 2 - base.left;
	return {
		html: within?.closest(".fm-spoiler") ? "(spoiler)" : copy.innerHTML,
		id,
		left: Math.min(Math.max(middle, SIDE), base.width - SIDE),
		top: Math.max(at.top - ABOVE, HEADER) - base.top,
	};
}

/**
 * Around the replies: words selected in one of them get a Quote button
 * (#1233). On a touch screen a long press opens the reply's menu, whose Quote
 * takes the whole reply.
 */
export function QuoteSelection({
	children,
	className,
	onQuote,
}: {
	children: ReactNode;
	className?: string;
	/** Null: the thread takes no reply from the viewer. */
	onQuote: ((id: string, html: string) => void) | null;
}) {
	const area = useRef<HTMLDivElement>(null);
	const [picked, setPicked] = useState<Picked | null>(null);
	useEffect(() => {
		let timer: number | undefined;
		const onChange = () => {
			window.clearTimeout(timer);
			timer = window.setTimeout(
				() => setPicked(area.current ? readSelection(area.current) : null),
				SETTLE_MS
			);
		};
		document.addEventListener("selectionchange", onChange);
		return () => {
			window.clearTimeout(timer);
			document.removeEventListener("selectionchange", onChange);
		};
	}, []);
	return (
		<div className="relative" ref={area}>
			<div className={className}>{children}</div>
			{picked && onQuote ? (
				<Button
					className="absolute z-20 -translate-x-1/2"
					onClick={() => {
						setPicked(null);
						document.getSelection()?.removeAllRanges();
						onQuote(picked.id, picked.html);
					}}
					// A press must not clear the selection first.
					onMouseDown={(event) => event.preventDefault()}
					size="sm"
					style={{ left: picked.left, top: picked.top }}
					type="button"
				>
					<QuoteIcon data-icon="inline-start" />
					Quote
				</Button>
			) : null}
		</div>
	);
}
