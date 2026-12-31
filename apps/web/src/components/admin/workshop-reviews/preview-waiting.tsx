import { QueryError, SkeletonList } from "@/components/site/query-state";
import { ApiError } from "@/lib/api-client";

/**
 * In place of the preview of a staff vote: still loading, why it did not load,
 * or that staff removed it since. The vote stays, and Retry would only fail.
 */
export function PreviewWaiting({
	query: { error, refetch },
}: {
	query: { error: Error | null; refetch: () => unknown };
}) {
	if (error instanceof ApiError && error.status === 404) {
		return (
			<p className="rounded-lg bg-tint px-3 py-2 text-muted-foreground text-sm">
				It does not exist any more, so there is no preview.
			</p>
		);
	}
	return error ? (
		<QueryError
			error={error}
			onRetry={() => refetch()}
			title="Couldn't load the preview"
		/>
	) : (
		<SkeletonList className="h-64" count={1} />
	);
}
