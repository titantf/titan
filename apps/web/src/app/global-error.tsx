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
import {
	continueWithSteam,
	FULL_SIGN_IN_LABEL,
	FULL_SIGN_IN_LINE,
	needsFullSignIn,
} from "@/lib/full-sign-in";
import { isStaleBuildError, reloadForNewBuild } from "@/lib/stale-build";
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

/** A page the in-game sign-in may not open (#1561), without the site's styles. */
function GlobalFullSignIn() {
	return (
		<>
			<h1 style={{ fontSize: 20, fontWeight: 600 }}>{FULL_SIGN_IN_LINE}</h1>
			<button onClick={() => continueWithSteam()} type="button">
				{FULL_SIGN_IN_LABEL}
			</button>
		</>
	);
}

/** A bug: its ref and a retry. */
function GlobalFailure({
	digest,
	onRetry,
}: {
	digest?: string;
	onRetry: () => void;
}) {
	return (
		<>
			<h1 style={{ fontSize: 20, fontWeight: 600 }}>Something went wrong</h1>
			{digest ? (
				<p style={{ color: "#888", fontSize: 14 }}>ref {digest}</p>
			) : null}
			<button onClick={onRetry} type="button">
				Try again
			</button>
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
	const stale = isStaleBuildError(error);
	const tryAgain =
		(stale ? undefined : retry) ?? (() => window.location.reload());
	const apiDown = isApiDownError(error);
	const fullSignIn = needsFullSignIn(error);
	useEffect(() => {
		// An old build's missing code file: reload once, and report it only
		// when it is back after that.
		if (reloadForNewBuild(error)) {
			return;
		}
		if (!(apiDown || fullSignIn)) {
			reportClientError(error, window.location.pathname);
		}
	}, [apiDown, error, fullSignIn]);
	let screen = <GlobalFailure digest={error.digest} onRetry={tryAgain} />;
	if (fullSignIn) {
		screen = <GlobalFullSignIn />;
	} else if (apiDown) {
		screen = <GlobalApiDown />;
	}
	return (
		<html lang="en">
			<body data-error-boundary="global" style={BODY_STYLE}>
				{screen}
			</body>
		</html>
	);
}
