"use client";

import { Toggle } from "@hype/ui/components/toggle";
import { ToggleGroup, ToggleGroupItem } from "@hype/ui/components/toggle-group";
import { cn } from "@hype/ui/lib/utils";
import type { ReactNode } from "react";
import { useId, useState } from "react";

import { countLabel } from "@/lib/format";

import { safeTint } from "../shared/map-cover";
import type { HeatKind, HeatLayer, HeatLayers, Team } from "./heat";
import { cellStrength, HEAT_KINDS, layerIsEmpty } from "./heat";
import { Panel, PanelEmpty } from "./panel";
import { TEAM_FILL, TEAM_HEAT } from "./team";

const KIND_LABEL: Record<HeatKind, { one: string; title: string }> = {
	captures: { one: "capture", title: "Captures" },
	deaths: { one: "death", title: "Deaths" },
	kills: { one: "kill", title: "Kills" },
};

const TEAMS: Team[] = ["red", "blu"];

export interface FieldPicture {
	height: number;
	tint: string | null;
	url: string;
	width: number;
}

/**
 * "The field": the map's top-down picture as a dark plate with where RED and
 * BLU kill, die and capture painted over it. Pick the event with the chips,
 * switch a team off with its toggle. The numbers are also given as text.
 */
export function MapField({
	picture,
	heat,
	title,
}: {
	picture: FieldPicture | null;
	heat: HeatLayers | null;
	title: string;
}) {
	const [kind, setKind] = useState<HeatKind>("kills");
	const [shown, setShown] = useState<Record<Team, boolean>>({
		blu: true,
		red: true,
	});
	const layer = heat?.layers[kind] ?? null;
	const empty = !layer || layerIsEmpty(layer);
	const label = KIND_LABEL[kind];

	if (!picture) {
		return (
			<Panel id="map-field" title="The field">
				<PanelEmpty>No top-down picture of this map yet.</PanelEmpty>
			</Panel>
		);
	}

	return (
		<Panel
			aside={
				heat && heat.sampleOf > 0
					? `Sampled from ${countLabel(heat.sampleOf, "event")}`
					: null
			}
			id="map-field"
			title="The field"
		>
			{heat ? (
				<div className="mb-3 flex flex-wrap items-center justify-between gap-2">
					<ToggleGroup
						aria-label="Events to show"
						onValueChange={(value) => {
							const next = value[0] as HeatKind | undefined;
							if (next) {
								setKind(next);
							}
						}}
						size="sm"
						value={[kind]}
						variant="outline"
					>
						{HEAT_KINDS.map((k) => (
							<ToggleGroupItem key={k} value={k}>
								{KIND_LABEL[k].title}
							</ToggleGroupItem>
						))}
					</ToggleGroup>
					<fieldset className="flex gap-1">
						<legend className="sr-only">Teams to show</legend>
						{TEAMS.map((team) => (
							<Toggle
								key={team}
								onPressedChange={(pressed) =>
									setShown((s) => ({ ...s, [team]: pressed }))
								}
								pressed={shown[team]}
								size="sm"
								variant="outline"
							>
								<span
									aria-hidden="true"
									className={cn(
										"size-2.5 rounded-full transition-opacity",
										shown[team] ? "opacity-100" : "opacity-25"
									)}
									style={{ backgroundColor: TEAM_FILL[team] }}
								/>
								{team.toUpperCase()}
							</Toggle>
						))}
					</fieldset>
				</div>
			) : null}
			<Plate picture={picture} title={title}>
				{layer && !empty ? (
					<HeatSvg
						kind={kind}
						layer={layer}
						shown={shown}
						size={heat?.size ?? 64}
					/>
				) : null}
				{empty ? (
					<p className="absolute inset-x-3 bottom-3 rounded-md bg-black/60 px-3 py-2 text-center text-xs text-white/85">
						{heat
							? `No ${label.one}s recorded on this map yet.`
							: "No kills, deaths or captures recorded on this map yet."}
					</p>
				) : null}
			</Plate>
			{layer && !empty ? <Legend kind={kind} layer={layer} /> : null}
		</Panel>
	);
}

function Plate({
	picture,
	title,
	children,
}: {
	picture: FieldPicture;
	title: string;
	children: ReactNode;
}) {
	const ratio =
		picture.width > 0 && picture.height > 0
			? picture.width / picture.height
			: 1;
	const tint = safeTint(picture.tint);
	return (
		<div
			className="relative mx-auto w-full overflow-hidden rounded-lg bg-neutral-950"
			style={{
				aspectRatio: String(ratio),
				backgroundColor: tint
					? `color-mix(in oklab, ${tint} 25%, #0a0a0a)`
					: undefined,
				maxWidth: `min(100%, calc(72vh * ${ratio}))`,
			}}
		>
			{/* biome-ignore lint/performance/noImgElement: overview pictures come from media.titan.tf */}
			<img
				alt={`Top-down view of ${title}`}
				className="absolute inset-0 size-full object-contain opacity-80 brightness-[0.55] contrast-125 grayscale"
				decoding="async"
				height={picture.height || 2048}
				loading="lazy"
				src={picture.url}
				width={picture.width || 2048}
			/>
			{children}
		</div>
	);
}

function HeatSvg({
	layer,
	kind,
	shown,
	size,
}: {
	layer: HeatLayer;
	kind: HeatKind;
	shown: Record<Team, boolean>;
	size: number;
}) {
	const blurId = useId();
	const blur = kind === "captures" ? 1.1 : 0.7;
	return (
		<svg
			aria-hidden="true"
			className="absolute inset-0 size-full"
			preserveAspectRatio="none"
			viewBox={`0 0 ${size} ${size}`}
		>
			<defs>
				<filter height="140%" id={blurId} width="140%" x="-20%" y="-20%">
					<feGaussianBlur stdDeviation={blur} />
				</filter>
			</defs>
			{TEAMS.filter((team) => shown[team]).map((team) => (
				<g
					fill={TEAM_HEAT[team]}
					filter={`url(#${blurId})`}
					key={team}
					style={{ mixBlendMode: "screen" }}
				>
					{layer[team].map((cell) => (
						<rect
							height={1}
							key={`${cell.row}-${cell.col}`}
							opacity={cellStrength(cell.n, layer.max)}
							width={1}
							x={cell.col}
							y={cell.row}
						/>
					))}
				</g>
			))}
		</svg>
	);
}

function Legend({ kind, layer }: { kind: HeatKind; layer: HeatLayer }) {
	const { one } = KIND_LABEL[kind];
	return (
		<div className="mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-xs">
			<ul className="flex flex-wrap gap-x-4 gap-y-1">
				{TEAMS.map((team) => (
					<li className="flex items-center gap-1.5" key={team}>
						<span
							aria-hidden="true"
							className="size-2.5 rounded-full"
							style={{ backgroundColor: TEAM_FILL[team] }}
						/>
						<span className="font-medium">{team.toUpperCase()}</span>
						<span className="text-muted-foreground tabular-nums">
							{countLabel(layer.count[team], one)}
						</span>
					</li>
				))}
			</ul>
			<div
				aria-hidden="true"
				className="text-muted-foreground flex items-center gap-2"
			>
				<span>Few</span>
				<span className="h-2 w-20 rounded-full bg-gradient-to-r from-neutral-500/15 to-neutral-500" />
				<span>Many</span>
			</div>
		</div>
	);
}
