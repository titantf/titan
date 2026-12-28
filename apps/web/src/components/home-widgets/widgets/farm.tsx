"use client";

import type { FarmCropState, FarmState } from "@hype/contracts/farm";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { SproutIcon } from "lucide-react";
import Link from "next/link";
import { type ReactNode, useEffect } from "react";

import {
	CropArt,
	type FarmStage,
} from "@/components/arcade/farm/farm-art-crops";
import { formatClock } from "@/components/arcade/farm/farm-scene-hooks";
import { FARM_KEY } from "@/components/arcade/farm/use-farm";
import { countdown, useSecondsSince } from "@/hooks/use-countdown";
import { useMe } from "@/hooks/use-me";
import { useT } from "@/i18n/provider";
import type { Translate } from "@/i18n/translate";
import { api } from "@/lib/api-client";
import { formatNumber } from "@/lib/format";
import { HOME_WIDGET_TITLES } from "@/lib/home-widgets";

import {
	WidgetButton,
	WidgetCard,
	WidgetEmpty,
	WidgetLoading,
	WidgetThumb,
} from "../widget-card";
import { firstLoad, WidgetFailed } from "../widget-failed";

/**
 * The water line. A crop grows only when it is watered, so the honest timer
 * is the next drip for the tank (`nextDripInSeconds`, null when the tank is
 * full), not a growth clock.
 */
export function dripLine(
	t: Translate,
	drips: number,
	nextDrip: number | null
): string {
	const count = formatNumber(drips);
	if (nextDrip === null) {
		return drips === 1
			? t("{count} drip, tank full", { count })
			: t("{count} drips, tank full", { count });
	}
	const time = formatClock(nextDrip);
	return drips === 1
		? t("{count} drip, next in {time}", { count, time })
		: t("{count} drips, next in {time}", { count, time });
}

/** "3 of 5 beds in use", and how many crops wait to be collected. */
export function bedsLine(
	t: Translate,
	beds: number,
	crops: readonly FarmCropState[]
) {
	const ready = crops.filter((crop) => crop.need === 0).length;
	const used = crops.length;
	return ready > 0
		? t("{used} of {beds} beds in use, {ready} ready", { beds, ready, used })
		: t("{used} of {beds} beds in use", { beds, used });
}

/** One growing crop: its picture over a small water bar. */
function CropCell({ crop }: { crop: FarmCropState }) {
	const t = useT();
	const percent = Math.round(Math.min(1, Math.max(0, crop.progress)) * 100);
	return (
		<li className="space-y-1" title={`${crop.name}, ${crop.stageName}`}>
			<div className="flex h-10 items-end justify-center rounded-md bg-foreground/5 pb-0.5">
				<CropArt
					className="h-8 w-auto"
					id={crop.id}
					stage={Math.min(3, Math.max(0, crop.stage)) as FarmStage}
				/>
			</div>
			<div
				aria-label={t("{name}: {percent}% watered", {
					name: crop.name,
					percent,
				})}
				aria-valuemax={100}
				aria-valuemin={0}
				aria-valuenow={percent}
				className="h-1.5 overflow-hidden rounded-full bg-foreground/10"
				role="progressbar"
			>
				<div
					className="h-full rounded-full bg-brand"
					style={{ width: `${percent}%` }}
				/>
			</div>
		</li>
	);
}

function FarmBody({
	farm,
	fetching,
	updatedAt,
}: {
	farm: FarmState;
	fetching: boolean;
	updatedAt: number;
}) {
	const t = useT();
	const queryClient = useQueryClient();
	const elapsed = useSecondsSince(updatedAt);
	const nextDrip = countdown(farm.nextDripInSeconds, elapsed);
	// Like the farm page: when the drip timer runs out, ask the server again.
	useEffect(() => {
		if (nextDrip === 0 && !fetching) {
			queryClient.invalidateQueries({ exact: true, queryKey: FARM_KEY });
		}
	}, [nextDrip, fetching, queryClient]);
	const { beds, crops } = farm;
	const open = (
		<WidgetButton href="/arcade/farm">{t("Open farm")}</WidgetButton>
	);
	if (crops.length === 0) {
		return (
			<div className="flex items-center gap-3">
				<WidgetThumb icon={SproutIcon} />
				<div className="min-w-0 flex-1">
					<WidgetEmpty icon={SproutIcon}>
						{t("Nothing planted yet.")}
					</WidgetEmpty>
				</div>
				{open}
			</div>
		);
	}
	return (
		<div className="space-y-2">
			<ul className="grid grid-cols-5 gap-2">
				{crops.map((crop) => (
					<CropCell crop={crop} key={crop.bed} />
				))}
			</ul>
			<div className="flex items-center justify-between gap-3">
				<div className="min-w-0 text-xs tabular-nums">
					<p className={farm.canHarvest ? "font-semibold" : undefined}>
						{bedsLine(t, beds, crops)}
					</p>
					<p className="text-muted-foreground">
						{dripLine(t, farm.drips, nextDrip)}
						{farm.checkIn.done ? null : `. ${t("Daily check-in is open")}`}
					</p>
				</div>
				{open}
			</div>
		</div>
	);
}

/**
 * Farm: the player's crops from `GET /api/farm` (FarmState) under the farm
 * page's own `FARM_KEY`, so both share one cache (the page's hook needs the
 * server's first answer, so this widget runs its own query on the same key
 * and path). Signed in only.
 */
export function FarmWidget() {
	const t = useT();
	const me = useMe();
	const signedIn = Boolean(me.data);
	const farm = useQuery({
		enabled: signedIn,
		queryFn: () => api.get<FarmState>("/api/farm"),
		queryKey: FARM_KEY,
	});
	let body: ReactNode;
	if (me.isPending || (signedIn && firstLoad(farm))) {
		body = <WidgetLoading />;
	} else if (!signedIn) {
		body = (
			<WidgetEmpty icon={SproutIcon}>
				<Link
					className="font-semibold text-brand-text hover:underline"
					href="/login"
				>
					Sign in
				</Link>{" "}
				to grow crops on your farm.
			</WidgetEmpty>
		);
	} else if (farm.data) {
		body = (
			<FarmBody
				farm={farm.data}
				fetching={farm.isFetching}
				updatedAt={farm.dataUpdatedAt}
			/>
		);
	} else {
		body = (
			<WidgetFailed icon={SproutIcon} queries={[farm]}>
				{t("Your farm could not be loaded.")}
			</WidgetFailed>
		);
	}
	return <WidgetCard title={t(HOME_WIDGET_TITLES.farm)}>{body}</WidgetCard>;
}
