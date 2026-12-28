"use client";

/**
 * The land of the player's own guild: the field, the watering, who watered
 * how much, the next crop and the upkeep. Presentational: it shows the land
 * it is given and reports what was pressed.
 */
import {
	FARM_WATER_AMOUNTS,
	type FarmWaterAmount,
} from "@hype/contracts/farm-catalog";
import type { GuildLandMine } from "@hype/contracts/farm-guild-land";
import {
	GUILD_CROPS,
	GUILD_LAND,
	GUILD_UPKEEP_MS,
	type GuildCropId,
} from "@hype/contracts/farm-guild-land-rules";
import { Button } from "@hype/ui/components/button";
import { Progress } from "@hype/ui/components/progress";

import {
	GetCurrencyButton,
	MissingNote,
} from "@/components/commerce/swap/get-currency-button";
import { ConfirmButton } from "@/components/core/confirm-button";
import { Credits, Num } from "@/components/core/num";
import { PlayerCell } from "@/components/stats/player-cell";
import {
	countLabel,
	formatCredits,
	formatDayUtc,
	formatNumberFull,
} from "@/lib/format";

import { DripArt, FruitArt } from "./farm-art-items";
import { GuildGround } from "./farm-guild-ground";

type Land = NonNullable<GuildLandMine["plot"]>;
type Crop = NonNullable<Land["crop"]>;

const TOUCH = "max-md:min-h-11 max-md:px-4";
const usd = (cents: number) => formatCredits(cents, { unit: true });

function Watering({
	crop,
	drips,
	onWater,
	pending,
}: {
	crop: Crop;
	drips: number;
	onWater: (amount: FarmWaterAmount) => void;
	pending: FarmWaterAmount | null;
}) {
	return (
		<div className="space-y-2">
			<div className="flex flex-wrap gap-2">
				{FARM_WATER_AMOUNTS.map((amount) => (
					<Button
						busy={pending === amount}
						className={TOUCH}
						disabled={drips === 0 || pending !== null}
						key={amount}
						onClick={() => onWater(amount)}
						variant={amount === "all" ? "default" : "outline"}
					>
						Water {amount}
					</Button>
				))}
			</div>
			<p className="flex items-center gap-1.5 text-muted-foreground text-sm">
				<DripArt className="h-4 w-auto" />
				{drips === 0
					? "Your tank is empty. It fills up again while you wait."
					: `You have ${countLabel(drips, "drip")}. ${crop.name} needs ${countLabel(crop.need - crop.water, "more drip")}.`}
			</p>
		</div>
	);
}

function CropStatus({
	crop,
	mine,
	onWater,
	watering,
}: {
	crop: Crop | null;
	mine: GuildLandMine;
	onWater: (amount: FarmWaterAmount) => void;
	watering: FarmWaterAmount | null;
}) {
	if (!crop) {
		return (
			<p className="text-muted-foreground">
				{mine.manages
					? "Nothing grows here yet. Pick the first crop below."
					: "Nothing grows here yet. The owner or an officer picks the crop."}
			</p>
		);
	}
	if (crop.ripe) {
		return (
			<div className="space-y-1">
				<h3 className="font-semibold text-lg">{crop.name} is ripe</h3>
				<p className="text-muted-foreground">
					{mine.manages
						? "Everyone who watered it can collect their share. Pick the next crop below."
						: "Everyone who watered it can collect their share. The owner or an officer picks the next crop."}
				</p>
			</div>
		);
	}
	return (
		<div className="space-y-3">
			<div className="space-y-1.5">
				<div className="flex flex-wrap items-baseline justify-between gap-x-3">
					<h3 className="font-semibold text-lg">{crop.name}</h3>
					<p className="text-muted-foreground text-sm tabular-nums">
						{formatNumberFull(crop.water)} of {formatNumberFull(crop.need)}{" "}
						drips
					</p>
				</div>
				<Progress
					aria-label={`${crop.name} watered`}
					value={(crop.water / crop.need) * 100}
				/>
			</div>
			<Watering
				crop={crop}
				drips={mine.drips}
				onWater={onWater}
				pending={watering}
			/>
		</div>
	);
}

