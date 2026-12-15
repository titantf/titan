import { connection } from "next/server";
import { Suspense } from "react";

import { getLauncherRelease } from "@/lib/launcher/release";

import { LauncherPromoView } from "./launcher-promo-view";

interface LauncherPromoProps {
	className?: string;
}

/**
 * Reads the release feed; nothing while there is no valid release. The
 * reads are `no-store`, so they belong to a request: `connection()` first
 * hands a prerender (the build's static attempt) back to Next before any
 * fetch, so Next's "this route is dynamic" signal is never thrown inside
 * the loader, whose catch blocks would take it for a network failure.
 */
async function LauncherPromoFromFeed({ className }: LauncherPromoProps) {
	await connection();
	const release = await getLauncherRelease();
	if (!release) {
		return null;
	}
	return <LauncherPromoView className={className} release={release} />;
}

/**
 * The Titan Desktop banner for /downloads. It sits in its own Suspense
 * boundary with an empty fallback, so the page never waits for the downloads
 * host, and renders no button and no notice while there is no valid release.
 */
export function LauncherPromo(props: LauncherPromoProps) {
	return (
		<Suspense fallback={null}>
			<LauncherPromoFromFeed {...props} />
		</Suspense>
	);
}
