import type { LucideIcon } from "lucide-react";

import { CurrencyText } from "@/components/core/currency-amount";

/** One tile of an item's links: an icon and one short word. */
export const TILE =
	"flex h-11 min-w-0 flex-col items-center justify-center gap-0.5 rounded-md px-1 text-center font-semibold text-[11px] leading-tight transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2";

export function TileFace({
	detail,
	icon: Icon,
	label,
}: {
	detail?: string;
	icon: LucideIcon;
	label: string;
}) {
	return (
		<>
			<span className="flex max-w-full items-center gap-1 tabular-nums">
				<Icon aria-hidden className="size-3.5 shrink-0" />
				{detail ? (
					<span className="truncate">
						<CurrencyText>{detail}</CurrencyText>
					</span>
				) : null}
			</span>
			<span className="max-w-full truncate">{label}</span>
		</>
	);
}
