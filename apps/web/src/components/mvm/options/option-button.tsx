"use client";

// One option to turn on or pick (#1618): its icon, a short label, what it
// does in the tip, and a ring with a check while it is on.

import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { CheckIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Tip } from "@/components/mvm/options/tip";
import { OptionIcon } from "./look";
import { RAFMOD_TIP, RafmodMark } from "./rafmod-mark";

const TOUCH = "max-sm:h-11 pointer-coarse:h-11";

export function OptionButton({
	disabled,
	group,
	icon,
	label,
	on,
	onClick,
	rafmod = false,
	tip,
}: {
	disabled?: boolean;
	/** The family its icon and colour come from. */
	group?: string;
	/** A picture of its own instead: a class, a skill. */
	icon?: ReactNode;
	label: string;
	on: boolean;
	onClick: () => void;
	rafmod?: boolean;
	tip?: string;
}) {
	const text = [tip, rafmod ? RAFMOD_TIP : ""].filter(Boolean).join(" ");
	return (
		<Tip text={text}>
			<Button
				aria-pressed={on}
				className={cn(
					"relative h-9 gap-2 pr-3 pl-1.5",
					TOUCH,
					on && "bg-brand/20 ring-2 ring-brand-text hover:bg-brand/30"
				)}
				disabled={disabled}
				onClick={onClick}
				variant="outline"
			>
				{icon ?? (group ? <OptionIcon group={group} /> : null)}
				{label}
				{rafmod ? <RafmodMark tip="" /> : null}
				{on ? (
					<span
						aria-hidden
						className="absolute -top-1.5 -right-1.5 flex size-4 items-center justify-center rounded-full bg-foreground text-background"
					>
						<CheckIcon className="size-3" />
					</span>
				) : null}
			</Button>
		</Tip>
	);
}
