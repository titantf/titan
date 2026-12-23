/**
 * Draws the safe into a canvas and plays its choreography. The page calls
 * `turn` for each digit entered, `spin` when a code goes out and `react` when
 * the answer comes back; the stage queues the answer until the dial has
 * finished turning. An answer nobody can see (the canvas is scrolled away, the
 * tab is hidden) does not wait for the dial.
 *
 * It only draws while the canvas is on screen and the tab is visible, and
 * never more than twice the screen's pixel density.
 */

import {
	Clock,
	DirectionalLight,
	HemisphereLight,
	NoToneMapping,
	PerspectiveCamera,
	Scene,
	SRGBColorSpace,
	type Vector3,
	WebGLRenderer,
} from "three";
import { buildSafe, FLOOR_Y } from "./model";
import {
	explodedClips,
	lockedClips,
	respawnClips,
	spinClips,
	Timeline,
	unlockedClips,
	wheelClip,
} from "./motion";

export type SafeOutcome = "locked" | "unlocked" | "exploded" | "error";

export interface SafeStage {
	/** A new safe took the place of the old one without anyone here trying. */
	arrive: () => void;
	dispose: () => void;
	/** The answer to the last spin. Resolves when it is worth announcing. */
	react: (outcome: SafeOutcome) => Promise<void>;
	spin: (code: number) => void;
	/** A wheel (0 to 3) got a new digit. Left out while a try is playing. */
	turn: (digit: number, wheel: number) => void;
}

const BASE_YAW = -0.42;
const OPEN_ANGLE = 1.95;

