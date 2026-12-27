"use client";

import Link from "next/link";
import type { ComponentProps } from "react";

import { guideAddress } from "@/lib/guide-address";

/**
 * The link of every docs menu, page and search box (the `Link` of fumadocs'
 * RootProvider). A guide that lives on titan.tf gets a plain link: it is
 * another site, so there is nothing to load ahead of time.
 */
export function GuideLink({
	href = "#",
	prefetch,
	...props
}: ComponentProps<"a"> & { prefetch?: boolean }) {
	const address = guideAddress(href);
	return address === href ? (
		<Link href={href} prefetch={prefetch} {...props} />
	) : (
		<a href={address} {...props} />
	);
}
