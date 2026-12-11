"use client";

/**
 * Titan Farm play area: the crate bed, the crop growing in it, the wooden
 * sign with its growth, and the moments: seeds dropping in when you plant,
 * the bucket pouring TF2 rain when you water, the plant popping up a stage, and the
 * harvest bursting out and flying into your wallet.
 */
import { useLayoutEffect, useRef } from "react";

import { CreditsIcon } from "@/components/core/currency-icon";
import { formatNumber } from "@/lib/format";
import type { FarmStage } from "./farm-art-crops";
import { CropArt, FARM_STAGE_NAMES } from "./farm-art-crops";
import { BucketArt, FruitArt } from "./farm-art-items";
import { PlotArt } from "./farm-art-land";
import { FarmProps } from "./farm-art-tf2";
import type { CropFx } from "./farm-scene-hooks";
import { cssVars, useGain } from "./farm-scene-hooks";

/** The stake sign by the bed: the crop, its stage and its water so far. */
function StakeSign({
	crop,
	stage,
	progress,
	water,
	canHarvest,
}: {
	crop: { id: string; name: string } | null;
	stage: FarmStage;
	progress: number;
	water: number;
	canHarvest: boolean;
}) {
	const share = Math.min(1, Math.max(0, progress));
	const had = Math.round(share * water);
	const gained = useGain(crop ? had : null);
	if (!crop) {
		return (
			<div className="tf-stake">
				<p className="tf-stake-name font-display font-extrabold uppercase">
					Empty plot
				</p>
				<p className="tf-stake-line">Plant a seed from your bag</p>
			</div>
		);
	}
	return (
		<div className="tf-stake">
			<p className="tf-stake-name font-display font-extrabold uppercase">
				{crop.name}
			</p>
			<p className="tf-stake-line">
				<span>{canHarvest ? "Ready to harvest" : FARM_STAGE_NAMES[stage]}</span>
				<span className="tabular-nums">{Math.floor(share * 100)}%</span>
			</p>
			<div
				aria-label={`${crop.name} growth`}
				aria-valuemax={100}
				aria-valuemin={0}
				aria-valuenow={Math.floor(share * 100)}
				className="tf-stake-bar"
				role="progressbar"
				style={cssVars({ "--progress": share })}
			>
				{FARM_STAGE_NAMES.slice(1).map((name, i) => (
					<i key={name} style={cssVars({ "--at": (i + 1) / 4 })} />
				))}
			</div>
			<p className="tf-stake-line tf-hud-soft tabular-nums">
				{formatNumber(had)} of {formatNumber(water)} drips
			</p>
			{gained.runs > 0 ? (
				<span
					aria-hidden="true"
					className="tf-float tf-float-grow font-display font-extrabold tabular-nums"
					key={gained.runs}
				>
					+{formatNumber(gained.gain)}
				</span>
			) : null}
		</div>
	);
}

const FX = "/arcade/farm/tf2/fx";

/** Drops in the pour: across the stream (percent), start delay (s), size. */
const DROPS = [
	{ at: 8, delay: 0, size: 1 },
	{ at: 22, delay: 0.17, size: 0.8 },
	{ at: 34, delay: 0.08, size: 1.1 },
	{ at: 47, delay: 0.25, size: 0.9 },
	{ at: 58, delay: 0.12, size: 1 },
	{ at: 71, delay: 0.3, size: 0.75 },
	{ at: 83, delay: 0.05, size: 0.95 },
] as const;

/**
 * The bucket (TF2's 2Fort metal bucket) swings in over the plant and tips;
 * the water falls as TF2's own rain drops (effects/glowdrip, the sprite
 * rain_custom.pcf uses) and splashes on the soil (effects/splash_cluster).
 */
function Pour() {
	return (
		<span aria-hidden="true" className="tf-pour">
			<span className="tf-pour-rain">
				{DROPS.map((drop) => (
					// biome-ignore lint/performance/noImgElement: a 35 by 64 px TF2 rain sprite; next/image adds nothing here.
					<img
						alt=""
						className="tf-drop"
						decoding="async"
						draggable={false}
						height={64}
						key={drop.at}
						src={`${FX}/drip.webp`}
						style={cssVars({
							"--at": `${drop.at}%`,
							"--delay": `${drop.delay}s`,
							"--size": drop.size,
						})}
						width={35}
					/>
				))}
				{[18, 50, 80].map((at, i) => (
					// biome-ignore lint/performance/noImgElement: a 3 KB TF2 splash sprite; next/image adds nothing here.
					<img
						alt=""
						className="tf-splash"
						decoding="async"
						draggable={false}
						height={125}
						key={at}
						src={`${FX}/splash.webp`}
						style={cssVars({ "--at": `${at}%`, "--delay": `${i * 0.13}s` })}
						width={113}
					/>
				))}
			</span>
			<span className="tf-pour-can">
				<BucketArt className="size-full" />
			</span>
		</span>
	);
}

