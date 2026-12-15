"use client";

// Keeping another player's loadout: a bookmark with the number of players
// who kept it. Pressed while it is in the viewer's saved list. Signed out it
// is the way to Steam sign-in and back; on the viewer's own loadout it is the
// number alone.

import { Button, buttonVariants } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { BookmarkIcon } from "lucide-react";
import { useState } from "react";
import { Num } from "@/components/core/num";
import { countLabel } from "@/lib/format";
import { steamSignInUrl } from "@/lib/steam-sign-in";
import { useSaveToggle } from "./loadout-queries";

export type SaveViewer = "owner" | "signed-in" | "signed-out";

/** How many players kept a loadout, where there is nothing to press. */
export function SaveCount({
	className,
	count,
}: {
	className?: string;
	count: number;
}) {
	return (
		<span
			className={cn(
				"inline-flex h-7 shrink-0 items-center gap-1 px-1 text-[0.8rem] text-muted-foreground",
				className
			)}
			title={countLabel(count, "save")}
		>
			<BookmarkIcon aria-hidden className="size-3.5" />
			<span className="tabular-nums">
				<Num value={count} />
			</span>
			<span className="sr-only"> saves</span>
		</span>
	);
}

export function SaveToggle({
	backTo,
	className,
	count,
	name,
	saved,
	slug,
	viewer,
}: {
	/** Where Steam sign-in returns to. */
	backTo: string;
	className?: string;
	count: number;
	name: string;
	saved: boolean;
	slug: string;
	viewer: SaveViewer;
}) {
	const toggle = useSaveToggle();
	// What the server last answered for this card, over what its list row said.
	const [answered, setAnswered] = useState<{
		count: number;
		saved: boolean;
	} | null>(null);
	const kept = answered?.saved ?? saved;
	const total = answered?.count ?? count;
	const saves = countLabel(total, "save");
	const mark = (
		<>
			<BookmarkIcon
				aria-hidden
				className={kept ? "fill-current" : undefined}
				data-icon="inline-start"
			/>
			<span className="tabular-nums">
				<Num value={total} />
			</span>
		</>
	);

	if (viewer === "owner") {
		return <SaveCount className={className} count={total} />;
	}
	if (viewer === "signed-out") {
		return (
			<a
				aria-label={`Sign in to save ${name}, ${saves}`}
				className={cn(
					buttonVariants({ size: "sm", variant: "outline" }),
					"shrink-0",
					className
				)}
				href={steamSignInUrl(backTo)}
			>
				{mark}
			</a>
		);
	}
	return (
		<Button
			aria-label={
				kept ? `Remove ${name} from your saved loadouts` : `Save ${name}`
			}
			aria-pressed={kept}
			className={cn(
				"shrink-0 aria-pressed:bg-primary aria-pressed:text-primary-foreground",
				className
			)}
			disabled={toggle.isPending}
			onClick={() =>
				toggle.mutate(
					{ saved: !kept, slug },
					{
						onSuccess: (state) =>
							setAnswered({ count: state.saveCount, saved: state.saved }),
					}
				)
			}
			size="sm"
			title={saves}
			variant="outline"
		>
			{mark}
		</Button>
	);
}
