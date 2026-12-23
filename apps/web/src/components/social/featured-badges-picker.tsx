"use client";

// Choose the medals, level badges and achievements of your profile header's
// badge row and their order (#1430).
import {
	FEATURED_BADGES_MAX,
	FEATURED_BADGES_PATH,
	type FeaturedBadgesSettings,
	featuredBadgeId,
} from "@hype/contracts/featured-badges";
import { useMutation } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { type ReactNode, useMemo } from "react";

import { ACHIEVEMENTS, COIN_METALS } from "@/components/achievements/catalog";
import { AchievementCoin } from "@/components/achievements/coin";
import { staffLadder } from "@/components/badges/staff-levels-model";
import { errorMessage } from "@/components/core/use-settings";
import type { MedalSources } from "@/components/inventory/medals/medal-catalog";
import { MedalArt3D } from "@/components/inventory/medals/medal-model";
import { StaffLevelBadge } from "@/components/progression/staff-level-badge";
import { api } from "@/lib/api-client";
import { toast } from "@/lib/toast";

import { type FeaturedOption, FeaturedPicker } from "./featured-picker";
import { earnedMedals } from "./profile-medals-model";
import { type StaffLevels, staffShelves } from "./profile-medals-staff";
import { useProfileMedals } from "./use-profile-medals";

/** A struck coin: the achievement and its metal, 0 Bronze to 3 Australium. */
export interface PickerCoin {
	id: string;
	tier: number;
}

/** A badge's picture in the picker (px). */
const ART = 36;

/** The name stands beside it, so the picture says nothing itself. */
const art = (picture: ReactNode) => (
	<span aria-hidden="true" className="grid size-10 shrink-0 place-items-center">
		{picture}
	</span>
);

function coinOptions(coins: readonly PickerCoin[]): FeaturedOption[] {
	return coins.flatMap(({ id, tier }) => {
		const achievement = ACHIEVEMENTS.find((a) => a.id === id);
		return achievement
			? {
					art: art(
						<AchievementCoin achievement={achievement} size={ART} tier={tier} />
					),
					detail: COIN_METALS[tier]?.name,
					group: "Achievements",
					id: featuredBadgeId("coin", id),
					label: achievement.name,
				}
			: [];
	});
}

function levelOptions(levels: StaffLevels): FeaturedOption[] {
	return staffShelves(levels).flatMap(({ source }) => {
		const ladder = staffLadder(source);
		const step = ladder.steps[ladder.current];
		return step
			? {
					art: art(<StaffLevelBadge {...step.target} decorative size={ART} />),
					detail: ladder.title,
					group: "Levels",
					id: featuredBadgeId("level", source.kind),
					label: step.caption,
				}
			: [];
	});
}

const medalOptions = (sources: MedalSources): FeaturedOption[] =>
	earnedMedals(sources).map(({ group, medal }) => ({
		art: art(<MedalArt3D art={medal.art} calm size={ART} />),
		detail: medal.detail ?? undefined,
		group: group.title,
		id: featuredBadgeId("medal", medal.id),
		label: medal.name,
	}));

export function FeaturedBadgesPicker({
	coins,
	levels,
	onOpenChange,
	open,
	saved,
	steamId,
}: {
	/** The achievements with a coin struck. */
	coins: readonly PickerCoin[];
	levels: StaffLevels;
	onOpenChange: (open: boolean) => void;
	open: boolean;
	/** The saved choice; empty: automatic. */
	saved: readonly string[];
	steamId: string;
}) {
	const router = useRouter();
	const { failed, refetch, sources } = useProfileMedals(steamId, open);
	const options = useMemo(
		() =>
			sources
				? [
						...coinOptions(coins),
						...levelOptions(levels),
						...medalOptions(sources),
					]
				: null,
		[coins, levels, sources]
	);
	const save = useMutation({
		mutationFn: (badges: string[]) =>
			api.put<FeaturedBadgesSettings>(FEATURED_BADGES_PATH, { badges }),
		onError: (error) => toast.error(errorMessage(error)),
		onSuccess: () => {
			toast.success("Featured badges saved");
			router.refresh();
			onOpenChange(false);
		},
	});
	return (
		<FeaturedPicker
			description={`Pick up to ${FEATURED_BADGES_MAX} medals, levels and achievements for the top of your profile, in the order they show.`}
			empty="Nothing picked: your profile shows your best achievement coins."
			failed={failed}
			max={FEATURED_BADGES_MAX}
			onOpenChange={onOpenChange}
			onRetry={refetch}
			onSave={(ids) => save.mutate(ids)}
			open={open}
			options={options}
			saved={saved}
			saving={save.isPending}
			title="Featured badges"
		/>
	);
}
