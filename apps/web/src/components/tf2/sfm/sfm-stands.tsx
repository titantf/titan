"use client";

// Step 1, the set: a spot in a real TF2 map, or a studio backdrop. A map's
// spots are their names: the page has no picture of a spot it has not stood
// in, and a made-up one says nothing about the place. A studio backdrop's
// tile is the backdrop itself, and the frame the stage drew on it after.

import type { MapInfo } from "@hype/tf-stage";

import { SkeletonOf } from "@/components/site/skullet";

import { Choice } from "../choice";
import { SAMPLE_MAPS } from "./sfm-sample-maps";
import type { Stand } from "./sfm-sets";
import { mapStands, STUDIO } from "./sfm-sets";

/** The CSS background of a stand's tile: its drawn frame, else its swatch. */
export function standTile(
	stand: Stand,
	frames: Readonly<Record<string, string>>
) {
	const frame = frames[stand.id];
	return frame ? `center / cover no-repeat url("${frame}")` : stand.swatch;
}

function Tiles({
	at,
	frames,
	label,
	onStand,
	stands,
}: {
	/** The stand picked, or null while the maps are still being read. */
	at: Stand | null;
	frames: Readonly<Record<string, string>>;
	label: string;
	onStand: (id: string) => void;
	stands: readonly Stand[];
}) {
	return (
		<fieldset aria-label={label} className="grid grid-cols-3 gap-1.5">
			{stands.map((stand) => (
				<Choice
					className="p-1.5 pb-2 text-left"
					key={stand.id}
					on={stand.id === at?.id}
					onClick={() => onStand(stand.id)}
				>
					<span
						className="block aspect-video rounded-md"
						style={{ background: standTile(stand, frames) }}
					/>
					<span className="mt-1.5 block truncate px-0.5 text-sm font-medium">
						{stand.place}
					</span>
				</Choice>
			))}
		</fieldset>
	);
}

/** A map's spots, by name. */
function Spots({
	at,
	label,
	onStand,
	stands,
}: {
	at: Stand;
	label: string;
	onStand: (id: string) => void;
	stands: readonly Stand[];
}) {
	return (
		<fieldset aria-label={label} className="flex flex-wrap gap-1.5">
			{stands.map((stand) => (
				<Choice
					className="h-9 px-3 text-sm font-medium"
					key={stand.id}
					on={stand.id === at.id}
					onClick={() => onStand(stand.id)}
				>
					{stand.place}
				</Choice>
			))}
		</fieldset>
	);
}

function Heading({ children }: { children: string }) {
	return (
		<h3 className="font-display text-muted-foreground text-sm leading-none font-extrabold tracking-wide uppercase">
			{children}
		</h3>
	);
}

export function SfmStands({
	frames,
	maps,
	onStand,
	stand,
}: {
	/** Frames the stage drew of sets it has stood in, by stand id. */
	frames: Readonly<Record<string, string>>;
	/** The site's TF2 maps; null while the stage reads the list. */
	maps: readonly MapInfo[] | null;
	onStand: (id: string) => void;
	stand: Stand;
}) {
	return (
		<div className="space-y-3">
			<SkeletonOf data={maps} label="Finding the maps" sample={SAMPLE_MAPS}>
				{(list) => (
					<div className="space-y-3">
						{list.map((info) => (
							<div className="space-y-2" key={info.id}>
								<Heading>{info.name}</Heading>
								<Spots
									at={stand}
									label={info.name}
									onStand={onStand}
									stands={mapStands([info])}
								/>
							</div>
						))}
					</div>
				)}
			</SkeletonOf>
			<div className="space-y-2">
				<Heading>Studio</Heading>
				<Tiles
					at={maps === null ? null : stand}
					frames={frames}
					label="Studio"
					onStand={onStand}
					stands={STUDIO}
				/>
			</div>
		</div>
	);
}
