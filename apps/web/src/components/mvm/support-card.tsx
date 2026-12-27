"use client";

// Support missions (#919, #1303): snipers, spies, engineers and sentry busters
// that the game sends on a cooldown across a run of waves. Each is one line;
// its settings open over the page like a squad's (#1951).

import { Button } from "@hype/ui/components/button";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@hype/ui/components/card";
import { Dialog } from "@hype/ui/components/dialog";
import { ChevronRightIcon } from "lucide-react";
import type { ReactNode } from "react";

import { placeEntry } from "@/lib/mvm/map-spots";
import {
	type Bot,
	type MissionEntry,
	newMissionEntry,
	OBJECTIVES,
	type Objective,
	withNewIds,
} from "@/lib/mvm/mission";
import {
	OTHER_SPAWN_KEYS,
	settingsOf,
	withSettings,
} from "@/lib/mvm/other-spawns";
import { insertAfter, moveItem } from "@/lib/mvm/reorder";
import { classBot, templateBot } from "@/lib/mvm/robot-picks";
import type { RobotFace } from "@/lib/mvm/robots";
import { tabsOf } from "@/lib/mvm/settings-tabs";
import { facesOf } from "@/lib/mvm/squad";

import { CheckedField, CheckNotes, CheckPlaceProvider } from "./check-notes";
import { ChoiceField, FIELD_GRID } from "./fields";
import { Grip, ListActions } from "./list-actions";
import { useMissionScene } from "./mission-scene";
import { NumberField } from "./number-field";
import { FieldLabel } from "./options/field-label";
import { KeyFields } from "./options/key-fields";
import { SpawnField } from "./options/spawn-field";
import { PieceProvider } from "./piece";
import { RobotIcon } from "./robot-face";
import {
	lineOf,
	SettingsPanel,
	useOpenSettings,
	useShown,
} from "./settings-dialog";
import { OnTab, useSettingsTab } from "./settings-tab";
import { SortList, type SortTools } from "./sort-list";
import { advancedIn, SpawnerFields } from "./spawner-fields";

/** The support settings that have a place above the search. */
const OWN_KEYS: ReadonlySet<string> = new Set([
	...OTHER_SPAWN_KEYS,
	"beginatwave",
	"cooldowntime",
	"desiredcount",
	"initialcooldown",
	"objective",
	"runforthismanywaves",
	"where",
]);

const OWN_TAB = { advanced: true, label: "Mission" };

interface Kind {
	look: RobotFace["look"];
	name: string;
	robot: () => Bot;
	where: string;
}

const KINDS: Readonly<Record<Objective, Kind>> = {
	DestroySentries: {
		look: "buster",
		name: "Sentry buster",
		robot: () => templateBot("T_TFBot_SentryBuster"),
		where: "spawnbot_mission_sentrybuster",
	},
	Engineer: {
		look: "engineer",
		name: "Engineer",
		robot: () => classBot("Engineer"),
		where: "spawnbot",
	},
	Sniper: {
		look: "sniper",
		name: "Sniper",
		robot: () => classBot("Sniper"),
		where: "spawnbot_mission_sniper",
	},
	Spy: {
		look: "spy",
		name: "Spy",
		robot: () => classBot("Spy"),
		where: "spawnbot_mission_spy",
	},
};

const OBJECTIVE_OPTIONS = OBJECTIVES.map((value) => ({
	icon: (
		<RobotIcon face={{ giant: false, look: KINDS[value].look }} size="sm" />
	),
	label: KINDS[value].name,
	value,
}));

/** A new support mission, from the places this map has for it. */
function newEntry(objective: Objective, map: string): MissionEntry {
	const { robot, where } = KINDS[objective];
	const entry = {
		...newMissionEntry(),
		objective,
		spawner: robot(),
		where: [where],
	};
	return placeEntry(entry, map);
}

/** "Waves 2 to 4" */
function wavesLine({ beginAtWave, runForWaves }: MissionEntry): string {
	const first = Number(beginAtWave || 1);
	const last = first + Number(runForWaves || 1) - 1;
	if (!(Number.isFinite(first) && Number.isFinite(last))) {
		return "";
	}
	return last > first ? `Waves ${first} to ${last}` : `Wave ${first}`;
}

