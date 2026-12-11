"use client";

import { useEffect } from "react";

import { reportClientError } from "@/lib/client-errors";

/** Last-resort boundary (errors in the root layout). Renders its own <html>. */
export default function GlobalError({
	error,
	retry,
}: {
	error: Error & { digest?: string };
	reset: () => void;
	retry?: () => void;
}) {
	// `reset()` alone re-renders the failed payload; `retry` refetches it
	// (the root layout failed, so without it only a reload recovers).
	const tryAgain = retry ?? (() => window.location.reload());
	useEffect(() => {
		reportClientError(error, window.location.pathname);
	}, [error]);
	return (
		<html lang="en">
			<body
				data-error-boundary="global"
				style={{
					alignItems: "center",
					display: "flex",
					flexDirection: "column",
					fontFamily: "system-ui, sans-serif",
					gap: 12,
					justifyContent: "center",
					minHeight: "100svh",
				}}
			>
				<h1 style={{ fontSize: 20, fontWeight: 600 }}>Something went wrong</h1>
				{error.digest ? (
					<p style={{ color: "#888", fontSize: 14 }}>ref {error.digest}</p>
				) : null}
				<button onClick={tryAgain} type="button">
					Try again
				</button>
			</body>
		</html>
	);
}
