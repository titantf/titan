"use client";

import { cn } from "@hype/ui/lib/utils";
import type { Route } from "next";
import Link from "next/link";
import { type ReactNode, useState } from "react";
import { withCurrency } from "@/components/core/currency-amount";
import { RelativeTime } from "@/components/site/relative-time";
import { useOpenHref } from "@/hooks/use-feature-switches";
import { followOnPage } from "@/lib/follow-on-page";
import type { NotificationEntry } from "./notification-groups";
import { NotificationQuote } from "./notification-quote";
import { notificationText } from "./notification-text";

/**
 * The notifications of the rows opened on this visit, so a row is still open
 * after Back, a new notification or marking one of its parts read.
 */
const opened = new Set<string>();

/** Whether a row of several (`entry.bundle`) shows each one, and the switch. */
export function useBundleOpen(ids: readonly string[]): [boolean, () => void] {
	const [open, setOpen] = useState(() => ids.some((id) => opened.has(id)));
	const toggle = () => {
		for (const id of ids) {
			if (open) {
				opened.delete(id);
			} else {
				opened.add(id);
			}
		}
		setOpen(!open);
	};
	return [open, toggle];
}

const TEXT = { page: "text-sm", popover: "text-xs" } as const;

const PART =
	"flex w-full items-center gap-2 rounded-lg bg-muted/70 px-2.5 py-2 text-left outline-none transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring max-sm:min-h-11";

function Part({
	onOpen,
	part,
	size,
	text,
}: {
	onOpen: () => void;
	part: NotificationEntry;
	size: keyof typeof TEXT;
	text: (s: string) => ReactNode;
}) {
	const href = useOpenHref(part.item.href);
	const { action, detail } = notificationText(part);
	const body = (
		<>
			<span
				className={cn(
					"line-clamp-2 min-w-0 flex-1 break-words leading-snug",
					TEXT[size],
					part.read ? "text-muted-foreground" : "text-foreground"
				)}
			>
				{part.read ? null : <span className="sr-only">Unread: </span>}
				{detail ? (
					<NotificationQuote plain={text} text={detail} />
				) : (
					text(action)
				)}
			</span>
			<RelativeTime
				className="shrink-0 text-muted-foreground text-xs"
				date={part.item.createdAt}
				withTitle
			/>
			{part.read ? null : (
				<span
					aria-hidden="true"
					className="size-1.5 shrink-0 rounded-full bg-brand"
				/>
			)}
		</>
	);
	return href ? (
		<Link
			className={PART}
			href={href as Route}
			onClick={(event) => {
				followOnPage(event, href);
				onOpen();
			}}
			prefetch={false}
		>
			{body}
		</Link>
	) : (
		<button className={PART} onClick={onOpen} type="button">
			{body}
		</button>
	);
}

/** Each notification of an opened row, linked to its own post or comment. */
export function NotificationParts({
	onOpen,
	parts,
	size,
	text = withCurrency,
}: {
	onOpen: (part: NotificationEntry) => void;
	parts: readonly NotificationEntry[];
	size: keyof typeof TEXT;
	/** Renders plain text runs (the page marks search words). */
	text?: (s: string) => ReactNode;
}) {
	return (
		<ul className="pointer-events-auto relative z-10 mt-2 space-y-1">
			{parts.map((part) => (
				<li key={part.item.id}>
					<Part
						onOpen={() => onOpen(part)}
						part={part}
						size={size}
						text={text}
					/>
				</li>
			))}
		</ul>
	);
}
