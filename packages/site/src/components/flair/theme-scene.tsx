"use client";

// The picture of a profile theme (#1616): the scene behind the profile and the
// moving layers over its banner. The art is in public/themes/<slug>, the
// motion in flair-themes.css.
import type { FlairLoadout } from "@hype/contracts/flair-catalog";
import type { ThemeLook } from "@hype/contracts/theme-look";
import { cn } from "@hype/ui/lib/utils";
import dynamic from "next/dynamic";
import { type CSSProperties, Suspense } from "react";
import { EarlyPicture } from "@/components/site/early-picture";
import { useOnScreen } from "@/hooks/use-on-screen";
import { optionalPart } from "@/lib/optional-part";
import { siteArt } from "@/lib/platform";

import { ART } from "./art";
import { flairSlug, ownerAttr, wornDesign, wornTheme } from "./flair-model";
import { LIVING_VIEWS, LivingScene } from "./living-scene";
import { MOTION_LAYERS, scenePicture, sceneVars } from "./own-theme";

// A design with drawn layers, a finish or effects loads its code when a page
// has one, so it stays out of every profile's first load
// (scripts/webperf/bundle-budget.ts). The server still draws it.
const MadeScene = dynamic(() =>
	optionalPart(import("./made-scene").then((m) => m.MadeScene))
);

/** A living scene of which the page and the banner have the same layers. */
const same = (...layers: readonly string[]) => ({
	banner: layers,
	page: layers,
});

/** The moving layers of each theme, back to front. A still one has none. */
export const THEME_LAYERS: Readonly<
	Record<string, { banner: readonly string[]; page: readonly string[] }>
> = {
	"carrier-down": same(
		"sky",
		"far",
		"ship",
		"fire",
		"windows",
		"blast",
		"near"
	),
	"casino-night": same(
		"hill",
		"lamp-a",
		"neon",
		"chase-a",
		"chase-b",
		"chase-c",
		"win"
	),
	coldfront: {
		banner: ["snow-0", "snow-1"],
		page: ["snow-0", "snow-1", "snow-2"],
	},
	doomsday: same(
		"sky",
		"far",
		"hill",
		"flash-1",
		"flash-2",
		"lights-a",
		"lights-b",
		"cloud",
		"cloud-lit"
	),
	"badwater-sundown": same("sky", "sun", "mesa", "hill", "shade", "lamp-a"),
	"deep-sea-lab": same(
		"sky",
		"far",
		"hill",
		"lamp-a",
		"lamp-b",
		"flash-1",
		"near"
	),
	"dodgeball-court": same("hill", "lamp-a", "boom", "clash"),
	"dovecote-surgery": same("hill", "lamp-a", "lamp-b", "near"),
	"egypt-sandstorm": same(
		"sky",
		"far",
		"storm",
		"hill",
		"lamp-a",
		"snow-0",
		"snow-1"
	),
	"engineer-workshop": same("hill", "lamp-a", "scan-a", "scan-b", "scan-c"),
	eyeaduct: same("sky", "far", "hill", "flash-1", "flash-2"),
	"gray-mann-factory": same("hill", "lamp-a", "lamp-b"),
	halloween: { banner: ["glow", "float"], page: ["glow", "drift", "float"] },
	helltower: same("sky", "far", "hill", "lamp-a", "lamp-b", "near"),
	hydro: same(
		"sky",
		"far",
		"hill",
		"lamp-a",
		"lamp-b",
		"flash-1",
		"flash-2",
		"near",
		"snow-0",
		"snow-1"
	),
	"lantern-creek": same("sky", "far", "hill", "lamp-a", "lamp-b", "near"),
	"mann-co-warehouse": {
		banner: ["hill", "lamp-a", "lamp-b", "gold-a", "gold-b", "gold-c"],
		page: ["hill", "lamp-a", "lamp-b", "gold-a", "gold-b"],
	},
	"mannhattan-siege": same(
		"sky",
		"far",
		"hill",
		"lamp-a",
		"lamp-b",
		"roof-a",
		"near",
		"near-a"
	),
	"mercenary-park": same("sky", "far", "hill", "lamp-a", "lamp-b", "near"),
	midnight: {
		banner: [
			"sky",
			"far",
			"hill",
			"flash-1",
			"flash-2",
			"lights-a",
			"lights-b",
		],
		page: [
			"sky",
			"far",
			"hill",
			"flash-1",
			"flash-2",
			"lights-a",
			"lights-b",
			"near",
		],
	},
	mvm: { banner: ["sway", "glow", "rise"], page: ["sway", "glow", "rise"] },
	pyroland: same("sky", "far", "hill", "lamp-a", "lamp-b", "near"),
	sawmill: same("sky", "far", "hill", "lamp-a", "near", "snow-0", "snow-1"),
	"skull-island": same("sky", "far", "hill", "eye-a", "eye-b", "mouth", "near"),
	"smissmas-eve": same(
		"sky",
		"hill",
		"hill-a",
		"hill-b",
		"near",
		"near-a",
		"near-b",
		"snow-0",
		"snow-1"
	),
	"space-base": same("sky", "far", "hill", "hill-a", "hill-b"),
	"spy-rooftop": same(
		"sky",
		"far",
		"hill",
		"lamp-a",
		"flash-1",
		"snow-0",
		"snow-1"
	),
	titan: { banner: ["float"], page: ["glow", "float"] },
	vault: {
		banner: ["twinkle", "twinkle-b"],
		page: ["twinkle", "twinkle-b"],
	},
};

