// The website perks of the /plus "Try it" stage, on the parts the site draws
// them with: the emotes players uploaded in the slots you get, and your own
// profile header with your banner, your address and the Titan+ heart.
"use client";

import type { EmoteItem } from "@hype/contracts/chat";

import { useEmotes } from "@/components/chat/emote-picker";
import { EmoteImage } from "@/components/chat/emote-text";
import { PlayerName } from "@/components/flair/player-name";
import { ProfileBanner } from "@/components/flair/profile-banner";
import { PlayerPicture } from "@/components/player/player-picture";
import { CareerLevelChip } from "@/components/rebirth/career-level-chip";
import { RoleMark } from "@/components/social/role-mark";
import { useMe } from "@/hooks/use-me";

import { ChipField, TextField } from "./plus-try-options";
import {
	BANNER_MAX,
	bannerPicture,
	EMOTE_SLOTS,
	MAP_BANNERS,
	profileUrlName,
	URL_MAX,
	type WebsiteLook,
	type WebsitePerk,
} from "./plus-website";

const SLOTS = Array.from({ length: EMOTE_SLOTS.plus }, (_, slot) => slot);

/** `count` slots, filled in order; a slot without an emote stays open. */
function EmoteSlots({
	count,
	emotes,
	title,
}: {
	count: number;
	emotes: readonly EmoteItem[];
	title: string;
}) {
	return (
		<div className="space-y-2">
			<p className="font-medium text-sm">{title}</p>
			<div className="grid grid-cols-10 gap-1 sm:grid-cols-20">
				{SLOTS.slice(0, count).map((slot) => {
					const emote = emotes[slot];
					return (
						<span
							className="grid aspect-square place-items-center rounded-md bg-background"
							key={slot}
						>
							{emote ? (
								<EmoteImage
									className="size-3/4"
									name={emote.name}
									src={emote.image}
								/>
							) : null}
						</span>
					);
				})}
			</div>
		</div>
	);
}

function EmoteStage() {
	const { data, isError } = useEmotes();
	const emotes = data?.items ?? [];
	const quota = data?.quota;
	return (
		<div className="space-y-4 rounded-xl bg-muted p-4">
			<div
				aria-label={`${EMOTE_SLOTS.free} emote slots without Titan+, ${EMOTE_SLOTS.plus} with it`}
				className="space-y-4"
				role="img"
			>
				<EmoteSlots
					count={EMOTE_SLOTS.free}
					emotes={emotes}
					title={`Without Titan+: ${EMOTE_SLOTS.free}`}
				/>
				<EmoteSlots
					count={EMOTE_SLOTS.plus}
					emotes={emotes}
					title={`With Titan+: ${EMOTE_SLOTS.plus}`}
				/>
			</div>
			{quota ? (
				<p className="text-muted-foreground text-xs">
					You use {quota.used} of your {quota.limit} slots.
				</p>
			) : null}
			{isError ? (
				<p className="text-muted-foreground text-xs">
					The emotes did not load, so the slots are open.
				</p>
			) : null}
		</div>
	);
}

/** The top of your profile, and for the badge your line in chat. */
function ProfileStage({
	look,
	perk,
}: {
	look: WebsiteLook;
	perk: Exclude<WebsitePerk, "100 emote slots">;
}) {
	const { data: me } = useMe();
	const profile = me?.profile;
	const name = profile?.name ?? "You";
	const steamId = profile?.steamId;
	const level = me?.level ?? 1;
	const player = { avatar: profile?.avatar, name, steamId };
	const shownName = (context: "list" | "profile") => (
		<PlayerName
			className="min-w-0 truncate"
			context={context}
			nameColor={profile?.nameColor}
			steamId={steamId}
		>
			{name}
		</PlayerName>
	);
	const chip = (
		<CareerLevelChip
			level={level}
			name={name}
			rebirths={me?.rebirths}
			steamId={steamId}
		/>
	);
	return (
		<div className="overflow-hidden rounded-xl bg-muted">
			<ProfileBanner
				background={
					perk === "Custom banner" ? bannerPicture(look.banner) : null
				}
				className={perk === "Custom banner" ? "h-40 sm:h-56" : "h-24 sm:h-28"}
				steamId={steamId}
			/>
			<div className="px-4 pb-4 sm:px-6">
				<div className="relative -mt-10 w-fit rounded-full bg-muted p-1">
					<PlayerPicture
						className="size-20"
						context="profile"
						player={player}
					/>
				</div>
				<p className="mt-2 flex min-w-0 items-center gap-2 font-bold text-2xl leading-tight tracking-tight">
					{shownName("profile")}
					<RoleMark className="size-4" kind="plus" />
					{chip}
				</p>
				{perk === "Custom URL" ? (
					<p className="mt-1 break-all text-base">
						<span className="text-muted-foreground">titan.tf/p/</span>
						<span className="font-semibold">{look.url || "yourname"}</span>
						{steamId ? (
							<span className="mt-0.5 block text-muted-foreground text-sm">
								Instead of titan.tf/u/{steamId}
							</span>
						) : null}
					</p>
				) : null}
				{perk === "Titan+ badge" ? (
					<div className="mt-4 flex min-w-0 items-start gap-3 rounded-lg bg-background p-3">
						<PlayerPicture player={player} />
						<div className="min-w-0">
							<p className="flex min-w-0 items-center gap-1.5 font-medium text-sm">
								{shownName("list")}
								<RoleMark kind="plus" />
								{chip}
							</p>
							<p className="text-sm">gg</p>
						</div>
					</div>
				) : null}
			</div>
		</div>
	);
}

export function WebsiteStage({
	look,
	perk,
}: {
	look: WebsiteLook;
	perk: WebsitePerk;
}) {
	return perk === "100 emote slots" ? (
		<EmoteStage />
	) : (
		<ProfileStage look={look} perk={perk} />
	);
}

/** What the banner and the address let you change. */
export function WebsiteOptions({
	look,
	onLook,
	perk,
}: {
	look: WebsiteLook;
	onLook: (look: WebsiteLook) => void;
	perk: "Custom banner" | "Custom URL";
}) {
	if (perk === "Custom URL") {
		return (
			<TextField
				id="plus-try-url"
				label="Your address after titan.tf/p/"
				maxLength={URL_MAX}
				onChange={(value) => onLook({ ...look, url: profileUrlName(value) })}
				value={look.url}
			/>
		);
	}
	const setBanner = (banner: string) =>
		onLook({ ...look, banner: banner.trim() });
	const map = MAP_BANNERS.some(({ value }) => value === look.banner);
	return (
		<>
			<ChipField
				label="A TF2 map"
				onChange={setBanner}
				options={MAP_BANNERS}
				value={look.banner}
			/>
			<TextField
				id="plus-try-banner"
				label="Or the link of any picture (https)"
				maxLength={BANNER_MAX}
				onChange={setBanner}
				value={map ? "" : look.banner}
			/>
		</>
	);
}