function EntryFields({
	entry,
	onChange,
}: {
	entry: MissionEntry;
	onChange: (entry: MissionEntry) => void;
}) {
	const tab = useSettingsTab();
	const set = (patch: Partial<MissionEntry>) =>
		onChange({ ...entry, ...patch });
	return (
		<div className="grid min-w-0 gap-7">
			{/* Kept while the Mission tab is open, so a group keeps its open robot. */}
			<div className="min-w-0" hidden={tab === "squad"}>
				<SpawnerFields
					allowTank={false}
					block="mission"
					extra={entry.extra}
					onChange={set}
					spawner={entry.spawner}
				/>
			</div>
			<OnTab tab="squad">
				<ChoiceField
					group="tasks"
					label="What it does"
					onChange={(objective) => set({ objective })}
					options={OBJECTIVE_OPTIONS}
					value={entry.objective}
				/>
				<div className={FIELD_GRID}>
					<NumberField
						group="wave"
						label="From wave"
						onChange={(beginAtWave) => set({ beginAtWave })}
						range={{ min: 1 }}
						start={1}
						value={entry.beginAtWave}
					/>
					<NumberField
						group="wave"
						label="For this many waves"
						onChange={(runForWaves) => set({ runForWaves })}
						range={{ min: 1 }}
						start={1}
						value={entry.runForWaves}
					/>
					<NumberField
						group="players"
						label="How many at once"
						onChange={(desiredCount) => set({ desiredCount })}
						range={{ min: 1 }}
						start={1}
						value={entry.desiredCount}
					/>
					<NumberField
						group="timer"
						hint="Seconds from the start of the wave."
						label="First wait"
						onChange={(initialCooldown) => set({ initialCooldown })}
						slider={{ max: 120, min: 0, step: 1 }}
						value={entry.initialCooldown}
					/>
					<NumberField
						group="timer"
						hint="Seconds."
						label="Wait before the next"
						onChange={(cooldownTime) => set({ cooldownTime })}
						slider={{ max: 120, min: 0, step: 1 }}
						value={entry.cooldownTime}
					/>
				</div>
				<CheckedField field="where">
					<SpawnField
						onChange={(where) => set({ where })}
						value={entry.where}
					/>
				</CheckedField>
			</OnTab>
			<OnTab tab="advanced">
				<section className="grid gap-2">
					<FieldLabel group="other" label="More settings" />
					<KeyFields
						block="mission"
						nodes={settingsOf(entry.extra)}
						onChange={(settings) =>
							set({ extra: withSettings(entry.extra, settings) })
						}
						own={OWN_KEYS}
					/>
				</section>
			</OnTab>
		</div>
	);
}

function EntryCard({
	actions,
	count,
	entry,
	onOpen,
	open,
	tools,
}: {
	actions: ReactNode;
	count: number;
	entry: MissionEntry;
	onOpen: () => void;
	/** Whether its settings are open. */
	open: boolean;
	tools: SortTools;
}) {
	const { checks, templates } = useMissionScene();
	const { look, name } = KINDS[entry.objective];
	const [face = { giant: false, look }] = facesOf(entry.spawner, templates);
	return (
		<div
			className="grid min-w-0 gap-2 rounded-xl bg-muted/50 p-2"
			data-support-card=""
		>
			<div className="flex min-w-0 items-center gap-1">
				<Grip
					at={tools.index}
					count={count}
					label={name}
					onMove={tools.onMove}
					onPointerDown={tools.onGrab}
				/>
				<button
					aria-expanded={open}
					aria-haspopup="dialog"
					className="flex min-h-11 min-w-0 flex-1 items-center gap-3 rounded-lg p-1 text-left text-sm transition-colors hover:bg-tint focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring"
					onClick={onOpen}
					type="button"
				>
					<RobotIcon face={face} />
					<span className="grid min-w-0 flex-1 gap-0.5">
						<span className="truncate font-semibold">{name}</span>
						<span className="text-muted-foreground text-xs tabular-nums">
							{wavesLine(entry)}
						</span>
					</span>
					<ChevronRightIcon className="size-4 shrink-0 text-muted-foreground" />
				</button>
				<div className="@max-md:hidden">{actions}</div>
			</div>
			<CheckNotes
				checks={checks.filter((check) => check.entryId === entry.id)}
			/>
		</div>
	);
}

