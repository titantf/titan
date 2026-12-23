import { cn } from "@hype/ui/lib/utils";

/**
 * The word "New" on something in a list that came since the player last
 * looked (#1559, hooks/use-news.ts). The look of the sidebar's "New" badge.
 */
export function NewMark({ className }: { className?: string }) {
	return (
		<span
			className={cn(
				"inline-flex h-4 shrink-0 items-center rounded-full bg-brand px-1.5 font-bold text-[10px] text-brand-foreground uppercase leading-none tracking-[0.06em]",
				className
			)}
		>
			New
		</span>
	);
}
