"use client";

import { RelativeTime } from "@/components/site/relative-time";
import { errorMessage } from "@/lib/error-message";

/**
 * Said above values of a server's machine when the last read failed: they are
 * from the read before it. Goes away with the next read that works.
 */
export function StaleNote({
	read,
}: {
	read: { dataUpdatedAt: number; error: unknown };
}) {
	return read.error ? (
		<p className="rounded-lg bg-warning/15 p-3 text-sm" role="status">
			{errorMessage(read.error, "The machine does not answer right now.")} What
			you see here is from{" "}
			<RelativeTime date={read.dataUpdatedAt} past withTitle />. This page keeps
			trying.
		</p>
	) : null;
}
