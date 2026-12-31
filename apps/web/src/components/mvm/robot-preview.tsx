"use client";

// The robot as it is set right now (#1618, #1961), beside its settings: its
// model at its size next to a player's, its health, what it carries and wears
// and what it is known for.

import { cn } from "@hype/ui/lib/utils";
import type { ReactNode } from "react";

import { Tf2ItemTile } from "@/components/items/tf2-item-tile";
import { Tip } from "@/components/mvm/options/tip";
import { StatLines } from "@/components/tf2/stat-lines";
import type { KvNode } from "@/lib/mvm/keyvalues";
import type { Bot, Tank } from "@/lib/mvm/mission";
import { clamp, numberOf, numberText } from "@/lib/mvm/numbers";
import {
	type Carried,
	carriedBy,
	previewOf,
	type RobotPreview,
	rowStats,
} from "@/lib/mvm/robot-preview";
import { traitsOf } from "@/lib/mvm/robot-traits";
import { faceOf } from "@/lib/mvm/robots";
import { Hint } from "./fields";
import { useMissionScene } from "./mission-scene";
import { OptionIcon } from "./options/look";
import { RobotIcon } from "./robot-face";
import { RobotNotes, RobotStage } from "./robot-stage";
import { useSettingsTab } from "./settings-tab";
import { TraitIcons } from "./trait-icons";
import { useItemLook, useSlotOf } from "./use-item-look";

/** A robot this many times a player's size fills the picture. */
const FULL_SIZE = 2;
const MIN_SIZE = 0.3;

const STAGE =
	"relative flex h-36 w-28 shrink-0 items-end justify-center overflow-hidden rounded-xl @3xl:h-60 @3xl:w-full";

function Portrait({
	className,
	cls,
	size,
}: {
	className?: string;
	cls: string;
	size: number;
}) {
	const shown = clamp(size, { max: FULL_SIZE, min: MIN_SIZE }) / FULL_SIZE;
	return (
		// biome-ignore lint/performance/noImgElement: a fixed still from public/, served as it is
		<img
			alt=""
			className={cn(
				"w-auto max-w-none object-contain object-bottom transition-[height] motion-reduce:transition-none",
				className
			)}
			decoding="async"
			draggable={false}
			height={400}
			loading="lazy"
			src={`/art/classes/${cls}-blu.webp`}
			style={{ height: `${shown * 100}%` }}
			width={320}
		/>
	);
}

/** The class at its size, with the shadow of a player when it is not theirs;
 * a robot of no class by its icon. */
function Picture({ cls, face, size }: RobotPreview) {
	if (!cls || face.look === "buster") {
		return <RobotIcon face={face} size="lg" />;
	}
	return (
		<>
			{size === 1 ? null : (
				<Portrait
					className="absolute bottom-0 -left-2 opacity-25 brightness-0 dark:invert"
					cls={cls}
					size={1}
				/>
			)}
			<Portrait className="relative" cls={cls} size={size} />
		</>
	);
}

function Fact({
	children,
	group,
	label,
}: {
	children: ReactNode;
	group: string;
	label: string;
}) {
	return (
		<Tip text={label}>
			<span className="inline-flex items-center gap-1.5 font-medium text-sm tabular-nums">
				<OptionIcon group={group} />
				<span className="sr-only">{label}: </span>
				{children}
			</span>
		</Tip>
	);
}

function CarriedItem({
	cls,
	item: { name, stats, used },
}: {
	cls: RobotPreview["cls"];
	item: Carried;
}) {
	const look = useItemLook(name, cls);
	const tip = used ? look.name : `${look.name}, not used`;
	return (
		<li>
			<Tip text={tip}>
				<span className={cn("inline-flex", used ? "" : "opacity-35")}>
					{/* No name: the tip says it. */}
					<Tf2ItemTile
						className={cn(
							"size-10 shrink-0 p-0.5",
							stats.length > 0 && "ring-2 ring-brand-text"
						)}
						icon={look.icon}
						src={look.src}
					/>
					<span className="sr-only">{tip}</span>
				</span>
			</Tip>
		</li>
	);
}

/** Stats of one weapon; the editor beside it has them all. */
const MAX_STATS = 5;

/** The stats of one weapon under its name, as in the game's tooltip. */
function CarriedStats({
	cls,
	item: { name, stats },
}: {
	cls: RobotPreview["cls"];
	item: Carried;
}) {
	const look = useItemLook(name, cls);
	return <NamedStats name={look.name} stats={stats} />;
}

