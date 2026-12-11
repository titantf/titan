import { cn } from "@hype/ui/lib/utils";
import type { LucideIcon } from "lucide-react";
import {
	BotIcon,
	ChevronsUpIcon,
	CoinsIcon,
	CrosshairIcon,
	CrownIcon,
	HeartIcon,
	MegaphoneIcon,
	MessageCircleIcon,
	MessagesSquareIcon,
	ScrollTextIcon,
	ThumbsUpIcon,
	TicketIcon,
	TimerIcon,
	TrophyIcon,
	VaultIcon,
	WrenchIcon,
} from "lucide-react";
import type { CSSProperties } from "react";
import type { Achievement, CoinEmblem } from "./catalog";
import { COIN_METALS } from "./catalog";

const EMBLEMS: Record<CoinEmblem, LucideIcon> = {
	coins: CoinsIcon,
	comment: MessageCircleIcon,
	crosshair: CrosshairIcon,
	crown: CrownIcon,
	heart: HeartIcon,
	ladder: ChevronsUpIcon,
	megaphone: MegaphoneIcon,
	robot: BotIcon,
	scroll: ScrollTextIcon,
	threads: MessagesSquareIcon,
	thumb: ThumbsUpIcon,
	ticket: TicketIcon,
	timer: TimerIcon,
	trophy: TrophyIcon,
	vault: VaultIcon,
	wrench: WrenchIcon,
};

const SIZES = { xs: 28, sm: 36, md: 56, lg: 76, xl: 112 } as const;

/**
 * One achievement's coin in the metal of its tier, with a reeded edge, the
 * emblem pressed into the face and a pip for each metal struck so far.
 * Tier -1 is unstruck: a dashed blank with the emblem as a shadow.
 * Styles: `.ach-coin` in achievements.css.
 */
export function AchievementCoin({
	achievement,
	tier,
	size = "md",
	pop = false,
	className,
}: {
	achievement: Pick<Achievement, "emblem" | "name">;
	/** -1 unstruck, then 0 Bronze to 3 Australium. */
	tier: number;
	size?: keyof typeof SIZES;
	/** Plays the struck-coin pop once (the toast). */
	pop?: boolean;
	className?: string;
}) {
	const metal = COIN_METALS[tier];
	const Emblem = EMBLEMS[achievement.emblem];
	return (
		<span
			aria-label={
				metal
					? `${achievement.name}, ${metal.name}`
					: `${achievement.name}, not struck yet`
			}
			className={cn("ach-coin", className)}
			data-pop={pop ? "" : undefined}
			data-tier={metal?.id ?? "none"}
			role="img"
			style={{ "--s": `${SIZES[size]}px` } as CSSProperties}
		>
			<span aria-hidden="true" className="ach-coin-face">
				<Emblem />
				{metal && SIZES[size] >= SIZES.md ? (
					<span className="ach-coin-pips">
						{COIN_METALS.map((m, i) => (
							<i data-on={i <= tier ? "" : undefined} key={m.id} />
						))}
					</span>
				) : null}
			</span>
		</span>
	);
}
