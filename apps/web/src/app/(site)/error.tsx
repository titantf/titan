"use client";

import { Button } from "@hype/ui/components/button";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect } from "react";

import { ApiDownScreen } from "@/components/core/api-down-screen";
import { FullSignInScreen } from "@/components/core/full-sign-in-screen";
import { StatusScreen } from "@/components/core/status-screen";
import { ApiError } from "@/lib/api-client";
import { isApiDownError } from "@/lib/api-down";
import { reportClientError } from "@/lib/client-errors";
import { needsFullSignIn } from "@/lib/full-sign-in";
import { isStaleBuildError, reloadForNewBuild } from "@/lib/stale-build";
import { useBoundaryRetry } from "@/lib/use-boundary-retry";

/**
 * Errors thrown by server components arrive here as plain Errors (only a
 * digest survives in production), so server pages translate 401/403/404
 * themselves (`apiGetForPage`, `notFound()`); this boundary is the generic
 * "something broke" state with a retry. Client-side ApiErrors keep their
 * status. An error that means the API is down (lib/api-down.ts: the server
 * fetch helper's digest, a gateway 502/503/504, a network failure) is not a
 * bug: it shows the API-down screen, without a ref, and reloads when the API
 * is back. An old build's missing code file (lib/stale-build.ts) reloads
 * the page once instead, and is not reported. Nor is a page the in-game
 * sign-in may not open (lib/full-sign-in.ts): it offers the normal one.
 */
export default function SiteError({
	error,
	reset,
	retry,
}: {
	error: Error & { digest?: string };
	reset: () => void;
	retry?: () => void;
}) {
	const stale = isStaleBuildError(error);
	const boundaryRetry = useBoundaryRetry(reset, retry);
	const tryAgain = stale ? () => window.location.reload() : boundaryRetry;
	const pathname = usePathname();
	const apiDown = isApiDownError(error);
	const fullSignIn = needsFullSignIn(error);
	useEffect(() => {
		if (fullSignIn) {
			return;
		}
		console.error(error);
		if (reloadForNewBuild(error)) {
			return;
		}
		// The intake is behind the same API: nothing to report to. An old
		// build is not a bug in our code.
		if (!(apiDown || isStaleBuildError(error))) {
			reportClientError(error, pathname);
		}
	}, [apiDown, error, fullSignIn, pathname]);
	if (fullSignIn) {
		return <FullSignInScreen />;
	}
	if (apiDown) {
		return <ApiDownScreen errorBoundary="site" />;
	}
	const status = error instanceof ApiError ? error.status : null;
	const ref = error instanceof ApiError ? error.requestId : undefined;
	if (status === 401) {
		return (
			<StatusScreen
				code={401}
				description="You must be signed in to view this page."
				errorBoundary="site"
				title="Sign in required"
			>
				<Link
					className="text-sm underline"
					href={`/login?callbackURL=${encodeURIComponent(pathname)}`}
				>
					Sign in
				</Link>
			</StatusScreen>
		);
	}
	return (
		<StatusScreen
			code={status ?? 500}
			description={
				error.digest || ref
					? `Something went wrong on our side. (ref ${error.digest ?? ref})`
					: "Something went wrong on our side."
			}
			errorBoundary="site"
			title="Something went wrong"
		>
			<Button onClick={tryAgain} size="sm" variant="outline">
				Try again
			</Button>
		</StatusScreen>
	);
}
