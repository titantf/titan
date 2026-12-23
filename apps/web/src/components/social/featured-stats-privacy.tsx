"use client";

import {
	type FeaturedStatKey,
	featuredStatDef,
} from "@hype/contracts/featured-stats";
import { Switch } from "@hype/ui/components/switch";
import { useQueryClient } from "@tanstack/react-query";

import { useSavePlayerSettings } from "@/components/core/use-player-settings";
import { featuredStatsKey } from "@/components/social/featured-stats";
import { featuredSettingsKey } from "./featured-stats-keys";

/**
 * The privacy setting that keeps a stat from being featured, right where the
 * stat is greyed out (#1525): Private inventory, the only one that hides any.
 * `keys` are the stats it hides, `locked` whether it is on.
 */
export function FeaturedStatsPrivacy({
	keys,
	locked,
	onChange,
	steamId,
}: {
	keys: readonly FeaturedStatKey[];
	locked: boolean;
	/** Before each save, so the picker keeps this row after it is turned off. */
	onChange: () => void;
	/** Your own SteamID64: the hero's tiles follow. */
	steamId: string;
}) {
	const queryClient = useQueryClient();
	const save = useSavePlayerSettings();
	// What was just set, until the stats have loaded again and say the same.
	const set = save.isError ? undefined : save.variables?.privateInventory;
	const names = keys.map((key) => featuredStatDef(key)?.label ?? key);
	const change = async (privateInventory: boolean) => {
		onChange();
		try {
			await save.mutateAsync({ privateInventory });
		} catch {
			// The hook says why; the switch goes back.
			return;
		}
		await Promise.all([
			queryClient.invalidateQueries({ queryKey: featuredSettingsKey }),
			queryClient.invalidateQueries({ queryKey: featuredStatsKey(steamId) }),
		]);
	};
	return (
		<div className="flex items-center justify-between gap-4 rounded-xl bg-tint px-3 py-2.5">
			<div className="min-w-0">
				<p className="font-medium text-sm">Private inventory</p>
				<p className="text-muted-foreground text-xs">
					Hides your items from other players, and {names.join(" and ")} from
					this list.
				</p>
			</div>
			<Switch
				aria-label="Private inventory"
				checked={set ?? locked}
				disabled={save.isPending}
				onCheckedChange={change}
			/>
		</div>
	);
}