function Upkeep({
	credits,
	land,
	onPay,
	paying,
}: {
	/** The player's credits in cents, or null when not known. */
	credits: number | null;
	land: Land;
	onPay: () => void;
	paying: boolean;
}) {
	const price = GUILD_LAND.upkeepCents;
	const short = credits !== null && credits < price;
	const next = new Date(Date.parse(land.paidUntil) + GUILD_UPKEEP_MS);
	return (
		<div className="space-y-2 border-t pt-4">
			<p>
				Paid until{" "}
				<strong className="font-semibold">
					{formatDayUtc(land.paidUntil)}
				</strong>
				. Then the land goes back on sale.
			</p>
			{land.canPayUpkeep ? (
				<div className="flex flex-wrap items-center gap-x-3 gap-y-2">
					{short ? (
						<GetCurrencyButton
							amount={price - credits}
							className={TOUCH}
							currency="credits"
							variant="outline"
						/>
					) : (
						<ConfirmButton
							busy={paying}
							className={TOUCH}
							confirmLabel="Pay"
							description={`This costs ${usd(price)} from your own balance and keeps the land until ${formatDayUtc(next)}.`}
							disabled={credits === null}
							onConfirm={onPay}
							size="default"
							title="Pay one more week?"
						>
							Pay one week
						</ConfirmButton>
					)}
					{short ? (
						<MissingNote amount={price - credits} currency="credits" />
					) : (
						<span className="text-muted-foreground text-sm">
							{usd(price)}, from any member
						</span>
					)}
				</div>
			) : (
				<p className="text-muted-foreground text-sm">
					The land is paid as far ahead as it can be, up to{" "}
					{countLabel(GUILD_LAND.maxWeeksAhead, "week")}.
				</p>
			)}
		</div>
	);
}

function CropPicker({
	onPlant,
	pending,
}: {
	onPlant: (id: GuildCropId) => void;
	pending: GuildCropId | null;
}) {
	return (
		<section aria-labelledby="guild-crop-title" className="space-y-3">
			<h3 className="font-semibold text-lg" id="guild-crop-title">
				Pick the next crop
			</h3>
			<ul className="divide-y rounded-lg bg-tint">
				{GUILD_CROPS.map((crop) => (
					<li className="flex items-center gap-3 px-3 py-2.5" key={crop.id}>
						<FruitArt className="size-10 object-contain" id={crop.id} />
						<div className="min-w-0 flex-1">
							<p className="font-semibold">{crop.name}</p>
							<p className="text-muted-foreground text-sm tabular-nums">
								{formatNumberFull(crop.water)} drips to grow.{" "}
								{usd(crop.centsPer100Drips)} for every 100 drips you pour.
							</p>
						</div>
						<ConfirmButton
							busy={pending === crop.id}
							className={TOUCH}
							confirmLabel="Plant"
							description={`It needs ${formatNumberFull(crop.water)} drips from the guild. The next crop can go in once this one is ripe.`}
							disabled={pending !== null}
							label={`Plant ${crop.name}`}
							onConfirm={() => onPlant(crop.id as GuildCropId)}
							size="default"
							title={`Plant ${crop.name}?`}
						>
							Plant
						</ConfirmButton>
					</li>
				))}
			</ul>
		</section>
	);
}

function Shares({ land }: { land: Land }) {
	return (
		<section aria-labelledby="guild-shares-title" className="space-y-3">
			<h3 className="font-semibold text-lg" id="guild-shares-title">
				Who watered this crop
			</h3>
			<ul className="divide-y rounded-lg bg-tint">
				{land.shares.map(({ cents, drips, player }) => (
					<li
						className="flex items-center gap-3 px-3 py-2.5"
						key={player.steamId}
					>
						<div className="min-w-0 flex-1">
							<PlayerCell player={player} />
						</div>
						<p className="shrink-0 text-right text-sm tabular-nums">
							<Num suffix=" drips" value={drips} />
							<span className="block text-muted-foreground">
								<Credits cents={cents} />
							</span>
						</p>
					</li>
				))}
			</ul>
		</section>
	);
}

export function GuildLandField({
	credits,
	land,
	mine,
	onPay,
	onPlant,
	onWater,
	paying,
	planting,
	watering,
}: {
	credits: number | null;
	land: Land;
	mine: GuildLandMine;
	onPay: () => void;
	onPlant: (id: GuildCropId) => void;
	onWater: (amount: FarmWaterAmount) => void;
	paying: boolean;
	planting: GuildCropId | null;
	watering: FarmWaterAmount | null;
}) {
	const { crop } = land;
	return (
		<section aria-labelledby="guild-land-title" className="space-y-5">
			<div className="space-y-1">
				<h2
					className="font-display font-extrabold text-2xl uppercase leading-none"
					id="guild-land-title"
				>
					{mine.guild?.name}, plot {land.number}
				</h2>
				{land.harvests > 0 ? (
					<p className="text-muted-foreground text-sm">
						{countLabel(land.harvests, "crop")} grown on this land
					</p>
				) : null}
			</div>
			<div className="grid gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
				<GuildGround className="gl-field" plot={land} size="field" />
				<div className="space-y-4">
					<CropStatus
						crop={crop}
						mine={mine}
						onWater={onWater}
						watering={watering}
					/>
					<Upkeep credits={credits} land={land} onPay={onPay} paying={paying} />
				</div>
			</div>
			{mine.manages && (!crop || crop.ripe) ? (
				<CropPicker onPlant={onPlant} pending={planting} />
			) : null}
			{land.shares.length > 0 ? <Shares land={land} /> : null}
		</section>
	);
}
