import { cn } from "@hype/ui/lib/utils";
import type { Ref } from "react";

// The looks of "New", for the website and Titan Desktop: the word, a mark for
// an icon and the small dot of a row that leads to something new.

/**
 * The word "New" on something in a list that came since the player last
 * looked (#1559, hooks/use-news.ts), and on a page or setting that is new
 * itself (#2914). `id` is the one its mark is saved under, if it has one.
 */
export function NewMark({
	className,
	id,
	ref,
}: {
	className?: string;
	id?: string;
	ref?: Ref<HTMLSpanElement>;
}) {
	return (
		<span
			className={cn(
				"inline-flex h-4 shrink-0 items-center rounded-full bg-brand px-1.5 font-bold text-[10px] text-brand-foreground uppercase leading-none tracking-[0.06em]",
				className
			)}
			data-new-badge={id}
			ref={ref}
		>
			New
		</span>
	);
}

/** On an icon, where there is no room for the word: its row says it in words. */
export function NewDot({ className, id }: { className?: string; id?: string }) {
	return (
		<span
			aria-hidden="true"
			className={cn("block size-2.5 rounded-full bg-brand", className)}
			data-new-badge={id}
		/>
	);
}

/** After the name of a row that is not new itself: something under it is. */
export function NewInside({ className }: { className?: string }) {
	return (
		<span className={cn("inline-flex shrink-0 items-center", className)}>
			<span
				aria-hidden="true"
				className="block size-1.5 rounded-full bg-brand"
				data-new-inside=""
			/>
			<span className="sr-only">, New inside</span>
		</span>
	);
}
