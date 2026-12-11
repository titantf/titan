"use client";

/**
 * /arcade/farm: the player's own farm, from the server (`/api/farm` of
 * apps/server). Every rule and number is the server's: the page shows the
 * last answer, counts the drip timers down between answers and fetches the
 * farm again when one runs out.
 */
import type { FarmState } from "@hype/contracts/farm";
import type { FarmCropId } from "@hype/contracts/farm-catalog";
import { FARM_RULES, farmCrop } from "@hype/contracts/farm-catalog";
import { useQueryClient } from "@tanstack/react-query";
import { useTheme } from "next-themes";
import { useEffect, useState } from "react";

import { useHydrated } from "@/components/servers/sparkline-chart";
import { PAGE_FLUSH } from "@/components/site/page-header";
import { useMe } from "@/hooks/use-me";
import { formatDateTime } from "@/lib/format";
import type { FarmStage } from "./farm-art-crops";
import type { FarmPanel, FarmPending } from "./farm-belt";
import { FARM_PAGE } from "./farm-page";
import {
	friendRow,
	friendsNote,
	seedRows,
	shopRows,
	weekNote,
} from "./farm-rows";
import { FarmScene, FarmSceneSkeleton } from "./farm-scene";
import { FarmShopSheet } from "./farm-sheets";
import { FarmDailySheet, FarmFriendsSheet } from "./farm-sheets-social";
import {
	countdown,
	FARM_KEY,
	useFarmActions,
	useFarmFriends,
	useFarmState,
	useSecondsSince,
} from "./use-farm";

/** When a drip timer runs out, ask the server for the farm again. */
function useRefetchAtZero(seconds: number | null, fetching: boolean) {
	const queryClient = useQueryClient();
	useEffect(() => {
		if (seconds === 0 && !fetching) {
			queryClient.invalidateQueries({ exact: true, queryKey: FARM_KEY });
		}
	}, [seconds, fetching, queryClient]);
}

/** The action in flight, which picks the moment the scene plays. */
function pendingOf(actions: ReturnType<typeof useFarmActions>): FarmPending {
	if (actions.water.isPending) {
		return "watering";
	}
	if (actions.harvest.isPending) {
		return "harvesting";
	}
	if (actions.plant.isPending) {
		return "planting";
	}
	return null;
}

export function FarmGame({ initial }: { initial: FarmState }) {
	const { resolvedTheme } = useTheme();
	const hydrated = useHydrated();
	const farmQuery = useFarmState(initial);
	const farm = farmQuery.data;
	const elapsed = useSecondsSince(farmQuery.dataUpdatedAt);
	const me = useMe();
	const actions = useFarmActions();
	const [panel, setPanel] = useState<FarmPanel | null>(null);
	const friends = useFarmFriends(panel === "friends");
	const [checkInSeed, setCheckInSeed] = useState<FarmCropId | null>(null);

	const nextDrip = countdown(farm.nextDripInSeconds, elapsed);
	useRefetchAtZero(
		farm.nextDripInSeconds === null ? null : nextDrip,
		farmQuery.isFetching
	);

	const pending = pendingOf(actions);

	const close = (open: boolean) => {
		if (!open) {
			setPanel(null);
		}
	};
	const onPlant = (id: string) => actions.plant.mutate(id as FarmCropId);
	const onCheckIn = () =>
		actions.checkIn.mutate(undefined, {
			onSuccess: (result) => setCheckInSeed(result.seed),
		});
	const seedOfToday =
		farm.checkIn.done && checkInSeed
			? { id: checkInSeed, name: farmCrop(checkInSeed).name }
			: null;
	const friendList = friends.data;

	// The scene's day or night comes from the site theme, which only the
	// browser knows: the server and the first client render draw the plate.
	if (!hydrated) {
		return (
			<div className={FARM_PAGE} data-shell-wide="" {...PAGE_FLUSH}>
				<FarmSceneSkeleton className="md:rounded-2xl" />
			</div>
		);
	}

	return (
		<div className={FARM_PAGE} data-shell-wide="" {...PAGE_FLUSH}>
			<FarmScene
				bonusCap={farm.bonusCap}
				canHarvest={farm.canHarvest}
				checkedIn={farm.checkIn.done}
				className="md:rounded-2xl"
				credits={me.data ? me.data.balances.credits : null}
				crop={farm.crop ? { id: farm.crop.id, name: farm.crop.name } : null}
				cropWater={farm.crop ? farmCrop(farm.crop.id).water : 0}
				dripCap={farm.dripCap}
				drips={farm.drips}
				friendsPerDay={farm.friends.perDay}
				friendsToday={farm.friends.today}
				fullInSeconds={countdown(farm.fullInSeconds, elapsed)}
				level={me.data ? me.data.level : null}
				nextDripInSeconds={nextDrip}
				onHarvest={() => actions.harvest.mutate(undefined)}
				onOpen={setPanel}
				onPlant={onPlant}
				onWater={(amount) => actions.water.mutate(amount)}
				pending={pending}
				pendingSeed={
					actions.plant.isPending ? (actions.plant.variables ?? null) : null
				}
				progress={farm.crop?.progress ?? 0}
				seeds={seedRows(farm)}
				stage={(farm.crop?.stage ?? 0) as FarmStage}
				theme={resolvedTheme === "dark" ? "night" : "day"}
				weekCap={farm.week.capCents}
				weekPaid={farm.week.paidCents}
			/>
			<FarmShopSheet
				credits={me.data ? me.data.balances.credits : null}
				items={shopRows(farm)}
				note={weekNote(farm)}
				onBuy={(id) =>
					actions.buy.mutate({ cropId: id as FarmCropId, quantity: 1 })
				}
				onOpenChange={close}
				open={panel === "shop"}
				pendingId={
					actions.buy.isPending ? (actions.buy.variables?.cropId ?? null) : null
				}
			/>
			<FarmFriendsSheet
				friends={friendList ? friendList.items.map(friendRow) : []}
				loading={friends.isPending}
				note={
					friendList
						? friendsNote(friendList.today, friendList.perDay)
						: friendsNote(farm.friends.today, farm.friends.perDay)
				}
				onOpenChange={close}
				onWater={(steamId) =>
					actions.waterFriend.mutate({
						amount: FARM_RULES.friendWaterMax,
						steamId,
					})
				}
				open={panel === "friends"}
				pendingId={
					actions.waterFriend.isPending
						? (actions.waterFriend.variables?.steamId ?? null)
						: null
				}
			/>
			<FarmDailySheet
				checkedIn={farm.checkIn.done}
				drips={FARM_RULES.checkInDrips}
				note={`Bonus drips can fill the tank past ${farm.dripCap}, up to ${farm.bonusCap}. The next check-in opens ${formatDateTime(farm.checkIn.nextAt)}.`}
				onCheckIn={onCheckIn}
				onOpenChange={close}
				open={panel === "daily"}
				pending={actions.checkIn.isPending}
				seed={seedOfToday}
				seeds={FARM_RULES.checkInSeeds}
			/>
		</div>
	);
}
