"use client";

import { cn } from "@hype/ui/lib/utils";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import {
	type KeyboardEvent,
	type MouseEvent,
	type ReactNode,
	type TouchEvent,
	useCallback,
	useState,
} from "react";

import { platform } from "@/lib/platform";
import { TAP_LINE } from "@/lib/tap-area";

/**
 * Rows whose own press must win: a picker picks the player, and nothing
 * hidden from screen readers inside a link may take the focus.
 */
const ROW_WINS =
	'button, label, [role="button"], [role="option"], [role^="menuitem"], a [aria-hidden="true"]';

/** The player link's long press must not start on the tag. */
const keepTouch = (event: TouchEvent) => event.stopPropagation();

/**
 * The guild tag inside a player's link (a leaderboard row, a name chip): a
 * press opens the guild in this tab, and the row's own link does not follow
 * (#766). It is a span with the link role, as an <a> cannot sit inside an <a>
 * (badges do the same, badge-trigger.tsx). In a picker's button or option it
 * is a plain mark.
 */
export function GuildTagPress({
	children,
	className,
	href,
	label,
}: {
	children: ReactNode;
	className?: string;
	href: string;
	/** Hover text and accessible name. */
	label: string;
}) {
	const router = useRouter();
	const [plain, setPlain] = useState(false);
	const place = useCallback((node: HTMLSpanElement | null) => {
		if (node?.closest(ROW_WINS)) {
			setPlain(true);
		}
	}, []);
	if (plain) {
		return (
			<span
				aria-label={label}
				className={className}
				ref={place}
				role="img"
				title={label}
			>
				{children}
			</span>
		);
	}
	const open = (event: MouseEvent | KeyboardEvent) => {
		event.preventDefault();
		event.stopPropagation();
		if (event.ctrlKey || event.metaKey || event.shiftKey) {
			const { openTab } = platform();
			if (openTab) {
				openTab(href);
			} else {
				window.open(href, "_blank", "noopener");
			}
			return;
		}
		router.push(href as Route);
	};
	return (
		// biome-ignore lint/a11y/useSemanticElements: an <a> cannot sit inside the player links this tag is drawn in.
		<span
			aria-label={label}
			className={cn(
				"cursor-pointer outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
				TAP_LINE,
				className
			)}
			onClick={open}
			onKeyDown={(event) => {
				if (event.key === "Enter") {
					open(event);
				}
			}}
			onTouchStart={keepTouch}
			ref={place}
			role="link"
			tabIndex={0}
			title={label}
		>
			{children}
		</span>
	);
}
