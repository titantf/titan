"use client";

import { useEffect, useState } from "react";

import { formatDateTime, timeAgo } from "@/lib/format";

const toIso = (date: string | number | Date): string => {
	const time = new Date(date).getTime();
	return Number.isNaN(time) ? "" : new Date(time).toISOString();
};
const format = (iso: string) => (iso ? timeAgo(iso) : "");

/**
 * "3 minutes ago" for `date`, refreshed after mount and every 30 s. Render
 * the label on an element with `suppressHydrationWarning` (the server and the
 * browser compute it at different instants) — or just use `<RelativeTime>`.
 */
export function useRelativeTime(date: string | number | Date): {
	iso: string;
	label: string;
} {
	const iso = toIso(date);
	const [label, setLabel] = useState(() => format(iso));
	useEffect(() => {
		const update = () => setLabel(format(iso));
		update();
		const timer = setInterval(update, 30_000);
		return () => clearInterval(timer);
	}, [iso]);
	return { iso, label };
}

/**
 * Relative timestamp ("3 minutes ago") that is safe to server-render: the
 * text is marked `suppressHydrationWarning` and refreshed after mount. The
 * one place client components render relative times (`ui-guards.test.ts`
 * bans `timeAgo()` elsewhere). `withTitle` adds the absolute date on hover.
 */
export function RelativeTime({
	date,
	prefix,
	className,
	withTitle = false,
}: {
	date: string | number | Date;
	/** Text before the time, e.g. "Asked" → "Asked 3 minutes ago". */
	prefix?: string;
	className?: string;
	withTitle?: boolean;
}) {
	const { iso, label } = useRelativeTime(date);
	const text = prefix ? `${prefix} ${label}` : label;
	return (
		<time
			className={className}
			dateTime={iso}
			suppressHydrationWarning
			title={withTitle && iso ? formatDateTime(iso) : undefined}
		>
			{text}
		</time>
	);
}
