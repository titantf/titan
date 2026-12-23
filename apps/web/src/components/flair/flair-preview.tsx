"use client";

import { plainText } from "@hype/contracts/colour-codes";
import type { FlairSeasonProgress } from "@hype/contracts/flair";
import {
	type FlairItem,
	type FlairKind,
	type FlairLoadout,
	flairOfKind,
	flairSourceShort,
	flairSourceText,
} from "@hype/contracts/flair-catalog";
import { listFlair } from "@hype/contracts/flair-listing";
import { Avatar, AvatarImage } from "@hype/ui/components/avatar";
import { cn } from "@hype/ui/lib/utils";

import { ClassAvatarFallback } from "@/components/core/class-avatar";
import { BannerArt, EffectArt } from "@/components/flair/art";
import { ownerAttr } from "@/components/flair/flair-model";
import { PlayerAvatar } from "@/components/flair/player-avatar";
import { PlayerName } from "@/components/flair/player-name";
import { smallAvatar } from "@/lib/avatar";
import { ProfileBanner } from "./profile-banner";

/*
 * The player's flair as others see it (the preview card and the small item
 * pictures) and the words of a locked item. Shared by the Flair settings,
 * the Loadout's look and the season rewards, without the settings controls.
 */

/** Progress toward the open season's items, by item id. */
export type SeasonProgressMap = ReadonlyMap<string, FlairSeasonProgress>;

export const seasonProgressMap = (
	list: readonly FlairSeasonProgress[] | undefined
): SeasonProgressMap => new Map((list ?? []).map((p) => [p.itemId, p]));

/**
 * Items of a kind for a picker, by the one listing rule of every flair list
 * (@hype/contracts/flair-listing): everything the player owns, plus the rest
 * except birthday hats of years still to come and season items whose season
 * has no contract on offer (no progress entry, or not open, lists none).
 */
export const listedFlairOfKind = (
	kind: FlairKind,
	owned: ReadonlySet<string>,
	progress: SeasonProgressMap | undefined
): FlairItem[] =>
	listFlair(flairOfKind(kind), {
		now: Date.now(),
		owned,
		seasonProgress: progress?.values(),
	});

/**
 * What a locked tile shows under its name: for a season item the player's
 * progress ("2 of 5 contracts", or the goal without progress), otherwise the
 * shop price or the goal of an earned item ("Play 50 h").
 */
export const lockedLabel = (
	item: FlairItem,
	progress?: FlairSeasonProgress
): string => {
	if (!item.season) {
		return flairSourceShort(item.source);
	}
	return progress
		? `${progress.done} of ${progress.need} contracts`
		: `${item.season.contracts} contracts`;
};

/** Why a locked item cannot be worn, in a sentence or two. */
export const lockedReason = (
	item: FlairItem,
	progress?: FlairSeasonProgress
): string => {
	if (!item.season) {
		return `${plainText(item.name)}: ${flairSourceText(item.source)}`;
	}
	// Only listed while its season's contracts are on offer (listFlair), so
	// the goal is one the player can work toward now.
	const goal = `${plainText(item.name)} is the ${item.season.label} season reward: complete ${item.season.contracts} ${item.season.contractsName} during the season and it is yours to keep.`;
	return progress
		? `${goal} You have completed ${progress.done} of ${progress.need}.`
		: goal;
};

/** The player whose card the section previews. */
export interface FlairSelf {
	avatar: string;
	name: string;
	nameColor?: string | null;
	steamId: string;
}

function SelfAvatar({
	self,
	className,
}: {
	self: Pick<FlairSelf, "avatar" | "name">;
	className?: string;
}) {
	return (
		<Avatar className={className}>
			{self.avatar ? (
				<AvatarImage alt="" src={smallAvatar(self.avatar)} />
			) : null}
			<ClassAvatarFallback seed={self.name} />
		</Avatar>
	);
}

