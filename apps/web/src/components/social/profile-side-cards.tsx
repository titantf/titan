import type { ProfileSection } from "@hype/contracts/profile-sections";
import type { ReactNode } from "react";

import { ProfileBanHistory } from "@/components/bans/profile-ban-history";
import { TrophyShelfSlot } from "@/components/bounty-heads/trophy-shelf-slot";
import { WornCardSlot } from "@/components/worn-look/worn-card-slot";

import { ProfileCoupleCard } from "./profile-couple-card";
import { ProfileManiacCard } from "./profile-maniac-card";
import type { SideAnswers } from "./profile-side";

/** What the cards need to know of the player. */
export interface SidePlayer {
	/** Id of the Flair backdrop they wear. */
	backdrop?: string | null;
	name: string;
	/** It is the viewer's own profile. */
	own: boolean;
	steamId: string;
}

/** A section of the column's lower part (./late-sections). */
export interface LateSection {
	/** The card, when it came with the page. */
	card: ReactNode;
	id: ProfileSection;
}

/** The cards of the sections in ./profile-side; none with nothing to show. */
export function sideCards(
	{ backdrop, name, own, steamId }: SidePlayer,
	{ bans, couple, maniac, now, trophies, worn }: SideAnswers
): Partial<Record<ProfileSection, ReactNode>> {
	return {
		bans: bans?.total ? (
			<ProfileBanHistory history={bans} now={now} steamId={steamId} />
		) : null,
		couple: couple ? (
			<ProfileCoupleCard couple={couple} steamId={steamId} />
		) : null,
		maniac: maniac?.maniac.length ? (
			<ProfileManiacCard
				linkDiscord={maniac.linkDiscord}
				titles={maniac.maniac}
			/>
		) : null,
		trophies: trophies?.heads.length ? (
			<TrophyShelfSlot shelf={trophies} />
		) : null,
		worn: worn?.looks.length ? (
			<WornCardSlot
				backdrop={backdrop}
				name={name}
				own={own}
				steamId={steamId}
				worn={worn}
			/>
		) : null,
	};
}
