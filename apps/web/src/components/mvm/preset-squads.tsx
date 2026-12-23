"use client";

// Adds a robot or a squad from Valve's missions to a wave (#1436): the robots
// of the game's own robot files, or whatever one mission sends.

import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { Spinner } from "@hype/ui/components/spinner";
import { Tabs, TabsList, TabsTrigger } from "@hype/ui/components/tabs";
import { cn } from "@hype/ui/lib/utils";
import { useQuery } from "@tanstack/react-query";
import { CopyPlusIcon } from "lucide-react";
import { type ReactNode, useState } from "react";

import type { KvNode } from "@/lib/mvm/keyvalues";
import {
	BOT_CLASSES,
	type BotClass,
	type Mission,
	type WaveSpawn,
} from "@/lib/mvm/mission";
import { ROBOT_FILES } from "@/lib/mvm/presets/catalog";
import { loadRobotFile } from "@/lib/mvm/presets/load";
import {
	addSquad,
	fileRobots,
	fileSource,
	missionRobots,
	type PieceSource,
	squadOf,
} from "@/lib/mvm/presets/pieces";
import { CLASS_IDS, classLabel, type RobotFace } from "@/lib/mvm/robots";
import { facesOf, groupLabel } from "@/lib/mvm/squad";

import { TOUCH_ICON, TOUCH_ROW } from "./fields";
import { PresetSource, usePresetTarget } from "./preset-source";
import { RobotIcon } from "./robot-face";

const MAX_ICONS = 4;

type Pick = (source: PieceSource, spawn: WaveSpawn) => void;

function Section({ children, title }: { children: ReactNode; title: string }) {
	return (
		<section className="grid gap-2">
			<h3 className="font-semibold text-sm">{title}</h3>
			<div className="grid grid-cols-3 gap-2 sm:grid-cols-5">{children}</div>
		</section>
	);
}

/** The robot grid's tile, for one robot or a squad of several. */
function PresetTile({
	faces,
	label,
	note,
	onPick,
}: {
	faces: readonly RobotFace[];
	label: string;
	note?: string;
	onPick: () => void;
}) {
	const more = faces.length - MAX_ICONS;
	const shown = (more > 0 ? faces.slice(0, MAX_ICONS - 1) : faces).map(
		(face, place) => ({ face, key: `${place}:${face.look}` })
	);
	return (
		<button
			className="flex min-w-0 flex-col items-center gap-2 rounded-xl bg-tint p-2.5 text-center text-xs transition-colors hover:bg-tint-strong focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring"
			onClick={onPick}
			title={faces.map((face) => face.label).join(", ")}
			type="button"
		>
			<span className="flex min-h-12 flex-wrap content-center justify-center gap-1">
				{shown.map(({ face, key }) => (
					<RobotIcon
						face={face}
						key={key}
						size={faces.length === 1 ? "lg" : "sm"}
					/>
				))}
				{more > 0 ? (
					<span className="flex size-7 items-center justify-center rounded-md bg-tint-strong tabular-nums">
						+{more + 1}
					</span>
				) : null}
			</span>
			<span className="line-clamp-2 min-w-0 max-w-full break-words font-medium">
				{label}
			</span>
			{note ? (
				<span className="text-muted-foreground tabular-nums">{note}</span>
			) : null}
		</button>
	);
}

/** Narrows the robots to one class, or none for all of them. */
function ClassFilter({
	onChange,
	value,
}: {
	onChange: (value: BotClass | null) => void;
	value: BotClass | null;
}) {
	return (
		<div className="flex flex-wrap gap-1">
			<Button
				aria-pressed={value === null}
				className={TOUCH_ROW}
				onClick={() => onChange(null)}
				variant={value === null ? "default" : "outline"}
			>
				All
			</Button>
			{BOT_CLASSES.map((botClass) => {
				const on = value === botClass;
				return (
					<Button
						aria-label={classLabel(botClass)}
						aria-pressed={on}
						className={cn("p-0.5", TOUCH_ICON, on && "bg-brand/40")}
						key={botClass}
						onClick={() => onChange(on ? null : botClass)}
						size="icon"
						title={classLabel(botClass)}
						variant="outline"
					>
						<RobotIcon
							face={{ giant: false, look: CLASS_IDS[botClass] }}
							size="sm"
						/>
					</Button>
				);
			})}
		</div>
	);
}

const loadRobots = () =>
	Promise.all(
		ROBOT_FILES.map(async ({ file, title }) => {
			const { templates } = await loadRobotFile(file);
			return { file, robots: fileRobots(templates), title };
		})
	);

