"use client";

import { Button } from "@hype/ui/components/button";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect } from "react";

import { StatusScreen } from "@/components/core/status-screen";
import { ApiError } from "@/lib/api-client";
import { reportClientError } from "@/lib/client-errors";
import { useBoundaryRetry } from "@/lib/use-boundary-retry";

/**
 * Errors thrown by server components arrive here as plain Errors (only a
 * digest survives in production), so server pages translate 401/403/404
 * themselves (`apiGetForPage`, `notFound()`); this boundary is the generic
 * "something broke" state with a retry. Client-side ApiErrors keep their
 * status.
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
	const tryAgain = useBoundaryRetry(reset, retry);
	const pathname = usePathname();
	useEffect(() => {
		console.error(error);
		reportClientError(error, pathname);
	}, [error, pathname]);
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
