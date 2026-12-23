"use client";

// One guest in the "Everyone who came" list (#1470): their picture, name,
// level, streak and marks as the rest of the site draws them. The whole card
// is the button that lights them up in the photo (in the 3D view they cheer
// too); the picture opens their profile. A guest known only from Discord has
// the default picture and no level or streak.

import type { PlayerCard } from "@hype/contracts/social";
import type { TfClass } from "@hype/tf-stage";

import { UserAvatar } from "@/components/core/user-chip";
import { PlayerName } from "@/components/flair/player-name";
import { PlayerLevel } from "@/components/player/player-level";
import { RoleBadge } from "@/components/social/author";
import { PlayerMarks } from "@/components/social/player-marks";
import { PlayerLink } from "@/components/social/profile-hover";
import { usePlayStreak } from "@/components/streaks/play-streaks";
import { StreakChip } from "@/components/streaks/streak-fire";
import { classTitle } from "@/components/tf2/classes";

import type { GatheringGuest } from "./guests";

/** Host, the class they stand as, and who finished the pack. */
function metaOf(guest: GatheringGuest, cls: TfClass | undefined): string {
	return [
		guest.host && "Host",
		cls && classTitle(cls),
		guest.finished && "Finished",
	]
		.filter(Boolean)
		.join(" · ");
}

function GuestPicture({
	guest,
	name,
	player,
}: {
	guest: GatheringGuest;
	name: string;
	player: PlayerCard | undefined;
}) {
	const picture = (
		<UserAvatar
			className="size-10"
			user={{
				avatar: player?.avatar ?? "",
				flair: player?.flair,
				name,
				steamId: guest.steamId,
			}}
		/>
	);
	if (!guest.steamId || guest.renamed) {
		return <span className="thx-name-picture">{picture}</span>;
	}
	return (
		<PlayerLink
			aria-label={`${name}'s profile`}
			className="thx-name-picture thx-name-picture--link"
			steamId={guest.steamId}
		>
			{picture}
		</PlayerLink>
	);
}

/** The player's streak, for the days the site shows (2 and up, public only). */
function GuestStreak({
	name,
	player,
	steamId,
}: {
	name: string;
	player: PlayerCard | undefined;
	steamId: string;
}) {
	const days = usePlayStreak(steamId);
	return days > 0 ? (
		<StreakChip
			author={{
				avatar: player?.avatar ?? "",
				name,
				plus: player?.plus ?? false,
			}}
			className="h-5 px-1.5"
			days={days}
		/>
	) : null;
}

export function GuestCard({
	cheers,
	cls,
	guest,
	name,
	on,
	onPick,
	onPoint,
	player,
}: {
	/** The 3D view is on, where picking them makes them cheer. */
	cheers: boolean;
	/** The class they stand as. */
	cls: TfClass | undefined;
	guest: GatheringGuest;
	name: string;
	/** Lit up in the photo now. */
	on: boolean;
	onPick: () => void;
	onPoint: () => void;
	player: PlayerCard | undefined;
}) {
	const { steamId } = guest;
	return (
		<li className="thx-name" data-on={on}>
			<button
				aria-label={cheers ? `Make ${name} cheer` : `Find ${name} in the photo`}
				aria-pressed={on}
				className="thx-name-hit"
				onClick={onPick}
				onFocus={onPoint}
				onMouseEnter={onPoint}
				type="button"
			/>
			<GuestPicture guest={guest} name={name} player={player} />
			<div className="thx-name-body">
				<div className="thx-name-line">
					<PlayerName
						birthday={player?.birthday}
						className="thx-name-text"
						flair={player?.flair}
						nameColor={player?.nameColor}
						steamId={steamId}
						tags={player?.tags}
						title={player?.title}
					>
						{name}
					</PlayerName>
					<RoleBadge badge={player?.badge ?? null} />
					{player ? <PlayerMarks player={player} /> : null}
				</div>
				<div className="thx-name-line thx-name-line--low">
					{steamId ? (
						<>
							<PlayerLevel
								level={player?.level}
								marks={false}
								rebirths={player?.rebirths}
								steamId={steamId}
								symbol={false}
							/>
							<GuestStreak name={name} player={player} steamId={steamId} />
						</>
					) : null}
					<span className="thx-name-meta">{metaOf(guest, cls)}</span>
				</div>
			</div>
		</li>
	);
}
