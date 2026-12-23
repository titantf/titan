"use client";

// A merchant in 3D: @hype/tf-stage draws him on a transparent canvas in his
// look from merchants.json, the weapon of his slot in his hands, breathing in
// its stance (his idle). He turns to face whoever hovers him and spins on a
// click. Nothing shows until he is in: without WebGL, or when his model does
// not load, the box stays empty and the failure is logged once.

import type { Merchant } from "@hype/contracts/merchants";
import {
	type ClassCatalog,
	createMercStage,
	hasWebGL,
	type MercSpec,
	type MercStage,
	outfitFor,
	STAGE_YAW,
} from "@hype/tf-stage";
import { type Ref, useEffect, useImperativeHandle, useRef } from "react";

import { useCatalog } from "@/components/tf2/use-catalog";
import { prefersReducedMotion } from "@/lib/a11y";
import { reportModelFailure } from "@/lib/model-failure";

export interface MerchantStageHandle {
	/** Turns him toward the viewer, or back to his three-quarter view. */
	face: (toViewer: boolean) => void;
	/** Spins him once around. */
	spin: () => void;
}

/** Nearly square to the camera, still a little side-on. */
const FACING_YAW = -0.08;
const TURN_MS = 320;
/** A spin takes about a second; a turn waits for it. */
const SPIN_MS = 1100;

/** The stage merc of a merchant: his look, or his easter egg look. */
export function merchantSpec(
	merchant: Merchant,
	egg: boolean,
	catalog: ClassCatalog
): MercSpec {
	const { look } = merchant;
	const held = (egg ? look.egg.held : undefined) ?? look.held;
	const team = (egg ? look.egg.team : undefined) ?? look.team;
	const defindexes =
		egg && look.egg.items ? [...look.items, ...look.egg.items] : look.items;
	const outfit = outfitFor(
		catalog,
		defindexes.map((defindex) => ({ defindex })),
		held
	);
	return {
		cls: merchant.class,
		items: outfit.items,
		pose: outfit.pose ?? held,
		team,
		// Where he rests here: tf-stage turns a Heavy further, for his minigun.
		yaw: STAGE_YAW,
	};
}

interface Motion {
	busyUntil: number;
	facing: boolean;
	frame: number;
	timer: number;
	yaw: number;
}

export function MerchantStage({
	egg,
	merchant,
	ref,
}: {
	egg: boolean;
	merchant: Merchant;
	ref: Ref<MerchantStageHandle>;
}) {
	const canvasRef = useRef<HTMLCanvasElement>(null);
	const pending = useRef<Promise<MercStage | null> | null>(null);
	const stageRef = useRef<MercStage | null>(null);
	const motion = useRef<Motion>({
		busyUntil: 0,
		facing: false,
		frame: 0,
		timer: 0,
		yaw: STAGE_YAW,
	});
	const label = `merchant ${merchant.id}`;
	const { catalog, state } = useCatalog(merchant.class);
	const specKey = catalog
		? JSON.stringify(merchantSpec(merchant, egg, catalog))
		: null;

	useEffect(() => {
		const canvas = canvasRef.current;
		if (!(canvas && hasWebGL())) {
			return;
		}
		let live = true;
		const promise = createMercStage(canvas, {
			interactive: false,
			onState: (next, error) => {
				if (live && next === "failed") {
					reportModelFailure(
						label,
						`the merchant's model did not load (${error})`
					);
				}
			},
		})
			.then((stage) => {
				if (live) {
					stageRef.current = stage;
				}
				return stage;
			})
			.catch((error: unknown) => {
				if (live) {
					reportModelFailure(label, error);
				}
				return null;
			});
		pending.current = promise;
		const moving = motion.current;
		return () => {
			live = false;
			pending.current = null;
			stageRef.current = null;
			cancelAnimationFrame(moving.frame);
			window.clearTimeout(moving.timer);
			promise.then((stage) => stage?.dispose());
		};
	}, [label]);

	useEffect(() => {
		if (state === "failed") {
			reportModelFailure(label, "the class catalog did not load");
		}
	}, [label, state]);

	useEffect(() => {
		if (!specKey) {
			return;
		}
		const next = JSON.parse(specKey) as MercSpec;
		pending.current?.then((stage) => stage?.setMerc(next));
	}, [specKey]);

	useImperativeHandle(ref, () => {
		const moving = motion.current;
		/** Eases his yaw to `target`; snaps to it under reduced motion. */
		const turnTo = (target: number) => {
			const stage = stageRef.current;
			cancelAnimationFrame(moving.frame);
			if (!stage) {
				return;
			}
			const from = moving.yaw;
			if (prefersReducedMotion()) {
				moving.yaw = target;
				stage.setYaw(target);
				return;
			}
			const start = performance.now();
			const step = (now: number) => {
				const t = Math.min(1, (now - start) / TURN_MS);
				moving.yaw = from + (target - from) * (1 - (1 - t) ** 3);
				stage.setYaw(moving.yaw);
				if (t < 1) {
					moving.frame = requestAnimationFrame(step);
				}
			};
			moving.frame = requestAnimationFrame(step);
		};
		const settle = () => turnTo(moving.facing ? FACING_YAW : STAGE_YAW);
		return {
			face: (toViewer: boolean) => {
				moving.facing = toViewer;
				window.clearTimeout(moving.timer);
				const wait = moving.busyUntil - performance.now();
				if (wait > 0) {
					moving.timer = window.setTimeout(settle, wait);
				} else {
					settle();
				}
			},
			spin: () => {
				const stage = stageRef.current;
				if (!stage || prefersReducedMotion()) {
					return;
				}
				cancelAnimationFrame(moving.frame);
				window.clearTimeout(moving.timer);
				stage.spin();
				moving.busyUntil = performance.now() + SPIN_MS;
				moving.timer = window.setTimeout(settle, SPIN_MS);
			},
		};
	}, []);

	// Inside the "Talk to …" button, which names it.
	return <canvas className="size-full" ref={canvasRef} />;
}
