import { cn } from "@hype/ui/lib/utils";
import {
	BotIcon,
	ChevronsUpIcon,
	CoinsIcon,
	CrosshairIcon,
	CrownIcon,
	HeartIcon,
	type LucideIcon,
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
import { type Achievement, COIN_METALS, type CoinEmblem } from "./catalog";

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
 * Where this coin's glint starts in its 9 s loop, from its name, so a row of
 * coins never flashes together.
 */
function glintDelay(name: string): string {
	let sum = 0;
	for (const ch of name) {
		sum = (sum * 31 + (ch.codePointAt(0) ?? 0)) % 9000;
	}
	return `${-sum / 1000}s`;
}

/**
 * One achievement's coin in the metal of its tier, with a reeded rim, a
 * coin's thickness, the emblem pressed into the face, a band of light that
 * crosses it, and a pip for each metal struck so far. It tilts on hover.
 * Plain CSS, no WebGL; still under reduced motion.
 * Tier -1 is unstruck: a dashed blank with the emblem as a shadow.
 * Styles: `.ach-coin` in achievements-coin.css.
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
	/** A named size, or its width in px. */
	size?: keyof typeof SIZES | number;
	/** Plays the struck-coin pop once (the toast). */
	pop?: boolean;
	className?: string;
}) {
	const metal = COIN_METALS[tier];
	const Emblem = EMBLEMS[achievement.emblem];
	const px = typeof size === "number" ? size : SIZES[size];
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
			style={
				{
					"--glint": glintDelay(achievement.name),
					"--s": `${px}px`,
				} as CSSProperties
			}
		>
			<span aria-hidden="true" className="ach-coin-face">
				<Emblem />
				{metal && px >= SIZES.md ? (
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
