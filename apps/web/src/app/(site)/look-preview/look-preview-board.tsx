"use client";

import type { FlairLoadout } from "@hype/contracts/flair-catalog";
import type {
	LoadoutResponse,
	LoadoutSlotView,
} from "@hype/contracts/inventory";
import { itemTypeName } from "@hype/contracts/item-type-names";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { BackpackCosmeticsView } from "@/components/flair/backpack-cosmetics";
import { ProfileLookView } from "@/components/flair/profile-look";
import { LoadoutManager } from "@/components/inventory/loadout-manager";
import { LOADOUT_KEY } from "@/components/inventory/use-loadout";
import { SeasonRewardsView } from "@/components/progression/season-reward";
import { PageContainer, PageHeader } from "@/components/site/page-header";

const SELF = {
	avatar: "",
	name: "Kettle Drum",
	nameColor: "",
	steamId: "76561198000000001",
};

/** Sample: two of the five festive contracts done toward Santa Hat 2026. */
const SEASON_PROGRESS = [
	{ done: 2, itemId: "hat-santa-2026", need: 5, open: true },
];

const OWNED = new Set([
	"hat-party",
	"hat-crown",
	"hat-halo",
	"hat-propeller",
	"frame-ring",
	"frame-spectrum",
	"backdrop-dusk",
	"backdrop-woodland",
	"backdrop-flames",
	"plate-dusk",
	"plate-spectrum",
	"name-sunrise",
	"name-spectrum",
	"banner-dusk",
	"banner-searchlights",
	"effect-sparkle",
	"effect-confetti",
]);

/**
 * Sample in-game presets (slot names as the server's LOADOUT_SLOTS): the
 * stored category, read by its player-facing name.
 */
const slot = (
	group: string,
	category: string,
	n: number,
	item: LoadoutSlotView["item"] = null
): LoadoutSlotView => ({
	category,
	favourite: false,
	group,
	item,
	label: itemTypeName(category),
	poolSize: null,
	random: false,
	rolled: null,
	slot: n,
});
const SAMPLE_LOADOUT: LoadoutResponse = {
	activePreset: 0,
	presets: [0, 1, 2, 3, 4, 5, 6, 7].map((preset) => ({
		preset,
		slots: [
			...Array.from({ length: 4 }, (_, i) =>
				slot("Consumables", `Consumable ${i + 1}`, 30 + i)
			),
			slot("Cosmetics", "Badge", 10),
			slot("Cosmetics", "Trail", 16),
			slot("Cosmetics", "Dispenser Theme", 22),
			slot("Reactions", "Taunt Reaction", 8),
			slot("Reactions", "Ubercharge Reaction", 9),
			slot("Cries", "Death Cry", 15),
			slot("Cries", "Medic Cry", 7),
			slot("Name", "Name Tag", 3),
			slot("Name", "Name Dye", 4),
			slot("Name", "Chat Dye", 5),
		],
	})),
};

export function LookPreviewBoard() {
	const queryClient = useQueryClient();
	// Seed the in-game loadout once so the page makes no API call.
	useState(() => {
		queryClient.setQueryDefaults(LOADOUT_KEY, {
			retry: false,
			staleTime: Number.POSITIVE_INFINITY,
		});
		queryClient.setQueryData(LOADOUT_KEY, SAMPLE_LOADOUT);
		return null;
	});
	const [equipped, setEquipped] = useState<FlairLoadout>({
		backdrop: "backdrop-flames",
		banner: "banner-searchlights",
		effect: "effect-confetti",
		frame: "frame-spectrum",
		hat: "hat-crown",
		nameStyle: "name-spectrum",
	});
	const wear = (kind: keyof FlairLoadout, id: string | null) =>
		setEquipped((old) => ({ ...old, [kind]: id ?? undefined }));
	return (
		<PageContainer className="space-y-10">
			<PageHeader
				description="Dev only. Sample data; only Wear it calls the API."
				title="Look preview"
			/>
			<section className="space-y-3" data-shot="loadout">
				<h2 className="font-semibold text-lg">Loadout, Site</h2>
				<div className="grid gap-4 md:grid-cols-2">
					<ProfileLookView
						equipped={equipped}
						onEquip={wear}
						owned={OWNED}
						seasonProgress={SEASON_PROGRESS}
						self={SELF}
					/>
				</div>
			</section>
			<section className="space-y-3" data-shot="loadout-titan">
				<h2 className="font-semibold text-lg">Loadout, Titan</h2>
				<LoadoutManager />
			</section>
			<section className="space-y-3" data-shot="season-reward">
				<h2 className="font-semibold text-lg">Contracts, season reward</h2>
				<SeasonRewardsView
					mine={{ owned: [...OWNED], seasonProgress: SEASON_PROGRESS }}
					steamId={SELF.steamId}
				/>
				<SeasonRewardsView
					mine={{
						owned: [...OWNED],
						seasonProgress: [{ ...SEASON_PROGRESS[0], done: 0, open: false }],
					}}
					steamId={SELF.steamId}
				/>
				<SeasonRewardsView
					mine={{
						owned: [...OWNED, "hat-santa-2026"],
						seasonProgress: [{ ...SEASON_PROGRESS[0], done: 5 }],
					}}
					steamId={SELF.steamId}
				/>
			</section>
			<section className="space-y-3" data-shot="backpack">
				<h2 className="font-semibold text-lg">Backpack, Cosmetics</h2>
				<BackpackCosmeticsView
					equipped={equipped}
					look={
						<ProfileLookView
							equipped={equipped}
							onEquip={wear}
							owned={OWNED}
							panel
							seasonProgress={SEASON_PROGRESS}
							self={SELF}
						/>
					}
					onWear={wear}
					owned={OWNED}
					owner={SELF.steamId}
				/>
			</section>
		</PageContainer>
	);
}
