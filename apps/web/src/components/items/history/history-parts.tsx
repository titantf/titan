import { shownName } from "@hype/contracts/colour-codes";
import type { HistoryItem, HistoryPlayer } from "@hype/contracts/item-history";
import { cn } from "@hype/ui/lib/utils";
import { EyeOffIcon } from "lucide-react";
import { CurrencyAmount } from "@/components/core/currency-amount";
import { PlayerName } from "@/components/flair/player-name";
import { QualityDot } from "@/components/items/item-image";
import { ColouredText } from "@/components/name-tags/coloured-text";
import { PlayerPicture } from "@/components/player/player-picture";
import { PlayerBadges } from "@/components/player/row-badges";
import { profileHref } from "@/components/site/user-chip";
import { PlayerLink } from "@/components/social/profile-hover";
import type { Part } from "./event-text";

/**
 * For a player inside a sentence: the name on the line of the words around it,
 * and room for a hat or a frame, which stands out past the picture (#5348).
 */
export const IN_SENTENCE = "ml-1 align-[-0.5em]";

/**
 * A player in a history or feed row. A private profile or inventory the
 * viewer may not see has no name, picture or link; one the viewer may see
 * (their own, or any for staff) keeps its name and says that others do not
 * see it.
 */
export function HistoryPlayerChip({
	player,
	className,
}: {
	player: HistoryPlayer;
	className?: string;
}) {
	const href = profileHref(player.steamId);
	if (player.private && !href) {
		return (
			<span
				className={cn(
					"inline-flex h-6 items-center gap-1 align-bottom text-muted-foreground",
					className
				)}
			>
				<EyeOffIcon aria-hidden="true" className="size-3.5 shrink-0" />
				{player.name}
			</span>
		);
	}
	const face = (
		<>
			<PlayerPicture className="size-5" player={player} />
			<PlayerName
				className="truncate font-semibold"
				nameColor={player.nameColor}
				steamId={player.steamId}
			>
				{player.name}
			</PlayerName>
			<PlayerBadges steamId={player.steamId} />
		</>
	);
	const chip =
		"inline-flex min-w-0 max-w-full items-center gap-1.5 align-bottom";
	return (
		<>
			{href ? (
				<PlayerLink
					className={cn(chip, "hover:underline", className)}
					href={href}
					steamId={player.steamId ?? ""}
				>
					{face}
				</PlayerLink>
			) : (
				<span className={cn(chip, className)}>{face}</span>
			)}
			{player.private ? (
				<span className="text-muted-foreground text-xs">
					{" "}
					(private, hidden from others)
				</span>
			) : null}
		</>
	);
}

/** An item named in a sentence: its quality colour as a dot, then the name. */
export function HistoryItemName({ item }: { item: HistoryItem }) {
	return (
		<span className="inline-flex items-center gap-1.5 align-bottom font-semibold">
			<QualityDot quality={item.quality} />
			<ColouredText text={shownName(item)} />
		</span>
	);
}

/** A sentence of the wording modules, with players and items as chips. */
export function Sentence({ parts }: { parts: readonly Part[] }) {
	return (
		<>
			{parts.map((part, index) => {
				const key = `part-${index}`;
				if (typeof part === "string") {
					return <span key={key}>{part}</span>;
				}
				if ("player" in part) {
					return (
						<HistoryPlayerChip
							className={IN_SENTENCE}
							key={key}
							player={part.player}
						/>
					);
				}
				if ("item" in part) {
					return <HistoryItemName item={part.item} key={key} />;
				}
				return (
					<CurrencyAmount
						amount={part.credits}
						className="font-semibold"
						currency="credits"
						key={key}
					/>
				);
			})}
		</>
	);
}
