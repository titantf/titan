import type { HistoryItem, HistoryPlayer } from "@hype/contracts/item-history";
import { Avatar, AvatarImage } from "@hype/ui/components/avatar";
import { cn } from "@hype/ui/lib/utils";
import { EyeOffIcon } from "lucide-react";
import type { CSSProperties } from "react";
import { ClassAvatarFallback } from "@/components/core/class-avatar";
import { Credits } from "@/components/core/num";
import { PlayerName } from "@/components/flair/player-name";
import { QualityDot } from "@/components/items/item-image";
import { ColouredText } from "@/components/name-tags/coloured-text";
import { profileHref } from "@/components/site/user-chip";
import { PlayerLink } from "@/components/social/profile-hover";
import { smallAvatar } from "@/lib/avatar";
import { qualityColor } from "@/lib/items";
import type { Part } from "./event-text";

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
					"inline-flex items-center gap-1 align-bottom text-muted-foreground",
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
			<Avatar className="size-5 shrink-0">
				<AvatarImage alt="" src={smallAvatar(player.avatar)} />
				<ClassAvatarFallback seed={player.name} />
			</Avatar>
			<PlayerName
				className="truncate font-semibold"
				nameColor={player.nameColor}
				steamId={player.steamId}
			>
				{player.name}
			</PlayerName>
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
			<ColouredText text={item.name} />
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
					return <HistoryPlayerChip key={key} player={part.player} />;
				}
				if ("item" in part) {
					return <HistoryItemName item={part.item} key={key} />;
				}
				return (
					<span className="font-semibold tabular-nums" key={key}>
						<Credits cents={part.credits} unit />
					</span>
				);
			})}
		</>
	);
}

/** `--q`: the quality colour, for washes and markers of one item. */
export const qualityVar = (quality: string | null | undefined) =>
	({ "--q": qualityColor(quality) }) as CSSProperties;

/**
 * The quality as a chip: a wash of the quality colour under normal ink, so
 * it reads in light and dark whatever the colour is.
 */
export function QualityChip({
	quality,
	className,
}: {
	quality: string;
	className?: string;
}) {
	return (
		<span
			className={cn(
				"inline-flex items-center gap-1.5 rounded-full bg-[color-mix(in_srgb,var(--q)_22%,transparent)] px-2.5 py-0.5 font-semibold text-xs",
				className
			)}
			style={qualityVar(quality)}
		>
			<QualityDot quality={quality} />
			{quality}
		</span>
	);
}
