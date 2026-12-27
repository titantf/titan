"use client";

// The open wave of the mission (#919, #1303): its squads as cards in order,
// and its own settings. A squad's settings open over it (#1951).

import { Button } from "@hype/ui/components/button";
import {
	Card,
	CardContent,
	CardHeader,
	CardTitle,
} from "@hype/ui/components/card";
import { PlusIcon } from "lucide-react";

import { placeSpawn } from "@/lib/mvm/map-spots";
import { type Wave, type WaveSpawn, withNewIds } from "@/lib/mvm/mission";
import { summarizeWave } from "@/lib/mvm/mission-checks";
import { squadOf } from "@/lib/mvm/presets/pieces";
import { insertAfter, moveItem } from "@/lib/mvm/reorder";
import { squadTitle } from "@/lib/mvm/squad-waits";

import { CheckedField, CheckNotes, CheckPlaceProvider } from "./check-notes";
import { ToggleField } from "./fields";
import { ListActions } from "./list-actions";
import { useMissionScene } from "./mission-scene";
import { NumberField } from "./number-field";
import { FieldLabel } from "./options/field-label";
import { KeyFields } from "./options/key-fields";
import { PieceProvider, pieceAttribute } from "./piece";
import { AddPresetSquad } from "./preset-squads";
import { WaveRafmodMark } from "./rafmod-status";
import { RobotGridDialog } from "./robot-grid";
import { useOpenSettings } from "./settings-dialog";
import { SortList } from "./sort-list";
import { SquadCard } from "./squad-card";
import { useSquadCarryTools } from "./squad-carry";
import { PickFrame, useSelected } from "./squad-select";
import { SquadSettings } from "./squad-settings";
import { TOUCH_ROW } from "./touch";
import { WaveTimeline } from "./wave-timeline";

/** The wave settings that have a place above the search. */
const OWN_KEYS: ReadonlySet<string> = new Set(["checkpoint", "waitwhendone"]);

const plural = (count: number, one: string) =>
	`${count} ${one}${count === 1 ? "" : "s"}`;

