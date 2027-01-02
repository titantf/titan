"use client";

// The 3D preview of a species (#3608): its own model in each of its skins and
// colours, and at every size it can have. The picture stays until the model
// is drawn, and when it can't be. In low performance mode it stays until the
// viewer asks for 3D.
import { PET_COLOURS, PET_SIZE_NORMAL } from "@hype/contracts/pets/gene-looks";
import { petPicture } from "@hype/contracts/pets/picture";
import type { PetSpecies } from "@hype/contracts/pets/species";
import { petColourName } from "@hype/contracts/pets/words";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@hype/ui/components/select";
import { Slider } from "@hype/ui/components/slider";
import { cn } from "@hype/ui/lib/utils";
import dynamic from "next/dynamic";
import { type ReactNode, useState, useSyncExternalStore } from "react";

import {
	createStageControl,
	StageControlContext,
} from "@/components/items/inspect/stage-control";
import { TurnButtons } from "@/components/items/inspect/view-buttons";
import { ItemPicture } from "@/components/items/item-picture";
import { useDebouncedValue } from "@/hooks/use-debounced-value";

const PetStage = dynamic(
	() => import("@/components/items/inspect/pet-stage").then((m) => m.PetStage),
	{ ssr: false }
);

/** How long the size rests before the model is drawn at it. */
const SIZE_DELAY_MS = 150;

function Control({ children, label }: { children: ReactNode; label: string }) {
	return (
		<div className="space-y-1.5">
			<p className="font-medium text-sm">{label}</p>
			{children}
		</div>
	);
}

const colourLabel = (colour: string) => petColourName(colour) || "Own colours";

function ColourPicker({
	onChange,
	value,
}: {
	onChange: (colour: string) => void;
	value: string;
}) {
	return (
		<fieldset className="flex flex-wrap gap-2">
			<legend className="sr-only">Colour</legend>
			{PET_COLOURS.map((colour) => (
				<button
					aria-label={colourLabel(colour)}
					aria-pressed={colour === value}
					className={cn(
						"relative size-8 rounded-full shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--foreground)_30%,transparent)] outline-none after:absolute after:-inset-1 focus-visible:ring-2 focus-visible:ring-ring",
						colour === value &&
							"ring-2 ring-foreground ring-offset-2 ring-offset-card",
						// Its own colours: a slashed, empty swatch.
						!colour &&
							"bg-[linear-gradient(135deg,transparent_46%,currentColor_46%,currentColor_54%,transparent_54%)] text-muted-foreground"
					)}
					key={colour || "own"}
					onClick={() => onChange(colour)}
					style={colour ? { backgroundColor: `#${colour}` } : undefined}
					title={colourLabel(colour)}
					type="button"
				/>
			))}
		</fieldset>
	);
}

const skinLabel = (skin: number, normal: number) =>
	skin === normal ? "Normal" : `Number ${skin}`;

export function SpeciesStage({
	colourable,
	id,
	name,
	size: limits,
	skins,
}: Pick<PetSpecies, "colourable" | "id" | "name" | "size"> & {
	/** The skins of the model it can have, its normal one first. */
	skins: readonly number[];
}) {
	const normal = skins[0] ?? 0;
	const [skin, setSkin] = useState(normal);
	const [colour, setColour] = useState("");
	const [size, setSize] = useState(
		Math.min(limits.max, Math.max(limits.min, PET_SIZE_NORMAL))
	);
	const [control] = useState(() => createStageControl(false));
	const state = useSyncExternalStore(
		control.subscribe,
		control.state,
		control.state
	);
	const drawn = state === "ready";
	// A drag passes many sizes, and each one drawn is a viewer of its own.
	const drawnSize = useDebouncedValue(size, SIZE_DELAY_MS);
	return (
		<div className="space-y-4 rounded-xl bg-card p-4">
			{/* As high as the stage, so nothing moves once it is there. */}
			<div className="relative aspect-video max-h-[440px] min-h-[260px] w-full overflow-hidden rounded-xl bg-tint">
				{drawn ? null : (
					<div className="absolute inset-0 flex items-center justify-center">
						<div className="flex size-48 items-center justify-center">
							<ItemPicture
								item={{ image: petPicture({ name }), itemId: null, name }}
								preview={false}
								priority
								size={256}
							/>
						</div>
					</div>
				)}
				{/* The button for 3D lies over the picture. */}
				<div className={cn(!drawn && "invisible [&_[data-show-3d]]:visible")}>
					<StageControlContext.Provider value={control}>
						<PetStage
							largest={limits.max}
							name={name}
							pet={{
								colour,
								effect: "",
								size: drawnSize,
								skin,
								species: id,
							}}
							unusual={undefined}
						/>
					</StageControlContext.Provider>
				</div>
				{drawn ? (
					<div className="absolute right-3 bottom-3 flex gap-1.5">
						<TurnButtons control={control} ready />
					</div>
				) : null}
			</div>
			{state === "failed" ? (
				<p className="text-muted-foreground text-sm">
					This browser could not show the 3D model.
				</p>
			) : (
				<>
					{skins.length > 1 ? (
						<Control label="Skin">
							<Select
								onValueChange={(value) => setSkin(Number(value))}
								value={String(skin)}
							>
								<SelectTrigger aria-label="Skin" className="w-full">
									<SelectValue>
										{(value: string) => skinLabel(Number(value), normal)}
									</SelectValue>
								</SelectTrigger>
								<SelectContent>
									{skins.map((entry) => (
										<SelectItem key={entry} value={String(entry)}>
											{skinLabel(entry, normal)}
										</SelectItem>
									))}
								</SelectContent>
							</Select>
						</Control>
					) : null}
					{colourable ? (
						<Control label={`Colour: ${colourLabel(colour)}`}>
							<ColourPicker onChange={setColour} value={colour} />
						</Control>
					) : null}
					<Control label={`Size: ${size}%`}>
						<Slider
							max={limits.max}
							min={limits.min}
							onValueChange={(next) => {
								const [value = size] = Array.isArray(next) ? next : [next];
								setSize(value);
							}}
							step={1}
							thumbLabel="Size"
							value={[size]}
						/>
						<p className="flex justify-between text-muted-foreground text-xs tabular-nums">
							<span>{limits.min}%</span>
							<span>{limits.max}%</span>
						</p>
					</Control>
				</>
			)}
		</div>
	);
}