const SNOW = "snow-";

/** A layer's pictures. Snow is one tile, the same by day and by night. */
export function layerFiles(slug: string, layer: string, banner: boolean) {
	const path = `/themes/${slug}/`;
	if (layer.startsWith(SNOW)) {
		return { day: `${path}${layer}.webp`, night: `${path}${layer}.webp` };
	}
	const name = `${path}${banner ? "banner-" : ""}${layer}`;
	return { day: `${name}-day.webp`, night: `${name}-night.webp` };
}

const pictures = (files: Record<string, string>): CSSProperties =>
	Object.fromEntries(
		Object.entries(files).map(([name, file]) => [
			`--${name}`,
			`url("${siteArt(file)}")`,
		])
	);

function Layer({
	banner = false,
	className,
	layer,
	slug,
}: {
	banner?: boolean;
	className?: string;
	layer: string;
	slug: string;
}) {
	return (
		<i
			className={cn(
				"theme-layer",
				`theme-layer--${layer}`,
				layer.startsWith(SNOW) && "theme-layer--snow",
				className
			)}
			style={pictures(layerFiles(slug, layer, banner))}
		/>
	);
}

function Layers({ banner = false, slug }: { banner?: boolean; slug: string }) {
	const layers = THEME_LAYERS[slug]?.[banner ? "banner" : "page"] ?? [];
	const draw = (layer: string) => (
		<Layer banner={banner} key={layer} layer={layer} slug={slug} />
	);
	// A living theme (#1782): its layers make one scene.
	return slug in LIVING_VIEWS ? (
		<LivingScene banner={banner} layer={draw} layers={layers} slug={slug} />
	) : (
		layers.map(draw)
	);
}

const Moving = ({ motion }: Pick<ThemeLook, "motion">) =>
	MOTION_LAYERS[motion].map(({ layer, slug }, i) => (
		<Layer
			className={i === 0 && motion !== "snow" ? "theme-layer--lead" : undefined}
			key={layer}
			layer={layer}
			slug={slug}
		/>
	));

/** The scene of a member's own design (#1783) and what moves over it. */
export function DesignScene({ look }: { look: ThemeLook }) {
	const { effects, finish, motion, scene } = look;
	if (effects || finish || scene.kind === "drawn") {
		return (
			// Only the scene waits for its code, not the page around it (#2081).
			<Suspense>
				<MadeScene effects={effects} finish={finish} scene={scene}>
					<Moving motion={motion} />
				</MadeScene>
			</Suspense>
		);
	}
	return (
		<div
			{...ART}
			className="theme-scene theme-scene--own"
			style={sceneVars(scene)}
		>
			{scene.kind === "picture" ? <i className="theme-picture" /> : null}
			<Moving motion={motion} />
		</div>
	);
}

/** The screens with the wide picture of a scene (flair-themes.css). */
const WIDE_SCREEN = "(min-width: 768px)";

/**
 * The scene is the largest picture of the page on a computer, and only a
 * stylesheet names it: asked for with the HTML, by night as the banner (#1459).
 */
const EarlyScene = ({ src }: { src: string | undefined }) =>
	src ? <EarlyPicture media={WIDE_SCREEN} src={src} /> : null;

/** The theme's scene behind the whole page. Nothing without a theme. */
export function ThemeScene({
	flair,
	steamId,
}: {
	flair: FlairLoadout | null | undefined;
	steamId: string;
}) {
	const design = wornDesign(flair);
	if (design) {
		return (
			<div data-flair-owner={ownerAttr(steamId)}>
				<EarlyScene src={scenePicture(design.look.scene)} />
				<DesignScene look={design.look} />
			</div>
		);
	}
	const theme = wornTheme(flair);
	if (!theme) {
		return null;
	}
	const slug = flairSlug(theme);
	const path = `/themes/${slug}/`;
	return (
		<div data-flair-owner={ownerAttr(steamId)}>
			<EarlyScene src={siteArt(`${path}night.webp`)} />
			<div
				{...ART}
				className="theme-scene"
				style={pictures({
					day: `${path}day.webp`,
					"day-phone": `${path}day-phone.webp`,
					night: `${path}night.webp`,
					"night-phone": `${path}night-phone.webp`,
				})}
			>
				<Layers slug={slug} />
			</div>
		</div>
	);
}

/** The moving part of a theme over its own banner; still while off screen. */
export function ThemeBannerMotion({ theme }: { theme: string }) {
	const { onScreen, ref } = useOnScreen<HTMLSpanElement>();
	return (
		<span
			{...ART}
			className="theme-layers"
			data-on-screen={onScreen ? "" : undefined}
			ref={ref}
		>
			<Layers banner slug={flairSlug(theme)} />
		</span>
	);
}

/** The small picture of a theme: a list, a tile, the shop. */
export function ThemeThumb({
	className,
	id,
}: {
	className?: string;
	id: string;
}) {
	return (
		<span
			aria-hidden="true"
			className={cn("theme-thumb", `theme-thumb--${flairSlug(id)}`, className)}
		/>
	);
}

/** The small picture of a member's own design. */
export function DesignThumb({
	className,
	scene,
}: {
	className?: string;
	scene: ThemeLook["scene"];
}) {
	return (
		<span
			aria-hidden="true"
			className={cn("theme-thumb theme-thumb--own", className)}
			style={sceneVars(scene)}
		>
			{scene.kind === "picture" ? <i className="theme-picture" /> : null}
		</span>
	);
}
