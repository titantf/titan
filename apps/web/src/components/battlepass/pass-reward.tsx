import { qualityColor } from "@hype/contracts/items";
import { cn } from "@hype/ui/lib/utils";
import { CheckIcon, LockIcon } from "lucide-react";
import type { CSSProperties } from "react";
import { CurrencyIcon } from "@/components/core/currency-icon";
import { brandCardStill } from "@/components/items/brand-cards/spec";
import { ItemHover } from "@/components/items/preview/item-hover";
import { fromBasic } from "@/components/items/preview/preview-from";
import { ColouredText } from "@/components/name-tags/coloured-text";
import { SeasonBadgeArt } from "@/components/seasons/season-badge-art";
import type { SeasonLook } from "@/components/seasons/season-look";
import type { RewardState } from "./pass-look";
import type { PassReward, PassRewardKind } from "./types";

const ITEM_KINDS = new Set<PassRewardKind>(["crate", "flair", "wardrobe"]);

/**
 * One reward on the pass: a ticket stub with the reward's art above a
 * perforation and its name below. Art is the picture when there is one, else
 * drawn per kind. A rarity rim when the reward has a quality, a punched tick
 * once paid, a padlock when it waits for premium. Styles: `.bp-stub` in
 * battlepass.css. Decorative: the tier row carries the words for screen
 * readers, so the stub is hidden from them.
 */
export function PassRewardTile({
	reward,
	state,
	season,
	size = "md",
	unlocking = false,
	delayMs = 0,
	className,
}: {
	reward: PassReward | null;
	state: RewardState;
	/** For the season badge's ribbon colour. */
	season?: Pick<SeasonLook, "number" | "startsAt">;
	size?: "md" | "lg";
	/** Plays the unlock (premium just bought). */
	unlocking?: boolean;
	delayMs?: number;
	className?: string;
}) {
	if (!reward) {
		return (
			<span
				aria-hidden="true"
				className={cn("bp-stub", className)}
				data-empty=""
			>
				<span className="bp-stub-blank" />
			</span>
		);
	}
	return (
		<span
			aria-hidden="true"
			className={cn("bp-stub", className)}
			data-kind={reward.kind}
			data-quality={reward.quality ? "" : undefined}
			data-size={size}
			data-state={state}
			data-unlocking={unlocking ? "" : undefined}
			style={
				{
					"--bp-rim": reward.quality ? qualityColor(reward.quality) : undefined,
					"--bp-delay": `${delayMs}ms`,
				} as CSSProperties
			}
		>
			<span className="bp-stub-art">
				<RewardArt reward={reward} season={season} size={size} />
			</span>
			<span className="bp-stub-name">
				<ColouredText text={reward.name} />
			</span>
			{state === "claimed" ? (
				<span className="bp-stub-tick">
					<CheckIcon strokeWidth={3.5} />
				</span>
			) : null}
			{state === "locked" ? (
				<span className="bp-stub-lock">
					<LockIcon strokeWidth={2.5} />
				</span>
			) : null}
			{unlocking ? (
				<span className="bp-stub-unlock">
					<LockIcon strokeWidth={2.5} />
				</span>
			) : null}
		</span>
	);
}

/** The art for a reward: its picture, or drawn per kind. */
export function RewardArt({
	reward,
	season,
	size = "md",
}: {
	reward: Pick<PassReward, "kind" | "image" | "name" | "quality">;
	season?: Pick<SeasonLook, "number" | "startsAt">;
	size?: "sm" | "md" | "lg";
}) {
	// The currency art carries utility sizes, so its size goes in as utilities.
	const currencySize = { lg: "size-16", md: "size-12", sm: "size-10" }[size];
	if (reward.image) {
		const img = (
			// biome-ignore lint/performance/noImgElement: reward pictures come from the item CDN at arbitrary sizes.
			<img
				alt=""
				className="bp-art-img"
				decoding="async"
				draggable={false}
				height={52}
				loading="lazy"
				src={brandCardStill(reward.image, reward.name) ?? reward.image}
				width={52}
			/>
		);
		// Item rewards carry no item id, so the card shows what the pass knows.
		if (ITEM_KINDS.has(reward.kind)) {
			return <ItemHover item={fromBasic(reward)} render={img} />;
		}
		return img;
	}
	if (reward.kind === "badge" && season) {
		return (
			<span className="bp-art-badge">
				<SeasonBadgeArt
					kind="level50"
					season={season}
					size={size === "lg" ? "md" : "sm"}
				/>
			</span>
		);
	}
	if (reward.kind === "credits" || reward.kind === "xpBoost") {
		return (
			<CurrencyIcon
				className={cn("bp-art-currency scale-100", currencySize)}
				currency={reward.kind === "credits" ? "credits" : "battlepass-xp"}
			/>
		);
	}
	return <DrawnArt kind={reward.kind} />;
}

