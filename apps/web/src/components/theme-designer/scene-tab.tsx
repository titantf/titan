"use client";

import { plainText } from "@hype/contracts/colour-codes";
import {
	plainScene,
	readyScenePath,
	THEME_BLEND_MID_MAX,
	type ThemeScene,
} from "@hype/contracts/theme-look";
import {
	sceneThumbPath,
	type ThemeFinish,
} from "@hype/contracts/theme-scenery";
import {
	DRAWN_SCENES,
	THEME_SCENE_GROUPS,
	type ThemeSceneGroup,
} from "@hype/contracts/theme-scenes";
import { Button } from "@hype/ui/components/button";
import { ToggleGroup, ToggleGroupItem } from "@hype/ui/components/toggle-group";
import type { Route } from "next";
import Link from "next/link";
import { useRef, useState } from "react";

import { SITE_SHELF_HREF } from "@/components/commerce/shop-filters";
import { ThemeThumb } from "@/components/flair/theme-scene";
import { SteamSignInButton } from "@/components/site/steam-sign-in-button";
import { seasonAt } from "@/lib/seasonal-theme";

import { ColorRow } from "./color-row";
import { blendOf, ownedThemes, readyScenes } from "./design-model";
import { FinishPart } from "./finish-part";
import { GroupToggle } from "./group-toggle";
import { PickTile } from "./pick-tile";
import type { PictureScene } from "./picture-crop";
import { PicturePart } from "./picture-part";
import { ReadyDesigns } from "./ready-part";
import { SliderRow } from "./slider-row";
import type { Designer, Working } from "./use-designer";

/** A drawn scene and a menu picture are both ready-made. */
type Kind = Exclude<ThemeScene["kind"], "drawn">;
type BlendScene = Extract<ThemeScene, { kind: "blend" }>;

const KINDS: readonly { kind: Kind; label: string }[] = [
	{ kind: "ready", label: "Ready-made" },
	{ kind: "blend", label: "Blend" },
	{ kind: "picture", label: "Picture" },
	{ kind: "theme", label: "My themes" },
];
const isKind = (value: unknown): value is Kind =>
	KINDS.some(({ kind }) => kind === value);

const kindOf = ({ kind }: ThemeScene): Kind =>
	kind === "drawn" ? "ready" : kind;

interface PartProps {
	onPick: (scene: ThemeScene) => void;
	scene: ThemeScene;
}

/** The scenes there are, by group; the game's own menus are one of them. */
function ReadyPart({ dark, onPick, scene }: PartProps & { dark: boolean }) {
	const [menus] = useState(() => readyScenes(seasonAt() === "christmas"));
	const [group, setGroup] = useState<ThemeSceneGroup>(() =>
		scene.kind === "ready"
			? "menu"
			: (DRAWN_SCENES.find(
					({ id }) => scene.kind === "drawn" && scene.id === id
				)?.group ?? "nature")
	);
	return (
		<div className="space-y-4">
			<GroupToggle
				groups={THEME_SCENE_GROUPS}
				label="Kind of ready-made scene"
				onGroup={setGroup}
				value={group}
			/>
			<div className="grid grid-cols-2 gap-3">
				{group === "menu"
					? menus.map((ready) => (
							<PictureTile
								key={ready.id}
								name={ready.name}
								onPick={() => onPick({ id: ready.id, kind: "ready" })}
								picture={readyScenePath(ready, "phone")}
								selected={scene.kind === "ready" && scene.id === ready.id}
							/>
						))
					: DRAWN_SCENES.filter((item) => item.group === group).map(
							({ id, name }) => (
								<PictureTile
									key={id}
									name={name}
									onPick={() => onPick({ id, kind: "drawn" })}
									picture={sceneThumbPath(id, dark ? "night" : "day")}
									selected={scene.kind === "drawn" && scene.id === id}
								/>
							)
						)}
			</div>
		</div>
	);
}

function PictureTile({
	name,
	onPick,
	picture,
	selected,
}: {
	name: string;
	onPick: () => void;
	picture: string;
	selected: boolean;
}) {
	return (
		<PickTile label={name} onPick={onPick} selected={selected}>
			<span
				className="absolute inset-0 bg-center bg-cover"
				style={{ backgroundImage: `url("${picture}")` }}
			/>
		</PickTile>
	);
}

const BLEND_LABELS = ["From", "Colour 2", "Colour 3", "Colour 4"] as const;

