// Puts a 2D unusual effect (unusual-effects.ts) over a 3D merc's head: two
// camera-facing sprites painted from the effect's back and front layers.
// The back sprite sits behind the head and is hidden by it; the front one
// draws over the head and hat, so things circle the hat as in TF2.

import type * as Three from "three";

import { blankCanvas } from "./canvas";
import { EFFECT_FRAME_SECONDS, MAX_EFFECT_STEP } from "./ticker";
import { createUnusual, UNUSUAL_BOX, UNUSUAL_HEAD } from "./unusual-effects";
import type { UnusualEffectId } from "./unusual-ids";

/** Pixels per box unit on the sprites' canvases, for a crisp effect. */
const SHARPNESS = 2;
/** The box's width as a share of the merc's height. */
const BOX_SHARE = 0.36;
/** How far the crown sits above the head bone, as a share of the height. */
const CROWN_LIFT = 0.085;

export interface UnusualHalo {
	dispose: () => void;
	/** Moves the sprites to the head and, at most 30 times a second, steps
	 * and repaints the effect. */
	update: (seconds: number, camera: Three.Camera) => void;
}

function layer(THREE: typeof Three, front: boolean) {
	const { canvas, context } = blankCanvas(UNUSUAL_BOX * SHARPNESS);
	const texture = new THREE.CanvasTexture(canvas);
	texture.colorSpace = THREE.SRGBColorSpace;
	const material = new THREE.SpriteMaterial({
		depthTest: !front,
		depthWrite: false,
		map: texture,
		transparent: true,
	});
	const sprite = new THREE.Sprite(material);
	sprite.renderOrder = front ? 10 : 1;
	return {
		canvas,
		context,
		material,
		sprite,
		texture,
	};
}

/**
 * An unusual effect on the head bone of a merc. `height` is the merc's body
 * height in world units, for the effect's size.
 */
export function unusualHalo(
	THREE: typeof Three,
	effectId: UnusualEffectId,
	head: Three.Object3D,
	height: number,
	parent: Three.Object3D
): UnusualHalo {
	const effect = createUnusual(effectId);
	const back = layer(THREE, false);
	const front = layer(THREE, true);
	const size = height * BOX_SHARE;
	for (const part of [back, front]) {
		part.sprite.scale.set(size, size, 1);
		parent.add(part.sprite);
	}
	const crown = new THREE.Vector3();
	const away = new THREE.Vector3();
	const toCenter = (size * (UNUSUAL_BOX / 2 - UNUSUAL_HEAD.y)) / UNUSUAL_BOX;
	let last = -1;

	function paint() {
		for (const [part, draw] of [
			[back, effect.back],
			[front, effect.front],
		] as const) {
			const { canvas, context } = part;
			if (!context) {
				continue;
			}
			context.setTransform(1, 0, 0, 1, 0, 0);
			context.clearRect(0, 0, canvas.width, canvas.height);
			context.setTransform(SHARPNESS, 0, 0, SHARPNESS, 0, 0);
			draw(context);
			part.texture.needsUpdate = true;
		}
	}

	return {
		dispose() {
			for (const part of [back, front]) {
				part.sprite.removeFromParent();
				part.material.dispose();
				part.texture.dispose();
			}
		},
		update(seconds, camera) {
			head.getWorldPosition(crown);
			crown.y += height * CROWN_LIFT - toCenter;
			away.copy(crown).sub(camera.position).normalize();
			back.sprite.position.copy(crown).addScaledVector(away, height * 0.07);
			front.sprite.position.copy(crown).addScaledVector(away, -height * 0.07);
			if (last < 0) {
				last = seconds;
				paint();
				return;
			}
			const elapsed = seconds - last;
			if (elapsed < EFFECT_FRAME_SECONDS) {
				return;
			}
			last = seconds;
			effect.step(Math.min(elapsed, MAX_EFFECT_STEP));
			paint();
		},
	};
}