function NamedStats({
	name,
	stats,
}: {
	name: string;
	stats: Carried["stats"];
}) {
	return stats.length > 0 ? (
		<div className="grid min-w-0 gap-1">
			<span className="truncate font-medium text-xs">{name}</span>
			<StatLines
				className="text-xs"
				label={`Stats of ${name}`}
				max={MAX_STATS}
				stats={stats}
			/>
		</div>
	) : null;
}

/**
 * The picture, the facts and what stands under them. With no room beside the
 * settings it is on the tabs about how the robot looks only.
 */
function PreviewCard({
	action,
	children,
	stage,
	title,
}: {
	/** The button that swaps it for another; none where it is only shown. */
	action?: ReactNode;
	children: ReactNode;
	stage: ReactNode;
	title: string;
}) {
	const tab = useSettingsTab();
	return (
		<section
			aria-label={`Preview of ${title}`}
			className={cn(
				"@3xl:sticky @3xl:top-0 @3xl:order-last flex @3xl:grid min-w-0 items-start gap-3 rounded-xl bg-tint p-2.5",
				tab !== "robot" && tab !== "cosmetics" && "@max-3xl:hidden"
			)}
			data-robot-preview=""
		>
			{stage}
			<div className="grid min-w-0 flex-1 gap-2">
				{children}
				{action ? <div className="flex">{action}</div> : null}
			</div>
		</section>
	);
}

const count = (value: number) => value.toLocaleString("en-US");

/** A robot of the open mission. */
export function BotPreview({ action, bot }: { action: ReactNode; bot: Bot }) {
	const { templates } = useMissionScene();
	return <BotCard action={action} bot={bot} templates={templates} />;
}

/** A robot of any mission, with the templates that mission has. */
export function BotCard({
	action,
	bot,
	templates,
}: {
	action?: ReactNode;
	bot: Bot;
	templates: readonly KvNode[];
}) {
	const preview = previewOf(bot, templates);
	const { cls, face, full, health, kind, outside, size } = preview;
	const carried = carriedBy(preview, useSlotOf(cls));
	const under = [kind === face.label ? "" : kind, full.skill]
		.filter(Boolean)
		.join(", ");
	return (
		<PreviewCard
			action={action}
			stage={
				<RobotStage
					className={STAGE}
					picture={<Picture {...preview} />}
					preview={preview}
				/>
			}
			title={face.label}
		>
			<div className="grid min-w-0">
				<span className="truncate font-semibold">{face.label}</span>
				{under ? (
					<span className="truncate text-muted-foreground text-xs">
						{under}
					</span>
				) : null}
			</div>
			<div className="flex flex-wrap gap-x-3 gap-y-1.5">
				<Fact group="health" label="Health">
					{health === null ? "From template" : count(health)}
				</Fact>
				<Fact group="size" label="Size next to a player">
					×{numberText(size)}
				</Fact>
			</div>
			<TraitIcons sum={traitsOf(bot, templates)} />
			{carried.length > 0 ? (
				<ul aria-label="Weapons and hats" className="flex flex-wrap gap-1">
					{carried.map((item) => (
						<CarriedItem cls={cls} item={item} key={item.name} />
					))}
				</ul>
			) : null}
			<NamedStats name="The robot" stats={rowStats(full.characterAttributes)} />
			{carried.map((item) => (
				<CarriedStats cls={cls} item={item} key={item.name} />
			))}
			<RobotNotes preview={preview} />
			{outside ? <Hint>Its template's own settings are not shown.</Hint> : null}
		</PreviewCard>
	);
}

const TANK_SPEED = 75;

export function TankPreview({
	action,
	tank,
}: {
	action: ReactNode;
	tank: Tank;
}) {
	const face = faceOf(tank);
	const health = numberOf(tank.health);
	return (
		<PreviewCard
			action={action}
			stage={
				<span
					aria-hidden
					className={cn(STAGE, "@3xl:h-32 items-center bg-tint-strong")}
				>
					{/* biome-ignore lint/performance/noImgElement: a small fixed picture from public/, served as it is */}
					<img
						alt=""
						className={cn(
							"size-24 object-contain",
							tank.skin === "1" && "brightness-50"
						)}
						decoding="async"
						draggable={false}
						height={64}
						src="/hud/tf2/leaderboard/tank.webp"
						width={64}
					/>
				</span>
			}
			title={face.label}
		>
			<span className="truncate font-semibold">{face.label}</span>
			<div className="flex flex-wrap gap-x-3 gap-y-1.5">
				{health === null ? null : (
					<Fact group="health" label="Health">
						{count(health)}
					</Fact>
				)}
				<Fact group="speed" label="Speed">
					{numberOf(tank.speed) ?? TANK_SPEED}
				</Fact>
			</div>
			<TraitIcons sum={traitsOf(tank)} />
		</PreviewCard>
	);
}
