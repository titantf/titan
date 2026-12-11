"use client";

import type { HistoryBrief } from "@hype/contracts/item-history";
import { formatSerial } from "@hype/contracts/item-history-limits";
import { cn } from "@hype/ui/lib/utils";
import { HistoryIcon } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

import { useFeatureSwitches } from "@/hooks/use-feature-switches";
import { countLabel, formatDate } from "@/lib/format";

import { itemHref } from "./item-href";

const LINK = "font-semibold text-brand-text hover:underline";

/*
 * Every link here leads to /item/<serial>, a 404 while the API holds item
 * history off (ITEMS_HISTORY_ENABLED): then there is no link at all.
 */

/** "History #12,045": the way from a copy (inspect window) to its history page. */
export function ItemHistoryLink({
	serial,
	className,
}: {
	serial: number | null | undefined;
	className?: string;
}) {
	const { items } = useFeatureSwitches();
	if (!(serial && items)) {
		return null;
	}
	return (
		<Link
			className={cn(
				"inline-flex items-center gap-1.5 text-sm",
				LINK,
				className
			)}
			href={itemHref(serial)}
		>
			<HistoryIcon aria-hidden="true" className="size-4" />
			History <span className="tabular-nums">{formatSerial(serial)}</span>
		</Link>
	);
}

/**
 * The short line of a listed copy: "3 owners, found Nov 12, 2026", linking
 * to its history. A copy older than the history says "first seen".
 */
export function HistoryBriefLine({
	serial,
	brief,
	className,
}: {
	serial: number | null | undefined;
	brief: HistoryBrief | null | undefined;
	className?: string;
}) {
	const { items } = useFeatureSwitches();
	if (!serial) {
		return null;
	}
	const line = (
		<>
			<span className="tabular-nums">{formatSerial(serial)}</span>
			{brief ? (
				<span className="text-muted-foreground font-normal">
					{": "}
					{countLabel(brief.owners, "owner")},{" "}
					{brief.complete ? "found" : "first seen"}{" "}
					<time dateTime={brief.foundAt} suppressHydrationWarning>
						{formatDate(brief.foundAt)}
					</time>
				</span>
			) : null}
		</>
	);
	if (!items) {
		return <span className={cn("block font-semibold", className)}>{line}</span>;
	}
	return (
		<Link
			className={cn("block", LINK, className)}
			href={itemHref(serial)}
			prefetch={false}
		>
			{line}
		</Link>
	);
}

/** Wraps an item tile in a link to the copy's history when it has a serial. */
export function HistoryTileLink({
	serial,
	name,
	children,
}: {
	serial: number | null | undefined;
	/** The item's name, for the link's label. */
	name: string;
	children: ReactNode;
}) {
	const { items } = useFeatureSwitches();
	if (!(serial && items)) {
		return children;
	}
	return (
		<Link
			aria-label={`History of ${name} ${formatSerial(serial)}`}
			className="rounded-md"
			href={itemHref(serial)}
			prefetch={false}
		>
			{children}
		</Link>
	);
}
