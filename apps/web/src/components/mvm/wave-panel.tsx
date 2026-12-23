"use client";

// The open wave of the mission (#919, #1303): its squads as cards in order,
// and its own settings.

import { Button } from "@hype/ui/components/button";
import {
	Card,
	CardContent,
	CardHeader,
	CardTitle,
} from "@hype/ui/components/card";
import { PlusIcon } from "lucide-react";
import { useState } from "react";

import { type Wave, type WaveSpawn, withNewIds } from "@/lib/mvm/mission";
import { summarizeWave } from "@/lib/mvm/mission-checks";
import { squadOf } from "@/lib/mvm/presets/pieces";
import { insertAfter } from "@/lib/mvm/reorder";

import { CheckNotes } from "./check-notes";
import { Fold, KvField, TOUCH_ROW, ToggleField } from "./fields";
import { ListActions } from "./list-actions";
import { useMissionScene } from "./mission-scene";
import { NumberField } from "./number-field";
import { AddPresetSquad } from "./preset-squads";
import { RobotGridDialog } from "./robot-grid";
import { SortList } from "./sort-list";
import { SquadCard } from "./squad-card";

const plural = (count: number, one: string) =>
	`${count} ${one}${count === 1 ? "" : "s"}`;

export function WavePanel({
	count,
	index,
	onChange,
	onDuplicate,
	onMove,
	onRemove,
	wave,
}: {
	count: number;
	index: number;
	onChange: (wave: Wave) => void;
	onDuplicate: () => void;
	onMove: (to: number) => void;
	onRemove: () => void;
	wave: Wave;
}) {
	const { checks } = useMissionScene();
	const [openId, setOpenId] = useState<string | null>(null);
	const [adding, setAdding] = useState(false);
	const set = (patch: Partial<Wave>) => onChange({ ...wave, ...patch });
	const setSpawns = (spawns: WaveSpawn[]) => set({ spawns });
	const summary = summarizeWave(wave);
	const label = `Wave ${index + 1}`;
	return (
		<Card data-wave-panel="">
			<CardHeader className="flex flex-wrap items-center justify-between gap-2">
				<div className="grid gap-0.5">
					<CardTitle>{label}</CardTitle>
					<p className="text-muted-foreground text-xs">
						{plural(summary.robots, "robot")}
						{summary.tanks > 0 ? `, ${plural(summary.tanks, "tank")}` : ""},{" "}
						{summary.credits} credits
					</p>
				</div>
				<ListActions
					axis="row"
					count={count}
					index={index}
					label={label}
					onDuplicate={onDuplicate}
					onMove={onMove}
					onRemove={onRemove}
				/>
			</CardHeader>
			<CardContent className="grid min-w-0 gap-5">
				<CheckNotes
					checks={checks.filter(
						(check) => check.waveId === wave.id && !check.spawnId
					)}
				/>
				<SortList
					card={(spawn, { index: at, onGrab, onMove: moveSpawn }) => (
						<SquadCard
							count={wave.spawns.length}
							index={at}
							onChange={(next) =>
								setSpawns(
									wave.spawns.map((other) =>
										other.id === spawn.id ? next : other
									)
								)
							}
							onDuplicate={() => {
								const copy = withNewIds(spawn);
								setSpawns(insertAfter(wave.spawns, at, copy));
								setOpenId(copy.id);
							}}
							onGrab={onGrab}
							onMove={moveSpawn}
							onOpenChange={(open) => setOpenId(open ? spawn.id : null)}
							onRemove={() =>
								setSpawns(wave.spawns.filter((other) => other.id !== spawn.id))
							}
							open={openId === spawn.id}
							spawn={spawn}
							wave={wave}
						/>
					)}
					items={wave.spawns}
					onOrder={setSpawns}
					what="Squad"
				/>
				<div className="flex flex-wrap gap-2">
					<Button className={TOUCH_ROW} onClick={() => setAdding(true)}>
						<PlusIcon data-icon="inline-start" />
						Add robots
					</Button>
					<AddPresetSquad
						onAdded={setOpenId}
						title={`Add to wave ${index + 1}`}
						waveId={wave.id}
					/>
				</div>
				<div className="grid gap-5 sm:grid-cols-2">
					<NumberField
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
							hint="A failed wave restarts from here."
							label="Checkpoint"
							onChange={(checkpoint) => set({ checkpoint })}
						/>
						<ToggleField
							checked={wave.relays}
							hint="Fires wave_start_relay and wave_finished_relay, which open the map's doors on Valve's maps."
							label="Map relays"
							onChange={(relays) => set({ relays })}
						/>
					</div>
				</div>
				<Fold count={wave.extra.length} title="Other wave keys">
					<KvField
						hint="InitWaveOutput, Sound, Description and rafmod's wave keys."
						label="Other wave keys"
						nodes={wave.extra}
						onChange={(extra) => set({ extra })}
					/>
				</Fold>
			</CardContent>
			<RobotGridDialog
				onOpenChange={setAdding}
				onPick={(robot) => {
					const squad = squadOf(robot);
					setSpawns([...wave.spawns, squad]);
					setOpenId(squad.id);
				}}
				open={adding}
				title={`Add to wave ${index + 1}`}
			/>
		</Card>
	);
}
