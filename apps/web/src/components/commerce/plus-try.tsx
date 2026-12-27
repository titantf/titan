"use client";

// The /plus "Try it" stage: pick a perk and see it the way the game draws it,
// before you buy. Chat and HUD perks show on Scene A (the TF2 screen, with the
// text the Titan plugins print), Trails+ on Scene B (your merc running), lost
// trails, respawn effects and player skins on your class in 3D, the website
// perks on the website's own parts (plus-try-website.tsx). Signed out, the name
// is "You" on RED.
// For a Titan+ member the custom tag is their saved one and can be saved here
// (plus-try-tag.tsx, #1166); every other perk is a preview.
import { cn } from "@hype/ui/lib/utils";
import dynamic from "next/dynamic";
import { type ReactNode, useCallback, useState } from "react";
import { LazyMercScene } from "@/components/tf2-scene/merc/lazy-merc-scene";
import {
	TRAIL_TYPE_NAMES,
	type TrailType,
} from "@/components/tf2-scene/merc/trail";
import {
	fakeItemRuns,
	ITEM_QUALITIES,
	sayLineRuns,
	type Team,
	targetHudColor,
	targetHudLines,
} from "@/components/tf2-scene/screen/lines";
import { TeamToggle } from "@/components/tf2-scene/screen/team-toggle";
import { Tf2Screen } from "@/components/tf2-scene/screen/tf2-screen";
import { useMe } from "@/hooks/use-me";
import type { TfClass } from "@/lib/class-avatar";
import { nameColorStyle } from "@/lib/name-color";
import {
	LOST_START,
	LOST_START_CLASS,
	type LostLook,
	type LostPoint,
} from "./plus-lost";
import { RESPAWN_START, type RespawnLook } from "./plus-respawn";
import type { PlusSkin } from "./plus-skins";
import {
	ChipField,
	ColourField,
	METHOD_OPTIONS,
	QUALITY_OPTIONS,
	TextField,
} from "./plus-try-options";
import { PerkList, TRY_GROUPS, type TryPerk } from "./plus-try-perks";
import {
	SKIN_CLASS_OPTIONS,
	SKIN_OPTIONS,
	SKIN_START_CLASS,
	SkinStage,
	skinHasTeams,
	skinIsProp,
} from "./plus-try-skins";
import { PlusTagSave, type TagLook } from "./plus-try-tag";
import {
	WEBSITE_CAPTIONS,
	WEBSITE_START,
	type WebsiteLook,
} from "./plus-website";
import "@/tf2-scene.css";

// Lost trails bring three.js and their list of effects: loaded when picked.
const LostStage = dynamic(
	() => import("./plus-try-lost").then((module) => module.LostStage),
	{ loading: () => <div className="tf2-skin-stage" />, ssr: false }
);
const LostOptions = dynamic(
	() => import("./plus-try-lost").then((module) => module.LostOptions),
	{ ssr: false }
);

// So do respawn effects.
const RespawnStage = dynamic(
	() => import("./plus-try-respawn").then((module) => module.RespawnStage),
	{ loading: () => <div className="tf2-skin-stage" />, ssr: false }
);
const RespawnOptions = dynamic(
	() => import("./plus-try-respawn").then((module) => module.RespawnOptions),
	{ ssr: false }
);

// The website perks bring the emotes and the profile's parts.
const WebsiteStage = dynamic(
	() => import("./plus-try-website").then((module) => module.WebsiteStage),
	{
		loading: () => <div className="min-h-64 rounded-xl bg-muted" />,
		ssr: false,
	}
);
const WebsiteOptions = dynamic(
	() => import("./plus-try-website").then((module) => module.WebsiteOptions),
	{ ssr: false }
);

/** The perks whose look depends on your team. */
const TEAM_PERKS: ReadonlySet<string> = new Set([
	...TRY_GROUPS[0].perks,
	"Trails+",
	"Lost trails",
	"Respawn effects",
]);

interface Look {
	fakeItem: string;
	fakeMethod: string;
	fakeQuality: string;
	hudColor: string;
	hudStatus: string;
	lost: LostLook;
	lostClass: TfClass;
	lostPoint: LostPoint;
	nameColor: string;
	respawn: RespawnLook;
	skin: PlusSkin;
	skinClass: TfClass;
	tag: string;
	tagColor: string;
	trailColor: string;
	trailType: TrailType;
	website: WebsiteLook;
}

/** trail.sp's types without "Disable": the ones that draw a trail. */
const TRAIL_TYPE_OPTIONS = ([1, 2, 3] as const).map((type) => ({
	label: TRAIL_TYPE_NAMES[type],
	value: String(type),
}));

/** The HUD statuses of every Titan+ player, without "Your Title". */
const HUD_STATUS_OPTIONS = ["Titan+", "Player"].map((label) => ({
	label,
	value: label,
}));

