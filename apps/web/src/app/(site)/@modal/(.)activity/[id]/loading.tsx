import { Skeleton } from "@hype/ui/components/skeleton";

/** The post's shape in the dialog while it loads. */
export default function PostModalLoading() {
	return (
		<div aria-busy="true" className="flex gap-3 py-4">
			<Skeleton className="size-10 shrink-0 rounded-full" />
			<div className="flex-1 space-y-2">
				<Skeleton className="h-4 w-40" />
				<Skeleton className="h-16" />
				<Skeleton className="h-4 w-24" />
			</div>
		</div>
	);
}
