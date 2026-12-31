"use client";

import { useRouter } from "next/navigation";

import { QueryError } from "@/components/site/query-state";

/** In place of the earned titles, whose list the server could not read. */
export function EarnedTitlesFailed() {
	const router = useRouter();
	return (
		<QueryError
			className="mt-10 border border-dashed"
			onRetry={() => router.refresh()}
			title="Couldn't load the earned titles"
		/>
	);
}
