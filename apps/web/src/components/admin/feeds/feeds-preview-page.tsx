"use client";

import { useState } from "react";

import { FeedsManager } from "./feeds-manager";
import type { SampleFeedsState } from "./sample-feeds-source";
import { createSampleFeedsSource } from "./sample-feeds-source";

/** The "News feeds" page on sample data, for the gated dev preview only. */
export function FeedsPreviewPage({
	now,
	sample,
}: {
	/** The server's clock at render. */
	now: number;
	/** Which sample to show. */
	sample: SampleFeedsState;
}) {
	const [source] = useState(() => createSampleFeedsSource(now, sample));
	return <FeedsManager now={now} source={source} />;
}