/** The open support mission's settings, with the ones before and after it. */
function EntrySettings({
	actions,
	entries,
	onChange,
}: {
	actions: (entry: MissionEntry, index: number) => ReactNode;
	entries: readonly MissionEntry[];
	onChange: (entry: MissionEntry) => void;
}) {
	const { checks, mission } = useMissionScene();
	const { id, open: openSettings, tab } = useOpenSettings();
	const close = () => openSettings(null);
	const { index, item: entry, open } = useShown(entries, id, close);
	const count = Math.max(entries.length, index + 1);
	return (
		<Dialog
			onOpenChange={(next) => {
				if (!next) {
					close();
				}
			}}
			open={open}
		>
			{entry ? (
				<PieceProvider id={entry.id} kind="entry">
					<SettingsPanel
						actions={actions(entry, index)}
						advanced={
							settingsOf(entry.extra).length +
							advancedIn(entry.spawner, mission.map)
						}
						checks={checks.filter((check) => check.entryId === entry.id)}
						count={count}
						id={entry.id}
						index={index}
						line={() => lineOf(`entry:${entry.id}`)}
						onStep={(to) => openSettings(entries[to]?.id ?? entry.id, tab)}
						onTab={(next) => openSettings(entry.id, next)}
						place={`Support mission ${index + 1} of ${count}`}
						tab={tab}
						tabs={tabsOf(entry.spawner, OWN_TAB)}
						title={KINDS[entry.objective].name}
						what="support mission"
					>
						<CheckPlaceProvider value={{ entryId: entry.id }}>
							<EntryFields entry={entry} onChange={onChange} />
						</CheckPlaceProvider>
					</SettingsPanel>
				</PieceProvider>
			) : null}
		</Dialog>
	);
}

export function SupportCard({
	entries,
	onChange,
}: {
	entries: MissionEntry[];
	onChange: (entries: MissionEntry[]) => void;
}) {
	const { mission } = useMissionScene();
	const settings = useOpenSettings();
	const entryActions = (
		entry: MissionEntry,
		at: number,
		onMove: (to: number) => void,
		className?: string
	) => (
		<ListActions
			className={className}
			count={entries.length}
			index={at}
			label={KINDS[entry.objective].name}
			onDuplicate={() => {
				const copy = withNewIds(entry);
				onChange(insertAfter(entries, at, copy));
				settings.open(copy.id);
			}}
			onMove={onMove}
			onRemove={() => onChange(entries.filter(({ id }) => id !== entry.id))}
		/>
	);
	return (
		<Card className="overflow-clip">
			<CardHeader>
				<CardTitle aria-level={2} role="heading">
					Support missions
				</CardTitle>
				<CardDescription>
					Robots sent on their own timer over a run of waves, such as snipers or
					a sentry buster.
				</CardDescription>
			</CardHeader>
			<CardContent className="grid min-w-0 gap-3">
				<SortList
					card={(entry, tools) => (
						<EntryCard
							actions={entryActions(entry, tools.index, tools.onMove)}
							count={entries.length}
							entry={entry}
							onOpen={() => settings.open(entry.id)}
							open={settings.id === entry.id}
							tools={tools}
						/>
					)}
					items={entries}
					kind="entry"
					onOrder={onChange}
					what="Support mission"
				/>
				<div className="flex flex-wrap gap-1.5">
					{OBJECTIVES.map((objective) => {
						const { look, name } = KINDS[objective];
						return (
							<Button
								className="h-11"
								key={objective}
								onClick={() => {
									const entry = newEntry(objective, mission.map);
									onChange([...entries, entry]);
									settings.open(entry.id);
								}}
								variant="outline"
							>
								<RobotIcon face={{ giant: false, look }} size="sm" />
								Add {name.toLowerCase()}
							</Button>
						);
					})}
				</div>
			</CardContent>
			<EntrySettings
				actions={(entry, at) =>
					entryActions(
						entry,
						at,
						(to) => onChange(moveItem(entries, at, to)),
						"sm:pointer-coarse:max-w-none"
					)
				}
				entries={entries}
				onChange={(next) =>
					onChange(
						entries.map((other) => (other.id === next.id ? next : other))
					)
				}
			/>
		</Card>
	);
}
