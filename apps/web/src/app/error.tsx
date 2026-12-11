"use client";

import dynamic from "next/dynamic";

/*
 * The screen is the site's own boundary, loaded when an error is shown: the
 * boundary is part of every page's first load, and a static import made that
 * carry a second copy of the button, link and icon code the site shell has.
 */
const SiteError = dynamic(() => import("./(site)/error"));

/** Boundary for routes outside the site shell (`/login`, status pages). */
export default function RootError(props: {
	error: Error & { digest?: string };
	reset: () => void;
	retry?: () => void;
}) {
	return <SiteError {...props} />;
}
