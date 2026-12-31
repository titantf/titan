import { QueryError } from "@/components/site/query-state";

/**
 * A staff list or panel that did not load: the site's own error card, filled
 * like the panels around it. The one error card of the staff console.
 */
export function LoadError({
	title,
	error,
	onRetry,
}: {
	title: string;
	error: unknown;
	onRetry: () => void;
}) {
	return (
		<QueryError
			className="rounded-xl bg-card"
			error={error}
			onRetry={onRetry}
			title={title}
		/>
	);
}
