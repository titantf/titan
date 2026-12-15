// Every worn item of every class, checked on the stage's own merc: each
// class's merc built once with buildMerc (stock outfit, the pose of the
// weapon in his hands), then every worn pair put on it with the stage's
// putOn, measured (worn-check.ts) and taken off again. Each model file is
// loaded once and copied for every class that wears it. No file access:
// each repo hands it a WornSet over its own catalogs and models.

import type { GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";

import { type ClassCatalog, outfitFor } from "./catalog";
import { GUN_BONE } from "./dress";
import type { StageKit } from "./kit";
import { buildMerc } from "./merc-build";
import type { Stances } from "./stance";
import {
	benchOf,
	checkWorn,
	type EditWorn,
	type WornBench,
	type WornCheck,
	type WornFault,
} from "./worn-check";
import { pairLabel, type WornPair, wornPairs } from "./worn-pairs";

/** A repo's catalogs, poses and model files. */
export interface WornSet {
	catalog: (cls: string) => ClassCatalog;
	classes: readonly string[];
	classModel: (cls: string) => Promise<GLTF>;
	/** Whether the set holds the model's file. */
	has: (model: string) => boolean;
	/** The model's file, parsed afresh. */
	model: (model: string) => Promise<GLTF>;
	stances: (cls: string) => Stances;
}

export interface PairFault extends WornFault {
	pair: string;
}

export interface MatrixReport {
	/** Pairs left out because a model of theirs is not in the set (only
	 * when the set is not the full one; with it they are faults). */
	absent: string[];
	/** Pairs put on and measured. */
	checked: number;
	faults: PairFault[];
	/** Pairs listed: every worn item of every class, in every style. */
	listed: number;
	/** Item models loaded (each once). */
	loaded: number;
	/** The largest reach gain of any pair, cm (see REACH_SLACK). */
	reachGain: number;
	/** Pairs with a bone that reaches no class bone, with those bones. */
	rootless: string[];
	seconds: number;
	/** Pairs with a model none of whose bones reaches a class bone (drawn at
	 * the model origin, as TF2 draws them), with those models. */
	unmerged: string[];
}

export interface MatrixOptions {
	edit?: EditWorn;
	/** The full served set: a model it lacks is a fault, not left out. */
	full: boolean;
	/** Checks only the pairs this picks. */
	only?: (pair: WornPair) => boolean;
	/** Called after each pair, for progress. */
	step?: (done: number, of: number) => void;
}

const MODELS_DIR = "/models/";
const GLB = ".glb";

/** The model path of a stage item URL (itemModelUrl with no base). */
export function modelOfUrl(url: string): string {
	return url.slice(url.indexOf(MODELS_DIR) + MODELS_DIR.length, -GLB.length);
}

/** A class's merc in his stock outfit and the pose of the weapon in his
 * hands, built by the stage as a page builds him. */
export async function benchFor(
	kit: StageKit,
	set: WornSet,
	cls: string
): Promise<WornBench> {
	const outfit = outfitFor(set.catalog(cls), []);
	const merc = await buildMerc({
		base: "",
		gltf: await set.classModel(cls),
		items: outfit.items,
		kit,
		load: (url) => set.model(modelOfUrl(url)),
		pose: outfit.pose ?? "idle",
		reducedMotion: true,
		skin: null,
		stances: set.stances(cls),
	});
	return benchOf(kit, cls, merc);
}

/** Pairs in model order, so each file is wanted in one run of pairs. */
function pairsOf(set: WornSet, only?: (pair: WornPair) => boolean) {
	const pairs = set.classes.flatMap((cls) => wornPairs(set.catalog(cls)));
	const picked = only ? pairs.filter(only) : pairs;
	const key = (pair: WornPair) => pair.models.join("|");
	return picked.sort((a, b) => key(a).localeCompare(key(b)));
}

/** Files of the pairs being checked, each loaded once; dropped once no
 * later pair wants them. */
class FileCache {
	readonly files = new Map<string, GLTF>();
	loaded = 0;
	readonly set: WornSet;

	constructor(set: WornSet) {
		this.set = set;
	}

	async want(models: readonly string[]): Promise<void> {
		const wanted = models.filter((model) => !this.files.has(model));
		const files = await Promise.all(
			wanted.map((model) => this.set.model(model))
		);
		wanted.forEach((model, index) => {
			this.files.set(model, files[index] as GLTF);
		});
		this.loaded += wanted.length;
	}

	keepOnly(models: ReadonlySet<string>): void {
		for (const model of this.files.keys()) {
			if (!models.has(model)) {
				this.files.delete(model);
			}
		}
	}
}

/**
 * A held weapon's second model while another weapon is in his hands: TF2
 * keeps one that rides the body on (a banner's backpack, the Quick-Fix's
 * pack) and puts one that rides the gun's bones (a Botkiller's head) away
 * with the gun, so the first must still be drawn.
 */
async function packedFaults(
	bench: WornBench,
	pair: WornPair,
	held: WornCheck,
	file: (model: string) => GLTF,
	options: MatrixOptions
): Promise<WornFault[]> {
	const packed = await checkWorn(bench, pair.packed ?? [], file, options.edit);
	const models = pair.models.join(", ");
	if (held.carriers.some((name) => GUN_BONE.test(name))) {
		// Put away with the gun: nothing of it may be left on him.
		const left = packed.faults.filter((fault) => fault.kind !== "not-drawn");
		return packed.meshes === 0
			? left
			: [
					...left,
					{
						detail: `${models}: drawn while the gun it rides is in the pack`,
						kind: "away",
					},
				];
	}
	if (packed.meshes === 0) {
		return [
			...packed.faults,
			{
				detail: `${models}: left off while the weapon is in the pack`,
				kind: "not-drawn",
			},
		];
	}
	return packed.faults;
}

/** Runs the matrix: every worn pair of every class in the set. */
export async function runWornMatrix(
	kit: StageKit,
	set: WornSet,
	options: MatrixOptions
): Promise<MatrixReport> {
	const started = performance.now();
	const pairs = pairsOf(set, options.only);
	const benches = new Map<string, WornBench>();
	for (const cls of new Set(pairs.map((pair) => pair.cls))) {
		// biome-ignore lint/performance/noAwaitInLoops: one class at a time keeps one merc building
		benches.set(cls, await benchFor(kit, set, cls));
	}
	const report: MatrixReport = {
		absent: [],
		checked: 0,
		faults: [],
		listed: pairs.length,
		loaded: 0,
		reachGain: 0,
		rootless: [],
		seconds: 0,
		unmerged: [],
	};
	const cache = new FileCache(set);
	for (const [index, pair] of pairs.entries()) {
		const label = pairLabel(pair);
		const missing = pair.models.filter((model) => !set.has(model));
		if (missing.length > 0) {
			if (options.full) {
				report.faults.push({
					detail: `${missing.join(", ")} not served`,
					kind: "not-served",
					pair: label,
				});
			} else {
				report.absent.push(label);
			}
			continue;
		}
		const next = pairs[index + 1];
		cache.keepOnly(new Set([...pair.models, ...(next?.models ?? [])]));
		// biome-ignore lint/performance/noAwaitInLoops: pairs go one at a time onto one merc per class
		await cache.want(pair.models);
		const bench = benches.get(pair.cls) as WornBench;
		const file = (model: string) => cache.files.get(model) as GLTF;
		const result = await checkWorn(bench, pair.own, file, options.edit);
		const faults = [...result.faults];
		if (pair.packed) {
			faults.push(...(await packedFaults(bench, pair, result, file, options)));
		}
		report.checked += 1;
		report.faults.push(...faults.map((fault) => ({ ...fault, pair: label })));
		if (result.rootless.length > 0) {
			report.rootless.push(`${label}: ${result.rootless.join(", ")}`);
		}
		if (result.unmerged.length > 0) {
			report.unmerged.push(`${label}: ${result.unmerged.join(", ")}`);
		}
		report.reachGain = Math.max(report.reachGain, result.reachGain ?? 0);
		options.step?.(index + 1, pairs.length);
	}
	for (const bench of benches.values()) {
		bench.merc.release();
	}
	report.loaded = cache.loaded;
	report.seconds = (performance.now() - started) / 1000;
	return report;
}

/** Faults counted by kind, for reports. */
export function faultCounts(
	faults: readonly PairFault[]
): Record<string, number> {
	const counts: Record<string, number> = {};
	for (const fault of faults) {
		counts[fault.kind] = (counts[fault.kind] ?? 0) + 1;
	}
	return counts;
}