export function WavePanel({
	adding,
	count,
	index,
	onAdding,
	onChange,
	onDuplicate,
	onMove,
	onRemove,
	wave,
}: {
	/** Whether the robots to add are open. */
	adding: boolean;
	count: number;
	index: number;
	onAdding: (open: boolean) => void;
	onChange: (wave: Wave) => void;
	onDuplicate: () => void;
	onMove: (to: number) => void;
	onRemove: () => void;
	wave: Wave;
}) {
	const { checks, mission, templates } = useMissionScene();
	const carry = useSquadCarryTools();
	const selected = useSelected();
	const settings = useOpenSettings();
	const set = (patch: Partial<Wave>) => onChange({ ...wave, ...patch });
	const setSpawns = (spawns: WaveSpawn[]) => set({ spawns });
	const setSpawn = (next: WaveSpawn) =>
		setSpawns(
			wave.spawns.map((other) => (other.id === next.id ? next : other))
		);
	const squadActions = (
		spawn: WaveSpawn,
		at: number,
		onMoveSquad: (to: number) => void,
		className?: string
	) => (
		<ListActions
			className={className}
			count={wave.spawns.length}
			index={at}
			label={squadTitle(wave, spawn, templates)}
			onDuplicate={() => {
				const copy = withNewIds(spawn);
				setSpawns(insertAfter(wave.spawns, at, copy));
				settings.open(copy.id);
			}}
			onMove={onMoveSquad}
			onRemove={() =>
				setSpawns(wave.spawns.filter((other) => other.id !== spawn.id))
			}
		/>
	);
	const summary = summarizeWave(wave);
	const label = `Wave ${index + 1}`;
	return (
		<Card
			className="overflow-clip"
			data-wave-panel=""
			{...pieceAttribute("wave", wave.id)}
		>
			<CardHeader className="flex flex-wrap items-center justify-between gap-2">
				<div className="grid gap-0.5">
					<CardTitle
						aria-level={2}
						className="flex items-center gap-1.5"
						role="heading"
					>
						{label}
						<WaveRafmodMark waveId={wave.id} />
					</CardTitle>
					<p className="text-muted-foreground text-xs">
						{plural(summary.robots, "robot")}
						{summary.tanks > 0 ? `, ${plural(summary.tanks, "tank")}` : ""},{" "}
						{summary.credits} credits
					</p>
				</div>
				<PieceProvider id={wave.id} kind="wave">
					<ListActions
						axis="row"
						count={count}
						index={index}
						label={label}
						onDuplicate={onDuplicate}
						onMove={onMove}
						onRemove={onRemove}
					/>
				</PieceProvider>
			</CardHeader>
			<CardContent className="grid min-w-0 gap-5">
				<CheckNotes
					checks={checks.filter(
						(check) =>
							check.waveId === wave.id && !(check.spawnId || check.field)
					)}
				/>
				<WaveTimeline onOpen={settings.open} openId={settings.id} wave={wave} />
				<SortList
					card={(spawn, { index: at, onGrab, onMove: moveSpawn }) => (
						<PickFrame id={spawn.id} label={`squad ${at + 1}`}>
							<SquadCard
								actions={squadActions(spawn, at, moveSpawn)}
								count={wave.spawns.length}
								index={at}
								onGrab={(event) => {
									carry?.grab(spawn.id, event);
									onGrab(event);
								}}
								onMove={moveSpawn}
								onOpen={() => settings.open(spawn.id)}
								open={settings.id === spawn.id}
								spawn={spawn}
								wave={wave}
							/>
						</PickFrame>
					)}
					group={new Set(selected?.ids)}
					items={wave.spawns}
					kind="spawn"
					onOrder={setSpawns}
					what="Squad"
				/>
				<div className="flex flex-wrap gap-2">
					<Button className={TOUCH_ROW} onClick={() => onAdding(true)}>
						<PlusIcon data-icon="inline-start" />
						Add robots
					</Button>
					<AddPresetSquad
						onAdded={settings.open}
						title={`Add to wave ${index + 1}`}
						waveId={wave.id}
					/>
				</div>
				<div className="grid @md:grid-cols-2 gap-5">
					<NumberField
						group="timer"
						hint="Seconds before the next wave starts on its own."
						label="Wait when done"
						onChange={(waitWhenDone) => set({ waitWhenDone })}
						range={{ min: 0, step: 5 }}
						slider={{ max: 180, min: 0, step: 5 }}
						value={wave.waitWhenDone}
					/>
					<div className="grid content-start gap-3">
						<ToggleField
							checked={wave.checkpoint}
							group="tasks"
							hint="A failed wave restarts from here."
							label="Checkpoint"
							onChange={(checkpoint) => set({ checkpoint })}
						/>
						<ToggleField
							checked={wave.relays}
							group="script"
							hint="Fires wave_start_relay and wave_finished_relay, which open the map's doors on Valve's maps."
							label="Map relays"
							onChange={(relays) => set({ relays })}
						/>
					</div>
				</div>
				<section className="grid gap-2">
					<FieldLabel
						group="other"
						hint="Sounds, messages, map events, bosses and everything else a wave can have."
						label="More wave settings"
					/>
					<CheckPlaceProvider value={{ waveId: wave.id }}>
						<CheckedField field="extra">
							<KeyFields
								block="wave"
								nodes={wave.extra}
								onChange={(extra) => set({ extra })}
								own={OWN_KEYS}
							/>
						</CheckedField>
					</CheckPlaceProvider>
				</section>
			</CardContent>
			<SquadSettings
				actions={(spawn, at) =>
					squadActions(
						spawn,
						at,
						(to) => setSpawns(moveItem(wave.spawns, at, to)),
						"sm:pointer-coarse:max-w-none"
					)
				}
				onChange={setSpawn}
				onWaveChange={onChange}
				wave={wave}
			/>
			<RobotGridDialog
				onOpenChange={onAdding}
				onPick={(robot) => {
					const squad = placeSpawn(
						squadOf(robot, mission.templates),
						mission.map
					);
					setSpawns([...wave.spawns, squad]);
					settings.open(squad.id);
				}}
				open={adding}
				title={`Add to wave ${index + 1}`}
			/>
		</Card>
	);
}
