// What is behind the scene: a colour, a gradient, a picture, nothing (a
// see-through PNG or WebM), or the sky of the TF2 map the scene stands in.
// A picture always covers the frame: it fills it, cropped to the frame's
// shape, for the canvas on the page and for every still, GIF and WebM at its
// own size.

import type * as Three from "three";

import { verticalGradient } from "./canvas";
import type { StageKit } from "./kit";
import type { SceneBackground } from "./scene-schema";

/** How a picture of one shape fills a frame of another, as texture repeat
 * and offset: the whole frame covered, the picture's middle kept, nothing
 * stretched. Aspects are width over height. */
export function coverFit(
	imageAspect: number,
	frameAspect: number
): { offset: [number, number]; repeat: [number, number] } {
	if (!(imageAspect > 0 && frameAspect > 0)) {
		return { offset: [0, 0], repeat: [1, 1] };
	}
	if (frameAspect > imageAspect) {
		// A wider frame: all of the picture's width, its top and bottom cut.
		const share = imageAspect / frameAspect;
		return { offset: [0, (1 - share) / 2], repeat: [1, share] };
	}
	const share = frameAspect / imageAspect;
	return { offset: [(1 - share) / 2, 0], repeat: [share, 1] };
}

/** A map's sky as the scene's background, turned with the map. */
export interface Sky {
	texture: Three.CubeTexture;
	/** Radians about the upright the map is turned on the stage. */
	yaw: number;
}

export interface Backdrop {
	dispose: () => void;
	/** Crops a picture to a frame of this aspect; call before each frame. */
	fit: (aspect: number) => void;
	/** Shows this background, or the sky when there is one and the
	 * background is not see-through. Answers once it shows, with what went
	 * wrong (a picture that did not load) or null. */
	set: (
		background: SceneBackground,
		sky?: Sky | null
	) => Promise<string | null>;
}

export function createBackdrop(
	kit: StageKit,
	scene: Three.Scene,
	changed: () => void
): Backdrop {
	const { THREE } = kit;
	const loader = new THREE.TextureLoader();
	/** The texture made for the background shown, freed when it changes. */
	let own: Three.Texture | null = null;
	let picture: Three.Texture | null = null;
	let token = 0;

	function show(background: Three.Color | Three.Texture | null) {
		own?.dispose();
		own = background instanceof THREE.Texture ? background : null;
		picture = null;
		scene.background = background;
		scene.backgroundRotation.set(0, 0, 0);
		changed();
	}

	async function set(
		background: SceneBackground,
		sky: Sky | null = null
	): Promise<string | null> {
		token += 1;
		const mine = token;
		if (sky && background.kind !== "transparent") {
			show(null);
			scene.background = sky.texture;
			scene.backgroundRotation.set(0, sky.yaw, 0);
			return null;
		}
		if (background.kind === "color") {
			show(new THREE.Color(background.color));
		} else if (background.kind === "gradient") {
			const texture = new THREE.CanvasTexture(
				verticalGradient(256, background.top, background.bottom)
			);
			texture.colorSpace = THREE.SRGBColorSpace;
			show(texture);
		} else if (background.kind === "image") {
			try {
				const texture = await loader.loadAsync(background.src);
				if (mine !== token) {
					texture.dispose();
					return null;
				}
				texture.colorSpace = THREE.SRGBColorSpace;
				show(texture);
				picture = texture;
			} catch {
				if (mine === token) {
					show(null);
				}
				return `The background picture ${background.src} did not load`;
			}
		} else {
			show(null);
		}
		return null;
	}

	return {
		dispose() {
			token += 1;
			own?.dispose();
			own = null;
			picture = null;
		},
		fit(aspect) {
			const image = picture?.image as
				| { height?: number; width?: number }
				| undefined;
			if (!(picture && image?.width && image.height)) {
				return;
			}
			const { offset, repeat } = coverFit(image.width / image.height, aspect);
			picture.offset.set(...offset);
			picture.repeat.set(...repeat);
		},
		set,
	};
}