export function createStage(
	host: HTMLElement,
	{ reduced }: { reduced: boolean }
): SafeStage {
	const renderer = new WebGLRenderer({ alpha: true, antialias: true });
	renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
	// Flat cartoon colour: no tone curve bending the palette.
	renderer.toneMapping = NoToneMapping;
	renderer.outputColorSpace = SRGBColorSpace;
	renderer.domElement.style.display = "block";
	renderer.domElement.style.width = "100%";
	renderer.domElement.style.height = "100%";
	renderer.domElement.setAttribute("aria-hidden", "true");
	host.append(renderer.domElement);

	const scene = new Scene();
	// TF2-style light: a warm sun from the front right, a cool sky fill, and
	// a cool rim from behind that picks the silhouette out of the page.
	const key = new DirectionalLight("#fff0d4", 2.6);
	key.position.set(3, 5, 5);
	const rim = new DirectionalLight("#a9c9ff", 1.6);
	rim.position.set(-5, 3, -4);
	scene.add(key, rim, new HemisphereLight("#d6e4ff", "#6b4b2e", 1.1));

	const camera = new PerspectiveCamera(26, 1, 0.1, 50);
	const safe = buildSafe();
	scene.add(safe.root);

	const timeline = new Timeline(reduced);
	const clock = new Clock();
	let now = 0;
	let spinEnd = 0;
	let pending: SafeOutcome | null = null;
	let settle: ((value: undefined) => void) | null = null;
	const pointer = { x: 0, y: 0, tx: 0, ty: 0 };
	let distance = 6.9;

	/** The camera eases back and left as the door swings out, so the open
	 *  door stays in frame. */
	const aim = (door: number) => {
		const d = distance * (1 + door * 0.14);
		camera.position.set(d * 0.3 - door * 0.5, 1.35 + door * 0.2, d);
		camera.lookAt(-0.2 - door * 0.6, -0.12, 0);
	};

	const fit = () => {
		const { width, height } = host.getBoundingClientRect();
		if (width === 0 || height === 0) {
			return;
		}
		renderer.setSize(width, height, false);
		camera.aspect = width / height;
		// Keep the whole safe, open door included, in a narrow frame.
		distance = camera.aspect < 0.9 ? 7.6 / camera.aspect ** 0.55 : 6.9;
		aim(timeline.pose.door);
		camera.updateProjectionMatrix();
	};

	const play = (outcome: SafeOutcome, at: number): number => {
		if (outcome === "locked") {
			timeline.add(lockedClips(at));
			return at + 0.35;
		}
		if (outcome === "unlocked") {
			const { clips, open } = unlockedClips(at);
			timeline.add(clips);
			return open;
		}
		if (outcome === "exploded") {
			timeline.add(explodedClips(at));
			return at + 0.5;
		}
		// The request failed: the code stays entered, so the dial stays on it.
		return at;
	};

	const flush = () => {
		if (pending && now >= spinEnd) {
			const ready = play(pending, now);
			pending = null;
			const resolve = settle;
			settle = null;
			const wait = reduced ? 0 : Math.max(0, ready - now) * 1000;
			window.setTimeout(() => resolve?.(undefined), wait);
		}
	};

	const pose = (t: number) => {
		const p = timeline.update(t);
		const sway = reduced ? 0 : Math.sin(t * 0.5) * 0.05;
		pointer.x += (pointer.tx - pointer.x) * 0.06;
		pointer.y += (pointer.ty - pointer.y) * 0.06;
		safe.root.rotation.y = BASE_YAW + sway + pointer.x * 0.18;
		safe.root.rotation.x = pointer.y * 0.05;
		const jitter = Math.max(p.shake, 0);
		safe.root.position.set(
			Math.sin(t * 91) * jitter,
			(1 - p.spawn) * 0.8 + Math.cos(t * 77) * jitter * 0.6,
			Math.sin(t * 63) * jitter * 0.5
		);
		safe.root.scale.setScalar(Math.max(0.001, p.spawn));
		safe.dial.rotation.z = p.dial;
		safe.handle.rotation.z = p.handle;
		const boltX = safe.boltOut + (safe.boltIn - safe.boltOut) * p.bolts;
		for (const bolt of safe.bolts) {
			bolt.position.x = boltX;
		}
		safe.door.rotation.y = -p.door * OPEN_ANGLE;
		aim(p.door);
		safe.inner.intensity = p.inner * 3.5;
		safe.ledRed.emissiveIntensity = 0.08 + p.ledRed * 6;
		safe.ledGreen.emissiveIntensity = 0.08 + p.ledGreen * 6;
		safe.paint.emissive.setRGB(1, 0.45, 0.12);
		safe.paint.emissiveIntensity = p.flash * 1.6;
		safe.shadow.opacity = 0.42 * p.spawn;
		safe.glow.opacity = 0.24 * p.spawn;
		// Cartoon puffs: they burst out, swell, then shrink to nothing.
		for (const puff of safe.smoke) {
			const s = p.smoke;
			puff.visible = s > 0 && s < 1;
			if (puff.visible) {
				const dir = puff.userData.dir as Vector3;
				puff.position.set(
					dir.x * s * 1.6,
					FLOOR_Y + 1.1 + dir.y * s * 1.4,
					0.9 + dir.z * s
				);
				const size = puff.userData.size as number;
				puff.scale.setScalar(Math.max(0.001, Math.sin(Math.PI * s) * size));
			}
		}
	};

	let frame = 0;
	let onScreen = true;
	const loop = () => {
		frame = 0;
		if (!onScreen || document.hidden) {
			return;
		}
		now += Math.min(clock.getDelta(), 0.05);
		flush();
		pose(now);
		renderer.render(scene, camera);
		frame = requestAnimationFrame(loop);
	};
	const wake = () => {
		if (!onScreen || document.hidden) {
			// No frames are drawn, so the spin would never end: skip it.
			if (pending) {
				now = Math.max(now, spinEnd);
				flush();
			}
			return;
		}
		if (!frame) {
			clock.getDelta();
			frame = requestAnimationFrame(loop);
		}
	};

	const resize = new ResizeObserver(() => {
		fit();
		pose(now);
		renderer.render(scene, camera);
	});
	resize.observe(host);
	const seen = new IntersectionObserver(([entry]) => {
		onScreen = entry?.isIntersecting ?? true;
		wake();
	});
	seen.observe(host);
	const onVisibility = () => wake();
	document.addEventListener("visibilitychange", onVisibility);
	const onPointer = (e: PointerEvent) => {
		if (reduced || e.pointerType !== "mouse") {
			return;
		}
		const r = host.getBoundingClientRect();
		pointer.tx = Math.max(
			-1,
			Math.min(1, ((e.clientX - r.left) / r.width) * 2 - 1)
		);
		pointer.ty = Math.max(
			-1,
			Math.min(1, ((e.clientY - r.top) / r.height) * 2 - 1)
		);
	};
	const onLeave = () => {
		pointer.tx = 0;
		pointer.ty = 0;
	};
	window.addEventListener("pointermove", onPointer, { passive: true });
	host.addEventListener("pointerleave", onLeave);

	fit();
	if (!reduced) {
		timeline.pose.spawn = 0;
		timeline.add(respawnClips(-0.32).slice(-1));
	}
	wake();

	return {
		arrive() {
			if (!pending && now >= spinEnd) {
				timeline.add(respawnClips(now));
			}
		},
		dispose() {
			cancelAnimationFrame(frame);
			resize.disconnect();
			seen.disconnect();
			document.removeEventListener("visibilitychange", onVisibility);
			window.removeEventListener("pointermove", onPointer);
			host.removeEventListener("pointerleave", onLeave);
			settle?.(undefined);
			safe.dispose();
			renderer.dispose();
			renderer.domElement.remove();
		},
		react(outcome) {
			settle?.(undefined);
			pending = outcome;
			return new Promise((resolve) => {
				settle = resolve;
				wake();
			});
		},
		spin(code) {
			const { clips, end } = spinClips(code, timeline.pose.dial, now);
			timeline.drop("dial");
			timeline.add(clips);
			spinEnd = reduced ? now : end;
			wake();
		},
		turn(digit, wheel) {
			if (pending || now < spinEnd) {
				return;
			}
			timeline.drop("dial");
			timeline.add([wheelClip(digit, wheel, timeline.pose.dial, now)]);
			wake();
		},
	};
}
