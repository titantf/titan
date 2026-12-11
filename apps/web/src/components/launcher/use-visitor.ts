"use client";

import { useMemo, useSyncExternalStore } from "react";
import type { Visitor } from "@/lib/launcher/platforms";
import { detectVisitor, isLauncherOs } from "@/lib/launcher/platforms";

type NavigatorWithHints = Navigator & {
	userAgentData?: { platform?: string };
};

const subscribe = () => () => undefined;

/** "windows", "linux:arm", "none": a string, so the snapshot is stable. */
function readVisitorKey(): string {
	const nav = navigator as NavigatorWithHints;
	const visitor = detectVisitor({
		platform: nav.userAgentData?.platform,
		userAgent: nav.userAgent,
	});
	return `${visitor.os ?? "none"}${visitor.arm ? ":arm" : ""}`;
}

/** The server cannot know the visitor's system. */
const readServerKey = () => "";

/**
 * The visitor's system, read in the browser after hydration; null during
 * server rendering and the hydration pass, so both render the same markup.
 */
export function useVisitor(): Visitor | null {
	const key = useSyncExternalStore(subscribe, readVisitorKey, readServerKey);
	return useMemo(() => {
		if (!key) {
			return null;
		}
		const [os = "", arm] = key.split(":");
		return { arm: arm === "arm", os: isLauncherOs(os) ? os : null };
	}, [key]);
}
