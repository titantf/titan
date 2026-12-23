"use client";

import { isRoleMarkTitleKey } from "@hype/contracts/title-keys";
import {
	createHoverCardHandle,
	HoverCard,
	HoverCardContent,
	HoverCardTrigger,
} from "@hype/ui/components/hover-card";
import dynamic from "next/dynamic";
import { useRef } from "react";

import { PlayerName } from "@/components/flair/player-name";
import { PlayerLevel } from "@/components/player/player-level";
import { PlayerPicture } from "@/components/player/player-picture";
import { openProfileSheet } from "@/components/social/profile-sheet-store";
import { readableColor } from "@/lib/name-color";

import type { MentionCandidate } from "./use-mention-search";

/** Hover a row this long before its player's card opens. */
const OPEN_DELAY_MS = 400;
const CLOSE_DELAY_MS = 150;
/** Touch: hold a row this long to open the player's sheet instead of picking. */
const LONG_PRESS_MS = 450;

/** One card for every row of the list, beside the list (not over it). */
const rowCard = createHoverCardHandle<string>();

const ProfileHoverBody = dynamic(
	() =>
		import("@/components/social/profile-hover-body").then(
			(m) => m.ProfileHoverBody
		),
	{ ssr: false }
);

/**
 * The player card of the row under the pointer (#1224): the same card a
 * player's name opens anywhere, to the side of the list. Mount it once with
 * the list.
 */
export function MentionRowCard() {
	return (
		<HoverCard handle={rowCard}>
			{({ payload }) => (
				<HoverCardContent
					align="start"
					className="w-72 rounded-2xl p-4 shadow-lg"
					side="right"
					sideOffset={12}
				>
					{payload ? <ProfileHoverBody steamId={payload} /> : null}
				</HoverCardContent>
			)}
		</HoverCard>
	);
}

/**
 * Who they are at a glance: why they are suggested, else their handle and
 * the title they wear (a role is the symbol beside the name, #1502).
 */
function RowHint({ player }: { player: MentionCandidate }) {
	const title = isRoleMarkTitleKey(player.title?.key)
		? undefined
		: player.title?.name;
	// Why a suggestion is offered ("Commented on your post", #1056).
	if (player.reason) {
		return (
			<span className="truncate text-muted-foreground text-xs">
				{player.reason}
			</span>
		);
	}
	if (!(player.username || title)) {
		return null;
	}
	return (
		<span className="flex min-w-0 items-center gap-1.5 truncate text-muted-foreground text-xs">
			{player.username ? <span>@{player.username}</span> : null}
			{player.username && title ? <span aria-hidden="true">·</span> : null}
			{title ? (
				<span style={{ color: readableColor(player.title?.color) }}>
					{title}
				</span>
			) : null}
		</span>
	);
}

/**
 * One player in the @ picker (#1224): picture, display name in their colours,
 * level, handle and title. Hovering it opens their card beside the list; on a
 * phone, holding it opens their profile sheet, and a tap picks them.
 */
export function MentionRow({
	active,
	id,
	onHover,
	onPick,
	player,
}: {
	active: boolean;
	id: string;
	onHover: () => void;
	onPick: () => void;
	player: MentionCandidate;
}) {
	const timer = useRef<number | null>(null);
	const held = useRef<boolean>(false);
	const cancel = () => {
		if (timer.current !== null) {
			window.clearTimeout(timer.current);
			timer.current = null;
		}
	};
	return (
		<HoverCardTrigger
			aria-selected={active}
			className="flex min-h-12 w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left text-sm outline-none aria-selected:bg-accent aria-selected:text-accent-foreground"
			closeDelay={CLOSE_DELAY_MS}
			delay={OPEN_DELAY_MS}
			handle={rowCard}
			id={id}
			onClick={(event) => {
				event.preventDefault();
				if (held.current) {
					held.current = false;
					return;
				}
				onPick();
			}}
			onContextMenu={(event) => {
				if (held.current || timer.current !== null) {
					event.preventDefault();
				}
			}}
			onPointerMove={onHover}
			onTouchCancel={cancel}
			onTouchEnd={cancel}
			onTouchMove={cancel}
			onTouchStart={() => {
				held.current = false;
				cancel();
				timer.current = window.setTimeout(() => {
					timer.current = null;
					held.current = openProfileSheet(player.steamId);
				}, LONG_PRESS_MS);
			}}
			payload={player.steamId}
			render={<button tabIndex={-1} type="button" />}
			role="option"
		>
			<PlayerPicture className="size-8 shrink-0" player={player} />
			<span className="flex min-w-0 flex-1 flex-col gap-0.5">
				<span className="flex min-w-0 items-center gap-1.5">
					<PlayerName
						className="min-w-0 truncate font-medium"
						flair={player.flair}
						nameColor={player.nameColor}
						steamId={player.steamId}
						tags={player.tags}
					>
						{player.name}
					</PlayerName>
					<PlayerLevel
						level={player.level}
						rebirths={player.rebirths}
						steamId={player.steamId}
					/>
					{player.online ? (
						<span
							aria-label="Online now"
							className="size-2 shrink-0 rounded-full bg-emerald-500"
							role="img"
							title="Online now"
						/>
					) : null}
				</span>
				<RowHint player={player} />
			</span>
		</HoverCardTrigger>
	);
}
