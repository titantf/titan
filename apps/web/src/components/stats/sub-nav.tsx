"use client";

import { cn } from "@hype/ui/lib/utils";
import type { Route } from "next";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";

export interface SubNavItem {
	/** Exact match only (for index routes). */
	exact?: boolean;
	href: string;
	/** This link drops the carried search params (they mean nothing there). */
	plain?: boolean;
	title: string;
}

/**
 * Tab-like navigation between sibling pages; the active tab is underlined by
 * a bar of the accent colour.
 */
export function SubNav({
	items,
	keepQuery = [],
	className,
}: {
	items: SubNavItem[];
	/** Search params carried over to every link (e.g. the MvM dataset). */
	keepQuery?: string[];
	className?: string;
}) {
	const pathname = usePathname();
	const params = useSearchParams();
	const carried = new URLSearchParams();
	for (const key of keepQuery) {
		const v = params.get(key);
		if (v) {
			carried.set(key, v);
		}
	}
	const qs = carried.toString();
	return (
		<nav
			aria-label="Section"
			className={cn(
				"-mx-1 mb-4 flex gap-1 overflow-x-auto px-1 text-sm",
				className
			)}
		>
			{items.map((item) => {
				const active = item.exact
					? pathname === item.href
					: pathname === item.href || pathname.startsWith(`${item.href}/`);
				return (
					<Link
						aria-current={active ? "page" : undefined}
						className={cn(
							"text-muted-foreground hover:text-foreground relative px-2 py-2 whitespace-nowrap transition-colors after:absolute after:inset-x-2 after:bottom-0 after:h-0.5 after:rounded-full",
							active && "text-foreground after:bg-brand font-medium"
						)}
						href={
							(qs && !item.plain ? `${item.href}?${qs}` : item.href) as Route
						}
						key={item.href}
					>
						{item.title}
					</Link>
				);
			})}
		</nav>
	);
}
