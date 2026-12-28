"use client";

import { cn } from "@hype/ui/lib/utils";

import { TAP_AREA } from "@/lib/tap-area";
import { toast } from "@/lib/toast";
import { tagDotColor } from "./tag-pill";
import type { Category } from "./types";

export const MAX_TAGS = 3;

/**
 * The forum's tags as buttons, to put on a thread. On phones they are 36px
 * high with 8px between the rows, so their 44px tap areas touch but never
 * overlap.
 */
export function TagSelect({
	categories,
	value,
	onChange,
}: {
	categories: Category[];
	value: string[];
	onChange: (ids: string[]) => void;
}) {
	const toggle = (id: string) => {
		if (value.includes(id)) {
			onChange(value.filter((v) => v !== id));
		} else if (value.length < MAX_TAGS) {
			onChange([...value, id]);
		} else {
			toast.error(`You can select up to ${MAX_TAGS} tags.`);
		}
	};
	return (
		<div className="flex flex-wrap gap-1.5 max-md:gap-y-[8px]">
			{categories.map((c) => {
				const active = value.includes(c.id);
				return (
					<button
						aria-pressed={active}
						className={cn(
							"inline-flex h-7 items-center gap-1.5 rounded-full px-3 text-xs transition-colors max-md:h-[36px]",
							TAP_AREA,
							active
								? "bg-foreground text-background"
								: "bg-tint text-muted-foreground hover:bg-tint-strong hover:text-foreground"
						)}
						key={c.id}
						onClick={() => toggle(c.id)}
						type="button"
					>
						<span
							aria-hidden
							className="size-1.5 rounded-full bg-current"
							style={
								active ? undefined : { backgroundColor: tagDotColor(c.color) }
							}
						/>
						{c.name}
					</button>
				);
			})}
			{categories.length === 0 ? (
				<p className="text-muted-foreground text-xs">No tags yet.</p>
			) : null}
		</div>
	);
}
