"use client";

import { useEffect, useState } from "react";
import { Num } from "@/components/core/num";

import { api } from "@/lib/api-client";

import type { ViewResponse } from "./types";

/**
 * Shows the view counter and records this reader's view once after mount
 * (`POST …/view`). Detail GETs are side-effect free, so SSR re-renders,
 * prefetches and crawlers no longer inflate the count.
 */
export function ViewCount({
	endpoint,
	initial,
}: {
	endpoint: string;
	initial: number;
}) {
	const [count, setCount] = useState(initial);
	useEffect(() => {
		let cancelled = false;
		api
			.post<ViewResponse>(endpoint, undefined, { idempotencyKey: false })
			.then((res) => {
				if (!cancelled) {
					setCount(res.viewCount);
				}
			})
			.catch(() => {
				// Counting a view is best effort; keep the server-rendered count.
			});
		return () => {
			cancelled = true;
		};
	}, [endpoint]);
	return <Num value={count} />;
}
