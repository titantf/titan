"use client";

import { useEffect } from "react";

import { BackLine, RecheckLine } from "@/components/core/api-down-lines";
import { FollowLine } from "@/components/core/follow-line";
import { isApiDownError } from "@/lib/api-down";
import {
	apiDownTitle,
	BACK_SOON,
	detailLine,
	UNPLANNED_TITLE,
} from "@/lib/api-down-copy";
import { reportClientError } from "@/lib/client-errors";
import { useReloadWhenApiBack } from "@/lib/use-reload-when-api-back";

/** No site styles here: system colours follow the visitor's light or dark setting. */
const BODY_STYLE = {
	alignItems: "center",
	background: "Canvas",
	color: "CanvasText",
	colorScheme: "light dark",
	display: "flex",
	flexDirection: "column",
	fontFamily: "system-ui, sans-serif",
	gap: 12,
	justifyContent: "center",
	minHeight: "100svh",
	textAlign: "center",
} as const;

const MUTED = { color: "#888", fontSize: 14, margin: 0 } as const;

/**
 * The API-down state without the site's styles (the root layout failed):
 * the same copy and re-check as components/core/api-down-screen.tsx.
 */
function GlobalApiDown() {
	const { secondsLeft, status } = useReloadWhenApiBack();
	const known = status !== null;
	const hidden = known ? undefined : ("hidden" as const);
	const detail = status === null ? null : detailLine(status);
	return (
		<>
			<h1
				style={{ fontSize: 20, fontWeight: 600, margin: 0, visibility: hidden }}
			>
				{status === null ? UNPLANNED_TITLE : apiDownTitle(status)}
			</h1>
			{detail ? <p style={{ ...MUTED, maxWidth: 448 }}>{detail}</p> : null}
			<p style={{ ...MUTED, visibility: hidden }}>
				{status === null ? BACK_SOON : <BackLine until={status.until} />}
			</p>
			<FollowLine style={MUTED} />
			<p aria-live="polite" role="status" style={{ ...MUTED, fontSize: 12 }}>
				<RecheckLine secondsLeft={secondsLeft} />
			</p>
		</>
	);
}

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
	const apiDown = isApiDownError(error);
	useEffect(() => {
		if (!apiDown) {
			reportClientError(error, window.location.pathname);
		}
	}, [apiDown, error]);
	return (
		<html lang="en">
			<body data-error-boundary="global" style={BODY_STYLE}>
				{apiDown ? (
					<GlobalApiDown />
				) : (
					<>
						<h1 style={{ fontSize: 20, fontWeight: 600 }}>
							Something went wrong
						</h1>
						{error.digest ? (
							<p style={{ color: "#888", fontSize: 14 }}>ref {error.digest}</p>
						) : null}
						<button onClick={tryAgain} type="button">
							Try again
						</button>
					</>
				)}
			</body>
		</html>
	);
}
