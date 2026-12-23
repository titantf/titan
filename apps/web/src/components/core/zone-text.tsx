"use client";

import { useShownZone } from "@/hooks/use-viewer-zone";

/**
 * Text built from a time in the viewer's zone, for a page the server renders
 * too. The server prints UTC, and React keeps that text when it takes over
 * (#1476), so the span is drawn anew, by its key, once the viewer's zone is
 * known. A plain moment is `ViewerDate`.
 */
export function ZoneText({
	children,
	className,
}: {
	/** Makes the text; called again in the viewer's zone. */
	children: () => string;
	className?: string;
}) {
	const zone = useShownZone();
	return (
		<span className={className} key={zone} suppressHydrationWarning>
			{children()}
		</span>
	);
}