/** Every robot of the game's robot files. */
function FileRobots({ onPick }: { onPick: Pick }) {
	const [only, setOnly] = useState<BotClass | null>(null);
	const files = useQuery({
		queryFn: loadRobots,
		queryKey: ["mvm-presets", "robots"],
		staleTime: Number.POSITIVE_INFINITY,
	});
	if (files.isPending) {
		return (
			<p className="flex items-center gap-2 py-6 text-muted-foreground text-sm">
				<Spinner />
				Loading robots…
			</p>
		);
	}
	if (files.isError) {
		return (
			<div className="grid justify-items-start gap-2 py-4">
				<p className="text-destructive text-sm">Couldn't load the robots.</p>
				<Button onClick={() => files.refetch()} size="sm" variant="secondary">
					Try again
				</Button>
			</div>
		);
	}
	return (
		<div className="grid gap-5" data-preset-robots="">
			<ClassFilter onChange={setOnly} value={only} />
			{files.data.map(({ file, robots, title }) => {
				const shown = robots.filter(
					({ face }) => only === null || face.look === CLASS_IDS[only]
				);
				return shown.length > 0 ? (
					<Section key={file} title={title}>
						{shown.map(({ face, key, robot }) => (
							<PresetTile
								faces={[face]}
								key={key}
								label={face.label}
								onPick={() => onPick(fileSource(file), squadOf(robot))}
							/>
						))}
					</Section>
				) : null;
			})}
		</div>
	);
}

/** What a squad's tile is called: its robot, or how a group is sent. */
function squadLabel(
	{ name, spawner }: WaveSpawn,
	templates: readonly KvNode[]
): string {
	if (spawner?.kind === "raw") {
		return groupLabel(spawner);
	}
	return facesOf(spawner, templates)[0]?.label ?? name;
}

/** Everything one mission sends: its squads by wave, then each robot once. */
function MissionPieces({ onPick, source }: { onPick: Pick; source: Mission }) {
	return (
		<div className="grid gap-5" data-preset-squads="">
			{source.waves.map((wave, i) => (
				<Section key={wave.id} title={`Wave ${i + 1}`}>
					{wave.spawns.map((spawn) => (
						<PresetTile
							faces={facesOf(spawn.spawner, source.templates)}
							key={spawn.id}
							label={squadLabel(spawn, source.templates)}
							note={
								spawn.support === "unlimited"
									? "All wave long"
									: `× ${spawn.totalCount || "1"}`
							}
							onPick={() => onPick(source, spawn)}
						/>
					))}
				</Section>
			))}
			<Section title="Single robots">
				{missionRobots(source).map(({ face, key, robot }) => (
					<PresetTile
						faces={[face]}
						key={key}
						label={face.label}
						onPick={() => onPick(source, squadOf(robot))}
					/>
				))}
			</Section>
		</div>
	);
}

type Tab = "missions" | "robots";

/** Stands beside Add robots in the open wave. */
export function AddPresetSquad({
	onAdded,
	title,
	waveId,
}: {
	onAdded: (id: string) => void;
	title: string;
	waveId: string;
}) {
	const target = usePresetTarget();
	const [open, setOpen] = useState(false);
	const [tab, setTab] = useState<Tab>("robots");
	if (!target) {
		return null;
	}
	const pick: Pick = (source, spawn) => {
		const { id, mission } = addSquad(target.mission, source, spawn, waveId);
		setOpen(false);
		target.onChange(mission);
		onAdded(id);
	};
	return (
		<>
			<Button
				className={TOUCH_ROW}
				onClick={() => setOpen(true)}
				variant="secondary"
			>
				<CopyPlusIcon data-icon="inline-start" />
				Add from a preset
			</Button>
			<Dialog onOpenChange={setOpen} open={open}>
				<DialogContent className="sm:max-w-2xl">
					<DialogHeader>
						<DialogTitle>{title}</DialogTitle>
						<DialogDescription>
							One of the game's own robots, or a squad from a Valve mission.
						</DialogDescription>
					</DialogHeader>
					<Tabs onValueChange={(value) => setTab(value as Tab)} value={tab}>
						<TabsList aria-label="What to add">
							<TabsTrigger value="robots">Robots</TabsTrigger>
							<TabsTrigger value="missions">From a mission</TabsTrigger>
						</TabsList>
					</Tabs>
					{tab === "robots" ? (
						<FileRobots onPick={pick} />
					) : (
						<PresetSource map={target.mission.map}>
							{(source) => <MissionPieces onPick={pick} source={source} />}
						</PresetSource>
					)}
				</DialogContent>
			</Dialog>
		</>
	);
}
