"use client";

// The "New" badges as they are drawn, with the dates of all pages and settings.
// Only ./new-badge.tsx imports this file, after the page has loaded.

import { type Ref, useEffect, useRef, useState } from "react";

import { NewDot, NewInside, NewMark } from "@/components/site/new-mark";
import { markSeenSoon, useNewBadges } from "@/hooks/use-new-badge";
import { type MenuRow, useNewIn } from "@/hooks/use-new-in";
import { badgeOfPage, badgeOfRow, rowsAt } from "@/lib/new-badges/registry";
import { whenRead } from "@/lib/new-badges/when-read";

type Look = "dot" | "pill" | "plain";

export interface NewBadgeProps {
	anchor?: string;
	className?: string;
	href?: string;
	look?: Look;
	still?: boolean;
}

export interface NewTrailProps {
	className?: string;
	counted?: boolean;
	/** Off for a submenu: it has no page of its own. */
	head?: boolean;
	row: MenuRow;
}

export interface NewInMenuProps {
	className?: string;
	rows: readonly { entry: { href: string }; head: boolean }[];
}

function Badge({
	className,
	id,
	look,
	ref,
}: {
	className?: string;
	id: string;
	look: Look;
	ref?: Ref<HTMLSpanElement>;
}) {
	if (look === "dot") {
		// The row names the badge in words; the dot is for the eye.
		return <NewDot className={className} id={id} />;
	}
	if (look === "pill") {
		return <NewMark className={className} id={id} ref={ref} />;
	}
	return (
		<span className={className} data-new-badge={id} ref={ref}>
			New
		</span>
	);
}

/** On what leads to a page, or to the settings on it. */
function PageBadge({
	className,
	ids,
	look,
}: {
	className?: string;
	ids: readonly string[];
	look: Look;
}) {
	const fresh = useNewBadges();
	const id = ids.find((one) => fresh.has(one));
	return id ? <Badge className={className} id={id} look={look} /> : null;
}

/** On a setting's own row: seen once it was read, and gone the next time. */
function RowBadge({
	className,
	id,
	still,
}: {
	className?: string;
	id: string;
	still: boolean;
}) {
	const fresh = useNewBadges().has(id);
	const [read, setRead] = useState(false);
	const ref = useRef<HTMLSpanElement>(null);
	const waits = fresh && !(read || still);
	useEffect(() => {
		const el = ref.current;
		if (!(waits && el)) {
			return;
		}
		return whenRead(el, () => {
			setRead(true);
			markSeenSoon(id);
		});
	}, [id, waits]);
	return fresh || read ? (
		<Badge className={className} id={id} look="pill" ref={ref} />
	) : null;
}

/**
 * A "New" badge, for what went live in the last 30 days and this viewer has
 * not seen (lib/new-badges/registry.ts). It goes by what it is on, and shows
 * nothing without a date, so any row or tab can carry one:
 * `href`, on what leads to a page: until they opened the page, or saw the new
 * settings on it.
 * `anchor`, on a setting (the id of its row or card): until they saw the row.
 * `still` is for a list that only names the setting (the settings search).
 * `pill` is the word in the site's badge, `dot` a mark for an icon, and
 * `plain` only the word: the caller's class is the whole look (a themed card).
 */
export function NewBadge({
	anchor,
	className,
	href,
	look = "pill",
	still = false,
}: NewBadgeProps) {
	const row = anchor === undefined ? undefined : badgeOfRow(anchor);
	if (row) {
		return <RowBadge className={className} id={row} still={still} />;
	}
	if (href === undefined) {
		return null;
	}
	const page = badgeOfPage(href);
	const ids = [...(page ? [page] : []), ...rowsAt(href).map(({ id }) => id)];
	return ids.length > 0 ? (
		<PageBadge className={className} ids={ids} look={look} />
	) : null;
}

/**
 * The end of a menu row: the word "New" while its page is new, or a small dot
 * while only a page or setting under it is, so the way there can be followed.
 * The dot gives way to a counter (`counted`), which says to look inside too.
 */
export function NewTrail({
	className,
	counted = false,
	head,
	row,
}: NewTrailProps) {
	const found = useNewIn()(row, head);
	if (found === "itself") {
		return <Badge className={className} id={row.href} look="pill" />;
	}
	if (found === null || counted) {
		return null;
	}
	return <NewInside className={className} />;
}

/** The dot of the phone's menu button: a row of the menu is new. */
export function NewInMenu({ className, rows }: NewInMenuProps) {
	const fresh = useNewBadges();
	const id = rows
		.map(({ entry, head }) => (head ? badgeOfPage(entry.href) : undefined))
		.find((page) => page !== undefined && fresh.has(page));
	return id ? <Badge className={className} id={id} look="dot" /> : null;
}