/** The player's own card as others see it: header, then a list row. */
export function FlairPreview({
	loadout,
	self,
}: {
	loadout: FlairLoadout;
	self: FlairSelf;
}) {
	return (
		<div
			aria-label="Preview of your profile card"
			className="overflow-hidden rounded-2xl bg-card"
			role="img"
		>
			<ProfileBanner
				className="h-24 md:h-28"
				flair={loadout}
				steamId={self.steamId}
			/>
			<div className="relative -mt-6 flex items-end gap-3 px-4 pb-3">
				<PlayerAvatar context="profile" flair={loadout} steamId={self.steamId}>
					<SelfAvatar className="size-16 ring-4 ring-background" self={self} />
				</PlayerAvatar>
				<p className="min-w-0 truncate pb-1 font-semibold text-lg tracking-tight">
					<PlayerName
						context="profile"
						flair={loadout}
						nameColor={self.nameColor}
						steamId={self.steamId}
					>
						{self.name}
					</PlayerName>
				</p>
			</div>
			<div className="flex items-center gap-3 border-t px-4 py-3 text-sm">
				<span className="w-5 text-right font-mono text-muted-foreground text-xs tabular-nums">
					1
				</span>
				<PlayerAvatar flair={loadout} steamId={self.steamId}>
					<SelfAvatar className="size-7" self={self} />
				</PlayerAvatar>
				<PlayerName
					className="min-w-0 truncate font-medium"
					flair={loadout}
					nameColor={self.nameColor}
					steamId={self.steamId}
				>
					{self.name}
				</PlayerName>
				<span className="ml-auto font-mono text-muted-foreground text-xs tabular-nums">
					1,204
				</span>
			</div>
		</div>
	);
}

/**
 * A small picture of one item (or of "none") inside its tile. `owner` is the
 * viewer, so "Show other players' flair" never hides the tiles.
 */
export function Swatch({
	kind,
	item,
	owner,
}: {
	kind: FlairKind;
	item?: FlairItem;
	owner: string;
}) {
	const loadout: FlairLoadout = item ? { [kind]: item.id } : {};
	switch (kind) {
		case "hat":
		case "frame":
			return (
				<span className="grid h-12 place-items-end justify-center pb-1">
					<PlayerAvatar flair={loadout} steamId={owner}>
						<span className="block size-8 rounded-full bg-muted ring-1 ring-foreground/10" />
					</PlayerAvatar>
				</span>
			);
		case "backdrop":
			// A see-through figure, as the in-game look is: the backdrop shows
			// behind it. With no item the tile's own grey circle shows.
			return (
				<span className="grid h-12 place-items-center">
					<span className="rounded-full bg-muted">
						<PlayerAvatar flair={loadout} steamId={owner}>
							<span
								className={cn(
									"relative block size-9 overflow-hidden rounded-full ring-1 ring-foreground/10",
									item ? "text-white" : "text-muted-foreground"
								)}
							>
								<svg
									aria-hidden="true"
									className="block size-full"
									focusable="false"
								>
									<use href="/avatars/class/soldier.svg#s" />
								</svg>
							</span>
						</PlayerAvatar>
					</span>
				</span>
			);
		case "nameplate":
			return (
				<span className="grid h-12 place-items-center">
					<PlayerName
						className="font-medium text-xs"
						flair={loadout}
						steamId={owner}
					>
						Name
					</PlayerName>
				</span>
			);
		case "nameStyle":
			return (
				<span className="grid h-12 place-items-center">
					<PlayerName
						className="font-semibold text-base"
						flair={loadout}
						steamId={owner}
					>
						Name
					</PlayerName>
				</span>
			);
		case "banner":
		case "effect":
			return (
				<span
					className="relative block h-12 overflow-hidden rounded-md bg-gradient-to-br from-muted to-background"
					data-flair-owner={ownerAttr(owner)}
				>
					{item && kind === "banner" ? <BannerArt id={item.id} /> : null}
					{item && kind === "effect" ? (
						<>
							<span className="absolute inset-0 bg-[oklch(0.3_0.06_270)]" />
							<EffectArt id={item.id} onScreen={false} />
						</>
					) : null}
				</span>
			);
		default:
			return null;
	}
}

/** A Flair item's picture sized for an 80 px tile. */
export function FlairPicture({
	kind,
	item,
	owner,
}: {
	kind: FlairKind;
	item?: FlairItem;
	owner: string;
}) {
	return (
		<span className="block w-full">
			<Swatch item={item} kind={kind} owner={owner} />
		</span>
	);
}
