"use client";

import { FEATURED_STATS_MAX } from "@hype/contracts/featured-stats";
import { Button } from "@hype/ui/components/button";
import { PencilIcon } from "lucide-react";
import type { Route } from "next";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useState } from "react";
import { SettingRow, SettingsCard } from "@/components/core/setting-controls";
import { FeaturedStatTiles } from "@/components/social/featured-stats";
import { useFeaturedStatsSettings } from "@/components/social/use-featured-stats-settings";
import { useT } from "@/i18n/provider";

/** Loaded on first open, as on the profile. */
const FeaturedStatsPicker = dynamic(
	() =>
		import("@/components/social/featured-stats-picker").then(
			(m) => m.FeaturedStatsPicker
		),
	{ ssr: false }
);

/**
 * Settings > General: the stats on your profile hero (#963). Shows what the
 * hero shows now and opens the same picker as the hero's edit button.
 */
export function FeaturedStatsCard({ steamId }: { steamId: string }) {
	const t = useT();
	const settings = useFeaturedStatsSettings();
	const [open, setOpen] = useState(false);
	const [opened, setOpened] = useState(false);
	const view = settings.data?.view;
	let shown = t("Loading your stats…");
	if (settings.isLoadingError) {
		shown = t("Your stats could not be loaded.");
	} else if (view) {
		shown = view.picked
			? t("Your pick, in your order.")
			: t("The default set: you haven't picked any.");
	}
	return (
		<SettingsCard
			action={
				<Button
					nativeButton={false}
					render={<Link href={`/u/${steamId}` as Route} />}
					size="sm"
					variant="outline"
				>
					{t("View profile")}
				</Button>
			}
			description={t(
				"Up to {count} stats next to your name on your profile. The first three show when someone hovers your name. Values are always live.",
				{ count: FEATURED_STATS_MAX }
			)}
			id="featured-stats"
			title={t("Featured stats")}
		>
			<SettingRow
				description={shown}
				id="setting-featured-stats"
				label={t("Stats on your profile")}
			>
				<Button
					disabled={!settings.data}
					onClick={() => {
						setOpened(true);
						setOpen(true);
					}}
					size="sm"
					variant="outline"
				>
					<PencilIcon /> {t("Choose stats")}
				</Button>
			</SettingRow>
			{view && view.tiles.length > 0 ? (
				<FeaturedStatTiles
					className="grid-cols-2 py-3 lg:grid-cols-6 min-[400px]:grid-cols-3"
					tiles={view.tiles}
				/>
			) : null}
			{opened ? (
				<FeaturedStatsPicker
					onOpenChange={setOpen}
					open={open}
					steamId={steamId}
				/>
			) : null}
		</SettingsCard>
	);
}