/** Seeds fall into the soil when you plant. */
function SeedDrop() {
	return (
		<span aria-hidden="true" className="tf-seeds">
			{[-26, -8, 10, 28].map((dx, i) => (
				<i
					key={dx}
					style={cssVars({ "--delay": `${i * 0.07}s`, "--dx": dx })}
				/>
			))}
		</span>
	);
}

/** Where the harvest pieces fly first, in em: right and up, then to the wallet. */
const BURST: readonly {
	coin?: boolean;
	delay: number;
	dx: number;
	dy: number;
	spin: number;
}[] = [
	{ delay: 0, dx: -6, dy: 7, spin: -50 },
	{ delay: 0.04, dx: -2, dy: 9.5, spin: 35 },
	{ delay: 0.02, dx: 2.5, dy: 8.5, spin: -25 },
	{ delay: 0.06, dx: 6, dy: 6.5, spin: 60 },
	{ coin: true, delay: 0.14, dx: -4, dy: 5.5, spin: 180 },
	{ coin: true, delay: 0.18, dx: -1, dy: 7.5, spin: -200 },
	{ coin: true, delay: 0.16, dx: 3, dy: 6, spin: 220 },
	{ coin: true, delay: 0.22, dx: 6.5, dy: 4.5, spin: -160 },
];

/** The harvest bursts out of the bed, hangs a moment, then flies to the wallet. */
function Burst({ cropId }: { cropId: string }) {
	const ref = useRef<HTMLSpanElement>(null);
	useLayoutEffect(() => {
		const el = ref.current;
		const wallet = el?.closest("section")?.querySelector("[data-wallet]");
		if (!(el && wallet)) {
			return;
		}
		const from = el.getBoundingClientRect();
		const to = wallet.getBoundingClientRect();
		el.style.setProperty("--to-x", `${to.left + to.width * 0.2 - from.left}px`);
		el.style.setProperty("--to-y", `${to.top + to.height / 2 - from.top}px`);
	}, []);
	return (
		<span aria-hidden="true" className="tf-burst" ref={ref}>
			{BURST.map((piece) => (
				<span
					className="tf-burst-piece"
					data-coin={piece.coin ? "" : undefined}
					key={`${piece.dx}:${piece.dy}`}
					style={cssVars({
						"--delay": `${piece.delay}s`,
						"--dx": piece.dx,
						"--dy": piece.dy,
						"--spin": `${piece.spin}deg`,
					})}
				>
					{piece.coin ? (
						<CreditsIcon className="size-full scale-100" />
					) : (
						<FruitArt className="size-full" id={cropId} />
					)}
				</span>
			))}
		</span>
	);
}

/**
 * The play area. `wet`, `pours` and `plants` are counters: each new value
 * plays its moment once. `burst` names the crop that was just harvested.
 */
export function FarmField({
	crop,
	stage,
	progress,
	water,
	canHarvest,
	fx,
	wet,
	pours,
	plants,
	burst,
}: {
	crop: { id: string; name: string } | null;
	stage: FarmStage;
	progress: number;
	water: number;
	canHarvest: boolean;
	fx: CropFx;
	wet: number;
	pours: number;
	plants: number;
	burst: { cropId: string; runs: number } | null;
}) {
	return (
		<div className="tf-field">
			<div className="tf-bed">
				<FarmProps />
				<div
					className="tf-plot"
					data-wet={wet > 0 ? "" : undefined}
					key={`wet-${wet}`}
				>
					<PlotArt planted={crop !== null} />
				</div>
				{crop ? (
					<div className="tf-crop">
						<div
							className="tf-crop-body"
							data-drink={fx.kind === "drink" ? "" : undefined}
							data-pop={fx.kind === "pop" ? "" : undefined}
							key={`${crop.id}-${stage}-${fx.runs}`}
						>
							<CropArt className="tf-crop-art" id={crop.id} stage={stage} />
						</div>
						<span className="sr-only">
							{crop.name}, {FARM_STAGE_NAMES[stage].toLowerCase()}
						</span>
						{fx.kind === "pop" ? (
							<span
								aria-hidden="true"
								className="tf-dust"
								key={`dust-${fx.runs}`}
							>
								<i />
								<i />
								<i />
							</span>
						) : null}
						{pours > 0 ? <Pour key={`pour-${pours}`} /> : null}
					</div>
				) : null}
				{plants > 0 ? <SeedDrop key={`seed-${plants}`} /> : null}
				{burst ? (
					<Burst cropId={burst.cropId} key={`burst-${burst.runs}`} />
				) : null}
			</div>
			<StakeSign
				canHarvest={canHarvest}
				crop={crop}
				progress={progress}
				stage={stage}
				water={water}
			/>
		</div>
	);
}
