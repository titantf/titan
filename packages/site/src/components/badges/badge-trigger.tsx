"use client";

import { cn } from "@hype/ui/lib/utils";
import {
	createContext,
	type KeyboardEvent,
	type MouseEvent,
	type ReactNode,
	useContext,
} from "react";

import { TAP_LINE } from "@/lib/tap-area";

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

const StillContext = createContext(false);

/**
 * Badges in here are only a picture: a press goes to what they sit in. For a
 * row that picks a player (a gift, a mention, #1778), where on a phone the
 * badge covers much of the row and opened its window instead.
 */
export function StillBadges({ children }: { children: ReactNode }) {
	return <StillContext.Provider value>{children}</StillContext.Provider>;
}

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
 * row's link does not follow), except inside `StillBadges`.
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
	const still = useContext(StillContext);
	if (still) {
		return (
			<span className={className} title={title}>
				{children}
			</span>
		);
	}
	const open = (event: MouseEvent | KeyboardEvent) => {
		if (openBadgeWindow(request)) {
			event.preventDefault();
			event.stopPropagation();
		}
	};
	return (
		// biome-ignore lint/a11y/useSemanticElements: a <button> cannot sit inside the links and buttons these badges are drawn in.
		<span
			aria-description={hintOf(request)}
			aria-haspopup="dialog"
			className={cn(
				"cursor-pointer rounded-md outline-none transition-opacity hover:opacity-80 focus-visible:ring-2 focus-visible:ring-ring",
				TAP_LINE,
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
		</span>
	);
}
