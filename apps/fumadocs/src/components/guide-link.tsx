"use client";

import Link from "next/link";
import type { ComponentProps } from "react";

import { guideAddress, isReferencePage } from "@/lib/guide-address";

/**
 * The link of every docs menu, page and search box (the `Link` of fumadocs'
 * RootProvider). A guide that lives on titan.tf gets a plain link: it is
 * another site, so there is nothing to load ahead of time. Nor is a page of
 * the API reference: the server renders it on its first visit, so an open menu
 * folder would have it render every row in view (#5974).
 */
export function GuideLink({
	href = "#",
	prefetch,
	...props
}: ComponentProps<"a"> & { prefetch?: boolean }) {
	const address = guideAddress(href);
	return address === href ? (
		<Link
			href={href}
			prefetch={prefetch ?? (isReferencePage(href) ? false : undefined)}
			{...props}
		/>
	) : (
		<a href={address} {...props} />
	);
}