/** The season's colour, for the band on a hat or the cloth of a coat. */
const ACCENT_FILL: CSSProperties = { fill: "var(--bp-accent, #b5432f)" };

/** Hand-drawn art for the kinds without a picture. */
function DrawnArt({ kind }: { kind: PassRewardKind }) {
	switch (kind) {
		case "crate":
			return (
				<svg aria-hidden="true" className="bp-art-svg" viewBox="0 0 48 48">
					<path
						d="M8 17h32v22a2 2 0 0 1-2 2H10a2 2 0 0 1-2-2z"
						fill="#a8672f"
					/>
					<path d="M8 25.5h32M8 33.5h32" stroke="#6e3f17" strokeWidth="1.6" />
					<path
						d="M11 39 37 19"
						stroke="#7d4a1d"
						strokeLinecap="round"
						strokeWidth="3.4"
					/>
					<rect fill="#c98a4b" height="8" rx="1.6" width="36" x="6" y="10" />
					<path d="M6 14h36" stroke="#8c5523" strokeWidth="1.2" />
					<path
						d="M6 10h5v8H6zM37 10h5v8h-5zM8 36h5v5H8zM35 36h5v5h-5z"
						fill="#3b4047"
					/>
					<rect fill="#d9b14a" height="6" rx="1" width="6" x="21" y="15" />
					<circle cx="24" cy="18" fill="#3b2a06" r="1.1" />
				</svg>
			);
		case "wardrobe":
			return (
				<svg aria-hidden="true" className="bp-art-svg" viewBox="0 0 48 48">
					<path
						d="M24 13.5v-2.2a3.1 3.1 0 1 0-3.1-3.1"
						fill="none"
						stroke="#6b7480"
						strokeLinecap="round"
						strokeWidth="2"
					/>
					<path
						d="M24 13.5 7 22.5h34z"
						fill="none"
						stroke="#6b7480"
						strokeLinejoin="round"
						strokeWidth="2"
					/>
					<path
						d="M15 19.5 20.5 17h7l5.5 2.5 8 6-4.2 5.3-3.8-2.6V43H14.5V28.2l-3.8 2.6L6.5 25.5z"
						style={ACCENT_FILL}
					/>
					<path
						d="M20.5 17 24 22l3.5-5"
						fill="none"
						stroke="rgb(0 0 0 / 0.35)"
						strokeLinejoin="round"
						strokeWidth="1.6"
					/>
					<path d="M24 22v21" stroke="rgb(0 0 0 / 0.22)" strokeWidth="1.4" />
				</svg>
			);
		case "badge":
			return (
				<svg aria-hidden="true" className="bp-art-svg" viewBox="0 0 48 48">
					<path d="M17 4h14l-2 15h-10z" style={ACCENT_FILL} />
					<circle cx="24" cy="30" fill="#c0861a" r="13" />
					<circle cx="24" cy="29" fill="#f3c14b" r="11" />
					<circle
						cx="24"
						cy="29"
						fill="none"
						r="8"
						stroke="#7a520a"
						strokeDasharray="1.5 1.8"
						strokeWidth="1.4"
					/>
				</svg>
			);
		default:
			// Flair: a bowler in the season's colour band, for hats, frames and the rest.
			return (
				<svg aria-hidden="true" className="bp-art-svg" viewBox="0 0 48 48">
					<ellipse cx="24" cy="36.5" fill="#24242b" rx="19" ry="5" />
					<path d="M12.5 36V24.5a11.5 12 0 0 1 23 0V36z" fill="#34343e" />
					<path d="M12.5 29h23v5.2h-23z" style={ACCENT_FILL} />
					<path
						d="M17 17.5a9 9 0 0 1 6-3.6"
						fill="none"
						stroke="rgb(255 255 255 / 0.28)"
						strokeLinecap="round"
						strokeWidth="2.2"
					/>
					<ellipse
						cx="24"
						cy="35.4"
						fill="none"
						rx="16"
						ry="3"
						stroke="rgb(255 255 255 / 0.12)"
					/>
				</svg>
			);
	}
}
