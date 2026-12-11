import { connection } from "next/server";
import { Suspense } from "react";

import { getLauncherRelease } from "@/lib/launcher/release";
import type { LauncherPromoVariant } from "./launcher-promo-view";
import { LauncherPromoView } from "./launcher-promo-view";
import { isLauncherStripClosed } from "./launcher-strip-server";

interface LauncherPromoProps {
	className?: string;
	variant: LauncherPromoVariant;
}

/**
 * Reads the release feed; nothing while there is no valid release. The
 * reads are `no-store`, so they belong to a request: `connection()` first
 * hands a prerender (the build's static attempt) back to Next before any
 * fetch, so Next's "this route is dynamic" signal is never thrown inside
 * the loader, whose catch blocks would take it for a network failure.
 */
async function LauncherPromoFromFeed({
	className,
	variant,
}: LauncherPromoProps) {
	await connection();
	// The strip on /servers can be closed; a visitor who closed it gets no
	// strip and the feed is not read for them. The banner cannot be closed.
	if (variant === "compact" && (await isLauncherStripClosed())) {
		return null;
	}
	const release = await getLauncherRelease();
	if (!release) {
		return null;
	}
	return (
		<LauncherPromoView
			className={className}
			release={release}
			variant={variant}
		/>
	);
}

/**
 * The Titan Desktop promo for a server page. It sits in its own Suspense
 * boundary with an empty fallback, so the page never waits for the downloads
 * host: a dynamic page (/servers) streams the promo in when the feed answers,
 * and renders no button and no notice while there is no valid release.
 */
export function LauncherPromo(props: LauncherPromoProps) {
	return (
		<Suspense fallback={null}>
			<LauncherPromoFromFeed {...props} />
		</Suspense>
	);
}
