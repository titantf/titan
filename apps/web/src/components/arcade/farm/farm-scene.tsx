"use client";

/**
 * FarmScene: Titan Farm as one game screen. The land is the backdrop, the
 * raised bed with its crop is the play area in the middle, the HUD sits on
 * top (name plate and week pay, wallet, water tank) and the toolbelt at the
 * bottom (seed bag, shop, the tool for now, friends, daily). It draws what
 * it is told and owns no rule and no number of the game.
 *
 * Every value comes from the page (FarmGame), which has it from the server.
 * `pending` is the action in flight: its start plays the matching moment
 * once, to its end, however fast the answer comes. The scene fills the height
 * under the page chrome (`--shell-chrome`, and `--tf-above` for anything the
 * page puts above it).
 */

import "./farm-land.css";
import "./farm.css";
import "./farm-hud.css";
import "./farm-motion.css";

import { cn } from "@hype/ui/lib/utils";
import type { FarmStage } from "./farm-art-crops";
import { FARM_STAGE_NAMES } from "./farm-art-crops";
import { FarmArtDefs } from "./farm-art-parts";
import { FarmLand } from "./farm-art-tf2";
import type {
	FarmBeltSeed,
	FarmPanel,
	FarmPending,
	FarmWaterAmount,
} from "./farm-belt";
import { FarmBelt } from "./farm-belt";
import { useBumps, useBurst, useCropFx } from "./farm-scene-hooks";
import { FarmNamePlate, FarmTank, FarmWallet } from "./farm-scene-hud";
import { FarmField } from "./farm-scene-layers";

export interface FarmSceneProps {
	bonusCap: number;
	canHarvest: boolean;
	checkedIn: boolean;
	className?: string;
	credits: number | null;
	crop: { id: string; name: string } | null;
	/** Drips the crop needs from planting to Harvest. */
	cropWater: number;
	dripCap: number;
	drips: number;
	friendsPerDay: number;
	friendsToday: number;
	fullInSeconds?: number | null;
	level: number | null;
	nextDripInSeconds: number | null;
	onHarvest: () => void;
	onOpen: (panel: FarmPanel) => void;
	onPlant: (id: string) => void;
	onWater: (amount: FarmWaterAmount) => void;
	pending: FarmPending;
	pendingSeed: string | null;
	progress: number;
	seeds: readonly FarmBeltSeed[];
	stage: FarmStage;
	theme: "day" | "night";
	weekCap: number;
	weekPaid: number;
}

/** What a screen reader hears when the plot changes. */
function plotStatus(
	crop: { name: string } | null,
	stage: FarmStage,
	progress: number,
	canHarvest: boolean
): string {
	if (!crop) {
		return "The plot is empty.";
	}
	if (canHarvest) {
		return `${crop.name} is ready to harvest.`;
	}
	const percent = Math.floor(Math.min(1, Math.max(0, progress)) * 100);
	return `${crop.name}: ${FARM_STAGE_NAMES[stage]}, ${percent}% grown.`;
}

export function FarmScene(props: FarmSceneProps) {
	const { crop, stage, progress, canHarvest, pending, theme, className } =
		props;
	const fx = useCropFx(crop ? `${crop.id}:${stage}` : "", progress);
	const pours = useBumps(pending, (_, next) => next === "watering");
	const wet = useBumps(progress, (prev, next) => next > prev);
	const plants = useBumps(crop?.id ?? null, (prev, next) => !prev && !!next);
	const burst = useBurst(pending === "harvesting", crop?.id ?? null);

	return (
		<section
			aria-label="Titan Farm"
			className={cn("tf-scene", className)}
			data-pending={pending ?? undefined}
			data-ready={canHarvest && crop ? "" : undefined}
			data-theme={theme}
		>
			<FarmArtDefs />
			<FarmLand />
			<header className="tf-hud">
				<FarmNamePlate weekCap={props.weekCap} weekPaid={props.weekPaid} />
				<div className="tf-hud-right">
					<FarmWallet credits={props.credits} level={props.level} />
					<FarmTank
						bonusCap={props.bonusCap}
						dripCap={props.dripCap}
						drips={props.drips}
						fullInSeconds={props.fullInSeconds ?? null}
						nextDripInSeconds={props.nextDripInSeconds}
					/>
				</div>
			</header>
			<FarmField
				burst={burst}
				canHarvest={canHarvest}
				crop={crop}
				fx={fx}
				plants={plants}
				pours={pours}
				progress={progress}
				stage={stage}
				water={props.cropWater}
				wet={wet}
			/>
			<FarmBelt
				canHarvest={canHarvest}
				checkedIn={props.checkedIn}
				drips={props.drips}
				friendsPerDay={props.friendsPerDay}
				friendsToday={props.friendsToday}
				hasCrop={crop !== null}
				onHarvest={props.onHarvest}
				onOpen={props.onOpen}
				onPlant={props.onPlant}
				onWater={props.onWater}
				pending={pending}
				pendingSeed={props.pendingSeed}
				seeds={props.seeds}
			/>
			<p className="sr-only" role="status">
				{plotStatus(crop, stage, progress, canHarvest)}
			</p>
		</section>
	);
}

/**
 * The farm while the page loads: the land alone, in the theme of the site
 * (it follows the `dark` class, so it needs no theme from JavaScript).
 */
export function FarmSceneSkeleton({ className }: { className?: string }) {
	return (
		<section
			aria-busy="true"
			aria-label="Titan Farm"
			className={cn("tf-scene", className)}
		>
			<FarmLand />
			<p className="sr-only">Loading the farm.</p>
		</section>
	);
}
