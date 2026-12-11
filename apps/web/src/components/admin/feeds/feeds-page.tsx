"use client";

import { FeedsManager } from "./feeds-manager";
import { apiFeedsSource } from "./feeds-source";

/** The admin "News feeds" page on the staff API. */
export function FeedsPage({
	now,
}: {
	/** The server's clock at render. */
	now: number;
}) {
	return <FeedsManager now={now} source={apiFeedsSource} />;
}
