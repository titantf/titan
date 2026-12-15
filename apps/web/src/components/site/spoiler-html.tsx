"use client";

import { cn } from "@hype/ui/lib/utils";
import { useEffect, useRef } from "react";

import {
	useHtmlImageViewer,
	VIEWABLE_IMAGE_CLASSES,
} from "@/components/media-viewer/html-images";
import { useVideoLinkCards } from "@/components/site/video-link-cards";
import { videoFacades } from "@/lib/video-facade";

/** Accessible name of a hidden spoiler (the API renders it, see spoiler-markup.ts). */
const HIDDEN_LABEL = "Spoiler, press to reveal";

/**
 * Look of `[spoiler]` spans in server HTML: blurred text on a muted pill until
 * revealed, a pointer and a focus outline, plain text once open. Images in a
 * hidden spoiler are blurred too and embedded videos are hidden. Written out in full so Tailwind finds every
 * class.
 */
export const SPOILER_CLASSES = [
	"[&_.spoiler]:cursor-pointer [&_.spoiler]:rounded-sm [&_.spoiler]:px-0.5",
	"[&_.spoiler]:transition-[color,text-shadow,background-color]",
	"[&_.spoiler:focus-visible]:outline-2 [&_.spoiler:focus-visible]:outline-offset-2",
	"[&_.spoiler:not([aria-expanded=true])]:select-none",
	"[&_.spoiler:not([aria-expanded=true])]:bg-muted",
	"[&_.spoiler:not([aria-expanded=true])]:text-transparent",
	"[&_.spoiler:not([aria-expanded=true])]:[text-shadow:0_0_7px_var(--color-foreground)]",
	"[&_.spoiler:not([aria-expanded=true])_*]:text-transparent",
	"[&_.spoiler:not([aria-expanded=true])_img]:blur-md",
	"[&_.spoiler:not([aria-expanded=true])_iframe]:invisible",
	"[&_.spoiler:not([aria-expanded=true])_.video-facade]:invisible",
].join(" ");

const spoilerAt = (target: EventTarget | null): HTMLElement | null =>
	target instanceof Element ? target.closest<HTMLElement>(".spoiler") : null;

const isOpen = (spoiler: HTMLElement) =>
	spoiler.getAttribute("aria-expanded") === "true";

/** Links and embeds inside a spoiler, which Tab must skip while it is hidden. */
const FOCUSABLE = "a[href], button, iframe, [tabindex]";
/** Where a hidden spoiler keeps an element's own `tabindex` ("" = none). */
const SAVED_TABINDEX = "data-spoiler-tabindex";

/** Take the spoiler's content out of the Tab order, or put it back. */
function syncInnerFocus(spoiler: HTMLElement, open: boolean): void {
	for (const el of spoiler.querySelectorAll<HTMLElement>(FOCUSABLE)) {
		const saved = el.getAttribute(SAVED_TABINDEX);
		if (open && saved !== null) {
			if (saved === "") {
				el.removeAttribute("tabindex");
			} else {
				el.setAttribute("tabindex", saved);
			}
			el.removeAttribute(SAVED_TABINDEX);
		} else if (!open && saved === null) {
			el.setAttribute(SAVED_TABINDEX, el.getAttribute("tabindex") ?? "");
			el.setAttribute("tabindex", "-1");
		}
	}
}

function setOpen(spoiler: HTMLElement, open: boolean): void {
	spoiler.setAttribute("aria-expanded", String(open));
	if (open) {
		spoiler.removeAttribute("aria-label");
	} else {
		spoiler.setAttribute("aria-label", HIDDEN_LABEL);
	}
	syncInnerFocus(spoiler, open);
}

/** The reader is selecting text (a drag), not toggling the spoiler. */
const isSelecting = () => window.getSelection()?.isCollapsed === false;

/**
 * Server-sanitized HTML whose spoilers open on click, Enter or Space (and
 * close again the same way). A click on a hidden spoiler only reveals it: it
 * never follows a link inside it or opens the post around it. Links inside a
 * hidden spoiler are skipped by Tab, and selecting text in an open one does
 * not close it. Pictures open in the site's image viewer (outside a hidden
 * spoiler: there a click reveals it first).
 */
export function SpoilerHtml({
	html,
	className,
}: {
	/** HTML that the API already sanitized. Never pass raw user input. */
	html: string;
	className?: string;
}) {
	const ref = useRef<HTMLDivElement>(null);
	// Before the spoiler effect: it takes the pictures' new tabindex out of a
	// hidden spoiler's Tab order.
	const viewer = useHtmlImageViewer(ref, html);
	useVideoLinkCards(ref, html);
	useEffect(() => {
		const root = ref.current;
		if (!(root && html)) {
			return;
		}
		for (const spoiler of root.querySelectorAll<HTMLElement>(".spoiler")) {
			syncInnerFocus(spoiler, isOpen(spoiler));
		}
		const onClick = (event: MouseEvent) => {
			const spoiler = spoilerAt(event.target);
			if (!(spoiler && root.contains(spoiler))) {
				return;
			}
			if (!isOpen(spoiler)) {
				event.preventDefault();
				event.stopPropagation();
				setOpen(spoiler, true);
				return;
			}
			if (!((event.target as Element).closest("a") || isSelecting())) {
				setOpen(spoiler, false);
			}
		};
		const onKeyDown = (event: KeyboardEvent) => {
			if (event.key !== "Enter" && event.key !== " ") {
				return;
			}
			const spoiler = spoilerAt(event.target);
			if (!spoiler || spoiler !== event.target) {
				return;
			}
			event.preventDefault();
			event.stopPropagation();
			setOpen(spoiler, !isOpen(spoiler));
		};
		root.addEventListener("click", onClick);
		root.addEventListener("keydown", onKeyDown);
		return () => {
			root.removeEventListener("click", onClick);
			root.removeEventListener("keydown", onKeyDown);
		};
	}, [html]);
	return (
		<>
			<div
				className={cn(VIEWABLE_IMAGE_CLASSES, className)}
				// biome-ignore lint/security/noDangerouslySetInnerHtml: sanitized by the API (sanitize-html allow-list)
				dangerouslySetInnerHTML={{ __html: videoFacades(html) }}
				ref={ref}
			/>
			{viewer}
		</>
	);
}