function BlendPart({
	dark,
	onPick,
	scene,
}: {
	dark: boolean;
	onPick: (scene: ThemeScene) => void;
	scene: BlendScene;
}) {
	const time = dark ? "night" : "day";
	const { from, mid = [], to } = scene[time];
	const put = (rest: readonly string[], end = to) =>
		onPick({ ...scene, [time]: blendOf([...rest, end]) });
	const colors = [from, ...mid];
	return (
		<div className="space-y-3">
			<p className="text-muted-foreground text-sm">
				{dark ? "The blend for dark mode." : "The blend for light mode."}
			</p>
			{colors.map((color, at) => {
				const label = BLEND_LABELS[at] ?? "From";
				return (
					<ColorRow
						id={`theme-blend-${at}`}
						key={label}
						label={label}
						onClear={
							at === 0
								? undefined
								: () => put(colors.filter((_, i) => i !== at))
						}
						onColor={(hex) =>
							put(colors.map((old, i) => (i === at ? hex : old)))
						}
						value={color}
					/>
				);
			})}
			<ColorRow
				id="theme-blend-to"
				label="To"
				onColor={(hex) => put(colors, hex)}
				value={to}
			/>
			{mid.length < THEME_BLEND_MID_MAX ? (
				<Button
					className="h-11 w-full lg:h-9"
					// A copy of the last color, so nothing jumps before it is changed.
					onClick={() => put([...colors, to])}
					variant="outline"
				>
					Add a colour
				</Button>
			) : null}
			<SliderRow
				label="Angle"
				max={360}
				min={0}
				onValue={(angle) => onPick({ ...scene, angle })}
				shown={`${scene.angle}°`}
				step={5}
				value={scene.angle}
			/>
		</div>
	);
}

function ThemesPart({
	onPick,
	owned,
	scene,
}: PartProps & { owned: ReadonlySet<string> }) {
	const themes = ownedThemes(owned);
	if (themes.length === 0) {
		return (
			<div className="space-y-3">
				<p className="text-muted-foreground text-sm">
					You do not own a theme yet. The scene of every theme you own shows
					here.
				</p>
				<Button
					className="h-11 lg:h-10"
					nativeButton={false}
					render={<Link href={SITE_SHELF_HREF as Route} />}
					variant="outline"
				>
					See themes in the shop
				</Button>
			</div>
		);
	}
	return (
		<div className="grid grid-cols-2 gap-3">
			{themes.map(({ id, name }) => (
				<PickTile
					key={id}
					label={plainText(name)}
					onPick={() => onPick({ kind: "theme", theme: id })}
					selected={scene.kind === "theme" && scene.theme === id}
				>
					<ThemeThumb className="absolute inset-0 size-full" id={id} />
				</PickTile>
			))}
		</div>
	);
}

/** What is behind the profile: ready-made, a blend, a picture or a theme. */
export function SceneTab({
	dark,
	designer,
	working,
}: {
	dark: boolean;
	designer: Designer;
	working: Working;
}) {
	const { look } = working;
	const { scene } = look;
	// The kind pressed last counts until another scene comes on.
	const [pressed, setPressed] = useState<{
		kind: Kind;
		scene: ThemeScene;
	} | null>(null);
	const kind = pressed?.scene === scene ? pressed.kind : kindOf(scene);
	/** The blend and the picture made here, for the way back to them. */
	const blend = useRef<BlendScene | null>(null);
	const picture = useRef<PictureScene | null>(null);

	const put = (next: ThemeScene) => {
		if (next.kind === "blend") {
			blend.current = next;
		} else if (next.kind === "picture") {
			picture.current = next;
		}
		designer.setLook((old) => ({ ...old, scene: next }));
	};
	const putFinish = (finish: ThemeFinish | undefined) =>
		designer.setLook(({ finish: _old, ...old }) =>
			finish ? { ...old, finish } : old
		);
	const press = (next: Kind) => {
		if (scene.kind === "blend") {
			blend.current = scene;
		} else if (scene.kind === "picture") {
			picture.current = scene;
		}
		if (next === "blend" && scene.kind !== "blend") {
			put(blend.current ?? plainScene(look));
		} else if (
			next === "picture" &&
			scene.kind !== "picture" &&
			picture.current
		) {
			put(picture.current);
		} else {
			setPressed({ kind: next, scene });
		}
	};

	return (
		<div className="space-y-5">
			<ReadyDesigns dark={dark} designer={designer} look={look} />
			<ToggleGroup
				aria-label="Kind of scene"
				className="w-full"
				onValueChange={([next]) => {
					if (isKind(next)) {
						press(next);
					}
				}}
				spacing={1}
				value={[kind]}
			>
				{KINDS.map((item) => (
					<ToggleGroupItem
						className="h-11 min-w-0 flex-1 px-1 text-xs lg:h-9"
						key={item.kind}
						value={item.kind}
					>
						{item.label}
					</ToggleGroupItem>
				))}
			</ToggleGroup>
			{kind === "ready" ? (
				<ReadyPart dark={dark} onPick={put} scene={scene} />
			) : null}
			{kind === "blend" && scene.kind === "blend" ? (
				<BlendPart dark={dark} onPick={put} scene={scene} />
			) : null}
			{kind === "picture" && designer.me ? (
				<PicturePart
					designer={designer}
					picture={scene.kind === "picture" ? scene : null}
				/>
			) : null}
			{kind === "picture" && !designer.me ? (
				<div className="space-y-3">
					<p className="text-muted-foreground text-sm">
						Sign in to add your own picture.
					</p>
					<SteamSignInButton />
				</div>
			) : null}
			{kind === "theme" ? (
				<ThemesPart onPick={put} owned={designer.owned} scene={scene} />
			) : null}
			<FinishPart look={look} onFinish={putFinish} />
		</div>
	);
}
