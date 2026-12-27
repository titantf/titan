import type { ViewerState } from "@hype/contracts/auction-rules";
import { cn } from "@hype/ui/lib/utils";
import {
	BanIcon,
	CalendarClockIcon,
	CircleAlertIcon,
	CircleCheckIcon,
	EyeIcon,
	FlagIcon,
	type LucideIcon,
	StoreIcon,
	TrophyIcon,
} from "lucide-react";

type Tone = "bad" | "calm" | "good" | "own";

const TONE: Record<Tone, string> = {
	bad: "bg-destructive/10 text-destructive",
	calm: "bg-muted text-muted-foreground",
	good: "bg-success/15 text-success",
	own: "bg-brand/15 text-brand-text",
};

const STATE: Record<
	ViewerState,
	{ Icon: LucideIcon; label: string; tone: Tone }
> = {
	cancelled: { Icon: BanIcon, label: "Cancelled", tone: "calm" },
	guest: { Icon: EyeIcon, label: "Not bidding", tone: "calm" },
	leading: { Icon: CircleCheckIcon, label: "You lead", tone: "good" },
	lost: { Icon: FlagIcon, label: "You did not win", tone: "calm" },
	outbid: { Icon: CircleAlertIcon, label: "You were outbid", tone: "bad" },
	over: { Icon: FlagIcon, label: "Ended", tone: "calm" },
	seller: { Icon: StoreIcon, label: "Your auction", tone: "own" },
	sold: { Icon: CircleCheckIcon, label: "Sold", tone: "good" },
	unsold: { Icon: FlagIcon, label: "Ended without bids", tone: "calm" },
	upcoming: {
		Icon: CalendarClockIcon,
		label: "Not started yet",
		tone: "calm",
	},
	watching: { Icon: EyeIcon, label: "Not bidding", tone: "calm" },
	won: { Icon: TrophyIcon, label: "You won", tone: "good" },
};

/**
 * Where the viewer stands in an auction, as icon and words (never colour
 * alone). `quiet` hides the two "not bidding" states, for cards and rows.
 */
export function StatePill({
	state,
	quiet = false,
	size = "default",
	className,
}: {
	state: ViewerState;
	quiet?: boolean;
	size?: "default" | "sm";
	className?: string;
}) {
	if (quiet && (state === "guest" || state === "watching")) {
		return null;
	}
	const { Icon, label, tone } = STATE[state];
	return (
		<span
			className={cn(
				"inline-flex items-center gap-1.5 whitespace-nowrap rounded-full font-semibold",
				size === "sm" ? "px-2 py-0.5 text-xs" : "px-2.5 py-1 text-sm",
				TONE[tone],
				className
			)}
		>
			<Icon
				aria-hidden="true"
				className={size === "sm" ? "size-3.5" : "size-4"}
			/>
			{label}
		</span>
	);
}
