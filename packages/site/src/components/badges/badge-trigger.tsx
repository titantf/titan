"use client";

import { cn } from "@hype/ui/lib/utils";
import type { KeyboardEvent, MouseEvent, ReactNode } from "react";

import {
	type BadgeWindowRequest,
	openBadgeWindow,
	preloadBadgeWindow,
	requestKind,
} from "./badge-window-store";

const FAMILY_WORDS = {
	career: "career level",
	rebirth: "rebirth",
	season: "season level",
} as const;

/** What a press on the badge does, for screen readers. */
function hintOf(request: BadgeWindowRequest): string {
	if ("family" in request) {
		return `show every ${FAMILY_WORDS[request.family]} badge`;
	}
	if ("source" in request) {
		return request.source.kind === "pass"
			? "show the battle pass badge"
			: `show every ${request.source.kind} level`;
	}
	return request.hint;
}

/**
 * A badge that opens the badge window (#773) on its family, or on the badge
 * it brings itself (#1430). It is a span with the button role, not a
 * <button>: level chips sit inside links and picker buttons, where a nested
 * button is not allowed. A press here opens the window and nothing else (the
 * row's link does not follow).
 */
export function BadgeTrigger({
	children,
	className,
	request,
	title,
}: {
	children: ReactNode;
	className?: string;
	request: BadgeWindowRequest;
	/** Hover text, when the row around it has none. */
	title?: string;
}) {
	const open = (event: MouseEvent | KeyboardEvent) => {
		if (openBadgeWindow(request)) {
			event.preventDefault();
			event.stopPropagation();
		}
	};
	return (
		// biome-ignore lint/a11y/useSemanticElements: a <button> cannot sit inside the links and buttons these badges are drawn in.
		<span
			aria-haspopup="dialog"
			className={cn(
				"cursor-pointer rounded-md outline-none transition-opacity hover:opacity-80 focus-visible:ring-2 focus-visible:ring-ring",
				className
			)}
			data-badge-family={requestKind(request)}
			onClick={open}
			onFocus={preloadBadgeWindow}
			onKeyDown={(event) => {
				if (event.key === "Enter" || event.key === " ") {
					open(event);
				}
			}}
			onPointerEnter={preloadBadgeWindow}
			role="button"
			tabIndex={0}
			title={title}
		>
			{children}
			<span className="sr-only">{`, ${hintOf(request)}`}</span>
		</span>
	);
}
