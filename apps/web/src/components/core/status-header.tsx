"use client";

import Link from "next/link";

import { Logo } from "@/components/site/logo";

/**
 * The bar over a full-page status screen: the Titan lockup linking home, as
 * in the site's sidebar. A client component, so the root 404 sends a
 * reference with every page and not the drawing.
 */
export function StatusHeader() {
	return (
		<header className="flex h-12 items-center px-4">
			<Link aria-label="Titan home" className="rounded-sm" href="/">
				<Logo className="text-[2rem]" />
			</Link>
		</header>
	);
}