const START: Look = {
	fakeItem: "Golden Frying Pan",
	fakeMethod: "has found:",
	fakeQuality: "Strange",
	hudColor: "CF7336",
	hudStatus: "Titan+",
	lost: LOST_START,
	lostClass: LOST_START_CLASS,
	lostPoint: "foot_L",
	nameColor: "FF69B4",
	respawn: RESPAWN_START,
	skin: "Horseless Headless Horsemann",
	skinClass: SKIN_START_CLASS,
	tag: "Supporter",
	tagColor: "E7B53B",
	trailColor: "E7B53B",
	trailType: 1,
	website: WEBSITE_START,
};

export function PlusTry({
	member = false,
	onPick,
	perk,
}: {
	/** Signed in with Titan+: the custom tag is the saved one. */
	member?: boolean;
	onPick: (perk: TryPerk) => void;
	perk: TryPerk;
}) {
	const { data: me } = useMe();
	const [team, setTeam] = useState<Team>("red");
	const [look, setLook] = useState<Look>(START);
	const set = (key: keyof Look) => (value: string) =>
		setLook((now) => ({ ...now, [key]: value }));
	const loadTag = useCallback(
		(tag: TagLook) => setLook((now) => ({ ...now, ...tag })),
		[]
	);

	const name = me?.profile?.name ?? "You";
	const level = me?.level ?? 1;
	const player = { level, name, plus: true, prefix: 1, team };
	const quality =
		ITEM_QUALITIES.find((entry) => entry.label === look.fakeQuality) ??
		ITEM_QUALITIES[0];

	const hud = targetHudColor(true, perk === "Target HUD" ? look.hudColor : "");
	const target = targetHudLines({
		hudStatus: perk === "Exclusive HUD status" ? look.hudStatus : "",
		level,
		status: "",
	});

	let scene: ReactNode = null;
	let options: ReactNode = null;
	let caption = "";
	switch (perk) {
		case "Exclusive tag":
			scene = (
				<Tf2Screen
					chat={[sayLineRuns(player, "gg")]}
					label="Your chat line with the Titan+ heart"
				/>
			);
			caption = "The pink heart in front of your name, on every server.";
			break;
		case "Custom tag":
			scene = (
				<Tf2Screen
					chat={[
						sayLineRuns(
							{ ...player, customTag: look.tag, customTagColor: look.tagColor },
							"gg"
						),
					]}
					label="Your chat line with your custom tag"
				/>
			);
			options = (
				<>
					<TextField
						id="plus-try-tag"
						label="Tag (!tag)"
						maxLength={32}
						onChange={set("tag")}
						value={look.tag}
					/>
					<ColourField
						label="Tag colour (!tcolor)"
						onChange={set("tagColor")}
						value={look.tagColor}
					/>
					{member ? (
						<PlusTagSave look={look} onLoad={loadTag} />
					) : (
						<p className="text-muted-foreground text-xs">
							A preview. With Titan+ you save your tag here or with !tag in
							game, and both show the same one.
						</p>
					)}
				</>
			);
			caption = "Your tag sits between the heart and your name.";
			break;
		case "Fake item messages":
			scene = (
				<Tf2Screen
					chat={[
						fakeItemRuns({
							item: look.fakeItem,
							method: look.fakeMethod,
							name,
							qualityColor: quality?.color ?? "#B2B2B2",
							team,
						}),
					]}
					label="A fake item message in chat"
				/>
			);
			options = (
				<>
					<TextField
						id="plus-try-item"
						label="Item"
						maxLength={64}
						onChange={set("fakeItem")}
						value={look.fakeItem}
					/>
					<ChipField
						label="How you got it"
						onChange={set("fakeMethod")}
						options={METHOD_OPTIONS}
						value={look.fakeMethod}
					/>
					<ChipField
						label="Quality"
						onChange={set("fakeQuality")}
						options={QUALITY_OPTIONS}
						value={look.fakeQuality}
					/>
				</>
			);
			caption = "Everyone on the server sees it, just like a real drop.";
			break;
		case "Exclusive HUD status":
		case "Target HUD":
			scene = (
				<Tf2Screen
					label="The target HUD teammates see when they aim at you"
					targetHud={{ color: hud, lines: target }}
				/>
			);
			if (perk === "Target HUD") {
				options = (
					<ColourField
						label="HUD colour (!hudcolor)"
						onChange={set("hudColor")}
						value={look.hudColor}
					/>
				);
			} else {
				options = (
					<ChipField
						label="HUD status (!hudstatus)"
						onChange={set("hudStatus")}
						options={HUD_STATUS_OPTIONS}
						value={look.hudStatus}
					/>
				);
			}
			caption =
				perk === "Target HUD"
					? "Teammates aiming at you see your level in your colour."
					: "Teammates aiming at you read it after your level. You can show your title there too.";
			break;
		case "Trails+":
			scene = (
				<LazyMercScene
					team={team}
					trail={{ color: look.trailColor, type: look.trailType }}
				/>
			);
			options = (
				<>
					<ChipField
						label="Trail (!ctrail)"
						onChange={(type) =>
							setLook((now) => ({
								...now,
								trailType: Number(type) as TrailType,
							}))
						}
						options={TRAIL_TYPE_OPTIONS}
						value={String(look.trailType)}
					/>
					<ColourField
						label="Trail colour (!ctc)"
						onChange={set("trailColor")}
						value={look.trailColor}
					/>
				</>
			);
			caption =
				"Your trail follows you for 3 seconds, as everyone on the server sees it.";
			break;
		case "Lost trails":
			scene = (
				<LostStage look={look.lost} team={team} tfClass={look.lostClass} />
			);
			options = (
				<LostOptions
					look={look.lost}
					onClass={(lostClass) => setLook((now) => ({ ...now, lostClass }))}
					onLook={(lost) => setLook((now) => ({ ...now, lost }))}
					onPoint={(lostPoint) => setLook((now) => ({ ...now, lostPoint }))}
					point={look.lostPoint}
					tfClass={look.lostClass}
				/>
			);
			caption =
				"The hat effects are free for everyone. With Titan+ you can also have an unusual taunt effect around you: pick the Special point.";
			break;
		case "Respawn effects":
			scene = (
				<RespawnStage
					look={look.respawn}
					onReplay={() =>
						setLook((now) => ({
							...now,
							respawn: { ...now.respawn, play: now.respawn.play + 1 },
						}))
					}
					team={team}
				/>
			);
			options = (
				<RespawnOptions
					look={look.respawn}
					onLook={(respawn) => setLook((now) => ({ ...now, respawn }))}
				/>
			);
			caption =
				"Plays for 7 seconds when you spawn. A setting keeps it on until you die.";
			break;
		case "Player skins":
			scene = (
				<SkinStage skin={look.skin} team={team} tfClass={look.skinClass} />
			);
			options = (
				<>
					<ChipField
						label="Titan+ skins (!skins)"
						onChange={(skin) => setLook((now) => ({ ...now, skin }))}
						options={SKIN_OPTIONS}
						value={look.skin}
					/>
					{skinIsProp(look.skin) ? null : (
						<ChipField
							label="On your class"
							onChange={(skinClass) =>
								setLook((now) => ({ ...now, skinClass }))
							}
							options={SKIN_CLASS_OPTIONS}
							value={look.skinClass}
						/>
					)}
				</>
			);
			caption = skinIsProp(look.skin)
				? "This prop stands in place of your body. Your hats, weapon and hitbox stay. Pick one per class."
				: "Your class turns into this model and keeps its own moves. Pick one per class.";
			break;
		case "Custom banner":
		case "Custom URL":
			scene = <WebsiteStage look={look.website} perk={perk} />;
			options = (
				<WebsiteOptions
					look={look.website}
					onLook={(website) => setLook((now) => ({ ...now, website }))}
					perk={perk}
				/>
			);
			caption = WEBSITE_CAPTIONS[perk];
			break;
		case "100 emote slots":
		case "Titan+ badge":
			scene = <WebsiteStage look={look.website} perk={perk} />;
			caption = WEBSITE_CAPTIONS[perk];
			break;
		default:
			scene = (
				<div className="flex min-h-40 w-full flex-col items-center justify-center gap-1 rounded-xl bg-muted px-6 py-10 text-center">
					<span
						className="font-semibold text-2xl"
						style={nameColorStyle(look.nameColor)}
					>
						{name}
					</span>
					<span className="text-muted-foreground text-sm">
						Your name on the website
					</span>
				</div>
			);
			options = (
				<ColourField
					label="Name colour"
					onChange={set("nameColor")}
					value={look.nameColor}
				/>
			);
			caption =
				"Shown on the website only. In game your name keeps its team colour.";
	}

	return (
		<section
			aria-labelledby="plus-try-title"
			className="mb-8 scroll-mt-20"
			id="try"
		>
			<h2 className="font-semibold text-lg" id="plus-try-title">
				Try it
			</h2>
			<p className="text-muted-foreground text-sm">
				Each perk as the game or the website shows it. Pick one and change it.
			</p>
			<div className="mt-3 grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
				<div className="min-w-0 space-y-2 lg:col-start-1 lg:row-start-1">
					{scene}
					<div className="flex flex-wrap items-center justify-between gap-2">
						<p className="text-muted-foreground text-xs">{caption}</p>
						{TEAM_PERKS.has(perk) ||
						(perk === "Player skins" && skinHasTeams(look.skin)) ? (
							<TeamToggle onChange={setTeam} team={team} />
						) : null}
					</div>
				</div>
				<div className="min-w-0 lg:col-start-2 lg:row-span-2 lg:row-start-1">
					<PerkList onPick={onPick} perk={perk} />
				</div>
				{options ? (
					<div className={cn("min-w-0 space-y-4 lg:col-start-1")}>
						{options}
					</div>
				) : null}
			</div>
		</section>
	);
}
