// TF2's animations for a class, by name: the clips tools/tf-assets/anims.py
// extracts (anims/<class>.glb, listed in anims/<class>.json) and the class
// model's own (idle, proud). A scene asks for "kazotsky_kick" or "idle"
// alike; a class whose clips are not extracted yet still has its own.

import type * as Three from "three";
import type { GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import { z } from "zod";

import { clipIndexUrl, clipsUrl, fetchJsonOnce } from "./assets";
import { promiseCache } from "./cache";
import { clipWeaponRule } from "./clip-weapons";
import { dropFlyaways } from "./flyaways";

export const CLIP_CATEGORIES = [
	"stance",
	"move",
	"gesture",
	"taunt",
	"partner",
	"pose",
] as const;

export type ClipCategory = (typeof CLIP_CATEGORIES)[number];

const clipInfoSchema = z.object({
	category: z.enum(CLIP_CATEGORIES),
	/** Seconds. */
	length: z.number().nonnegative(),
	/** Repeats when held past its end; otherwise holds its last frame. */
	loop: z.boolean(),
	/** The id a scene names it by, such as "kazotsky_kick". */
	name: z.string().min(1),
	/** What a person reads, such as "Kazotsky Kick". */
	title: z.string().min(1),
});

export type ClipInfo = z.infer<typeof clipInfoSchema>;

/** anims/<class>.json, as anims.py writes it. */
const clipIndexSchema = z.object({
	class: z.string(),
	clips: z.array(clipInfoSchema),
	fps: z.number().positive(),
	v: z.literal(1),
});

/** The class model's own clips: idle is TF2's competitive loser idle and
 * proud its winner idle. */
const BUILT_IN: Readonly<
	Record<string, Pick<ClipInfo, "category" | "loop" | "title">>
> = {
	idle: { category: "pose", loop: true, title: "Idle" },
	proud: { category: "pose", loop: true, title: "Proud" },
};

/**
 * Whether a class's merc has a weapon in his hands for any part of a clip,
 * as TF2 plays it (the table and its sources are in clip-weapons.ts).
 */
export function holdsWeapon(
	cls: string,
	info: Pick<ClipInfo, "name">
): boolean {
	return clipWeaponRule(cls, info.name).hold !== null;
}

/** A clip ready to play, with what the index says of it. */
export interface LoadedClip {
	clip: Three.AnimationClip;
	info: ClipInfo;
}

export interface ClipLibrary {
	/** One clip by name, or null if the class has none of that name. */
	clip: (cls: string, name: string) => Promise<LoadedClip | null>;
	/** Every clip a class can play: the extracted ones, then the model's own. */
	list: (cls: string) => Promise<ClipInfo[]>;
}

export function createClipLibrary(
	base: string,
	load: (url: string) => Promise<GLTF>,
	classModel: (cls: string) => Promise<GLTF>
): ClipLibrary {
	/** The extracted index, or an empty one while there is none. */
	const indexes = promiseCache(async (cls): Promise<ClipInfo[]> => {
		try {
			const raw = await fetchJsonOnce<unknown>(clipIndexUrl(base, cls));
			return clipIndexSchema.parse(raw).clips;
		} catch {
			return [];
		}
	});
	const clipFiles = promiseCache((cls) => load(clipsUrl(base, cls)));

	async function list(cls: string): Promise<ClipInfo[]> {
		const [extracted, model] = await Promise.all([
			indexes.get(cls),
			classModel(cls),
		]);
		const names = new Set(extracted.map((info) => info.name));
		const own = model.animations
			.filter((entry) => BUILT_IN[entry.name] && !names.has(entry.name))
			.map((entry) => ({
				...(BUILT_IN[entry.name] as (typeof BUILT_IN)[string]),
				length: entry.duration,
				name: entry.name,
			}));
		return [...extracted, ...own];
	}

	async function clip(cls: string, name: string): Promise<LoadedClip | null> {
		const info = (await list(cls)).find((entry) => entry.name === name);
		if (!info) {
			return null;
		}
		const extracted = (await indexes.get(cls)).includes(info);
		const model = await classModel(cls);
		const source = extracted ? await clipFiles.get(cls) : model;
		const found = source.animations.find((entry) => entry.name === name);
		return found ? { clip: dropFlyaways(found, model.scene), info } : null;
	}

	return { clip, list };
}
