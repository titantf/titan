import { normalizeQuality, qualityColor } from "@hype/contracts/items";
import { cn } from "@hype/ui/lib/utils";
import {
	CalendarXIcon,
	CheckIcon,
	ChevronsRightIcon,
	GiftIcon,
	LockIcon,
	type LucideIcon,
} from "lucide-react";
import type { CSSProperties, ReactNode } from "react";
import { REWARD_MARK, type RewardState } from "./pass-look";
import "@/battlepass.css";

/** The icon in front of each state's word. */
const MARK_ICON: Record<RewardState, LucideIcon | null> = {
	claimable: GiftIcon,
	claimed: CheckIcon,
	empty: null,
	locked: LockIcon,
	missed: CalendarXIcon,
	next: ChevronsRightIcon,
	upcoming: LockIcon,
};

/**
 * A battle pass reward as a card (#1335): a frame in the item's rarity, a lit
 * stage for the art and a name plate with the rarity's word over the name.
 * Currency rewards show the amount large with its unit under it. Where it
 * stands for the player is a chip in the top left corner, always an icon and a
 * word ("Earned", "Locked", "Missed"), so no state is told by colour alone; the
 * card itself is bright once earned, dimmed while locked and grey once missed.
 * Styles: `.bp-stub` in battlepass-stubs.css. Decorative: the parent carries
 * the words for screen readers.
 */
export function RewardCard({
	art,
	name,
	amount,
	quality,
	state,
	size = "md",
	unlocking = false,
	delayMs = 0,
	className,
}: {
	art: ReactNode;
	name: ReactNode;
	/** A currency reward: its amount and unit, in place of the name. */
	amount?: { unit: string; value: string } | null;
	/** Item rarity, if any. */
	quality?: string | null;
	/** Undefined: plain, for a visitor who is not signed in. */
	state?: RewardState;
	size?: "md" | "lg";
	/** Plays the unlock (premium just bought). */
	unlocking?: boolean;
	delayMs?: number;
	className?: string;
}) {
	return (
		<span
			aria-hidden="true"
			className={cn("bp-stub", className)}
			data-quality={quality ? "" : undefined}
			data-size={size}
			data-state={state}
			data-unlocking={unlocking ? "" : undefined}
			style={
				{
					"--bp-delay": `${delayMs}ms`,
					"--bp-rim": quality ? qualityColor(quality) : undefined,
				} as CSSProperties
			}
		>
			<span className="bp-stub-body">
				<span className="bp-stub-stage">
					<span className="bp-stub-art">{art}</span>
				</span>
				<span className="bp-stub-plate">
					{amount ? (
						<>
							<span className="bp-stub-amount">{amount.value}</span>
							<span className="bp-stub-word">{amount.unit}</span>
						</>
					) : (
						<>
							{quality ? (
								<span className="bp-stub-word">
									{normalizeQuality(quality) ?? "Common"}
								</span>
							) : null}
							<span className="bp-stub-name">{name}</span>
						</>
					)}
				</span>
			</span>
			{state ? <StateMark state={state} /> : null}
			{unlocking ? (
				<span className="bp-stub-unlock">
					<LockIcon strokeWidth={2.5} />
				</span>
			) : null}
		</span>
	);
}

/** The chip that says where the reward stands: an icon and a word. */
function StateMark({ state }: { state: RewardState }) {
	const Icon = MARK_ICON[state];
	return Icon ? (
		<span className="bp-stub-mark">
			<Icon strokeWidth={3} />
			{REWARD_MARK[state]}
		</span>
	) : null;
}
