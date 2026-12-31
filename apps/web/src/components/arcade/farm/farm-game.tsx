"use client";

/**
 * /arcade/farm: the player's own farm, from the server (`/api/farm` of
 * apps/server). Every rule and number is the server's: the page shows the
 * last answer, counts the drip timers down between answers and fetches the
 * farm again when one runs out or a new UTC day begins.
 */
import type { FarmState } from "@hype/contracts/farm";
import {
	FARM_RULES,
	type FarmCropId,
	farmCrop,
	isFarmBed,
} from "@hype/contracts/farm-catalog";
import { useTheme } from "next-themes";
import { useState } from "react";
import { PAGE_FLUSH } from "@/components/site/page-header";
import { useHydrated } from "@/hooks/use-hydrated";
import { useKeptChoices } from "@/hooks/use-kept-choices";
import { useMe } from "@/hooks/use-me";
import { formatCredits, formatDateTime } from "@/lib/format";
import type { FarmPanel, FarmPending } from "./farm-belt";
import { FARM_PAGE } from "./farm-page";
import {
	bedRows,
	buildingRows,
	buildingsNote,
	canCollectIdle,
	friendRow,
	friendsNote,
	idleCropRows,
	idleNote,
	idleStatus,
	landRow,
	seedRows,
	shopRows,
	soilRows,
	startBed,
	weekNote,
} from "./farm-rows";
import { FarmScene, FarmSceneSkeleton } from "./farm-scene";
import { FARM_PLACE, type FarmChoices, FarmShopSheet } from "./farm-sheets";
import { FarmIdleSheet } from "./farm-sheets-idle";
import { type FarmLandPending, FarmLandSheet } from "./farm-sheets-land";
import { FarmDailySheet, FarmFriendsSheet } from "./farm-sheets-social";
import {
	countdown,
	useFarmActions,
	useFarmFriends,
	useFarmRefetch,
	useFarmState,
	useSecondsSince,
} from "./use-farm";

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

/** What the Land menu is buying: the plot, a building, or soil for a bed. */
function landPendingOf(
	actions: ReturnType<typeof useFarmActions>
): FarmLandPending {
	if (actions.land.isPending) {
		return "land";
	}
	if (actions.building.isPending) {
		return actions.building.variables?.building ?? null;
	}
	return actions.soil.isPending ? (actions.soil.variables?.bed ?? null) : null;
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
	useKeptChoices<FarmChoices>(FARM_PLACE, hydrated, (kept) =>
		setPanel(kept.panel ?? null)
	);
	const friends = useFarmFriends(panel === "friends");
	const [chosen, setChosen] = useState(() => startBed(initial));
	const [checkInSeed, setCheckInSeed] = useState<FarmCropId | null>(null);

	const nextDrip = countdown(farm.nextDripInSeconds, elapsed);
	useFarmRefetch(farm, farmQuery, elapsed);

	const pending = pendingOf(actions);
	const beds = bedRows(farm);
	const bed = isFarmBed(chosen, farm.beds) ? chosen : 1;
	const picked = beds[bed - 1];

	const openPanel = (next: FarmPanel) => {
		if (next === "idle") {
			// The crops went on earning since the last answer.
			farmQuery.refetch();
		}
		setPanel(next);
	};
	const close = (open: boolean) => {
		if (!open) {
			setPanel(null);
		}
	};
	const onPlant = (id: string) =>
		actions.plant.mutate({ bed, cropId: id as FarmCropId });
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
	if (!(hydrated && picked)) {
		return (
			<div className={FARM_PAGE} data-shell-wide="" {...PAGE_FLUSH}>
				<FarmSceneSkeleton className="md:rounded-2xl" />
			</div>
		);
	}

	return (
		<div className={FARM_PAGE} data-shell-wide="" {...PAGE_FLUSH}>
			<FarmScene
				beds={beds}
				bonusCap={farm.bonusCap}
				buildings={farm.buildings}
				checkedIn={farm.checkIn.done}
				className="md:rounded-2xl"
				credits={me.data ? me.data.balances.credits : null}
				dripCap={farm.dripCap}
				drips={farm.drips}
				friendsPerDay={farm.friends.perDay}
				friendsToday={farm.friends.today}
				fullInSeconds={countdown(farm.fullInSeconds, elapsed)}
				idle={{
					ready: canCollectIdle(farm),
					text: formatCredits(farm.idle.waiting.cents),
				}}
				level={me.data ? me.data.level : null}
				nextDripInSeconds={nextDrip}
				onBed={setChosen}
				onHarvest={() => actions.harvest.mutate({ bed })}
				onOpen={openPanel}
				onPlant={onPlant}
				onWater={(amount) => actions.water.mutate({ amount, bed })}
				pending={pending}
				pendingSeed={
					actions.plant.isPending
						? (actions.plant.variables?.cropId ?? null)
						: null
				}
				picked={picked}
				seeds={seedRows(farm)}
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
				failed={friends.isLoadingError}
				friends={friendList ? friendList.items.map(friendRow) : []}
				loading={friends.isPending}
				note={
					friendList
						? friendsNote(friendList.today, friendList.perDay)
						: friendsNote(farm.friends.today, farm.friends.perDay)
				}
				onOpenChange={close}
				onRetry={() => friends.refetch()}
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
			<FarmIdleSheet
				boost={buildingsNote(farm)}
				canCollect={canCollectIdle(farm)}
				cents={farm.idle.waiting.cents}
				crops={idleCropRows(farm)}
				note={idleNote(farm)}
				onCollect={() => actions.collectIdle.mutate(undefined)}
				onOpenChange={close}
				open={panel === "idle"}
				pending={actions.collectIdle.isPending}
				status={idleStatus(farm)}
				xp={farm.idle.waiting.xp}
			/>
			<FarmLandSheet
				buildings={buildingRows(farm)}
				credits={me.data ? me.data.balances.credits : null}
				land={landRow(farm)}
				onBuyBuilding={(building) => actions.building.mutate({ building })}
				onBuyLand={(next) => actions.land.mutate({ bed: next })}
				onBuySoil={(of, tier) => actions.soil.mutate({ bed: of, tier })}
				onOpenChange={close}
				open={panel === "land"}
				pending={landPendingOf(actions)}
				soils={soilRows(farm)}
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
