import { cn } from "@hype/ui/lib/utils";
import { ChevronRightIcon, PawPrintIcon } from "lucide-react";
import Link from "next/link";

/** Over the pets in the main inventory: they have a page of their own (#4585). */
export function MyPetsLink({ className }: { className?: string }) {
	return (
		<Link
			className={cn(
				"flex items-center gap-3 rounded-xl bg-card px-4 py-3 text-sm transition hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
				className
			)}
			href="/pets/mine"
		>
			<PawPrintIcon aria-hidden="true" className="size-5 shrink-0" />
			<span className="min-w-0 flex-1">
				<span className="block font-semibold">My pets</span>
				<span className="block text-muted-foreground">
					Search, feed, send out and sell your pets on one page.
				</span>
			</span>
			<ChevronRightIcon aria-hidden="true" className="size-4 shrink-0" />
		</Link>
	);
}
