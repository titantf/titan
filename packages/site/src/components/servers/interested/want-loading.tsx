import { Skeleton } from "@hype/ui/components/skeleton";
import { cn } from "@hype/ui/lib/utils";

const SHAPES = {
	contract: "h-9 w-40 rounded-lg",
	lobby: "mt-2 h-21 w-full bg-white/10",
	page: "h-9 w-64 max-w-full rounded-lg",
} as const;

/** The place of "I want to play this" while its code or its list comes. */
export function WantLoading({
	className,
	look,
}: {
	className?: string | undefined;
	look: keyof typeof SHAPES;
}) {
	return <Skeleton className={cn(SHAPES[look], className)} />;
}
