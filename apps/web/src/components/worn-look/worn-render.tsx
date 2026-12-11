"use client";

import { useEffect, useState } from "react";

import type { WornView } from "./engine";
import type { WornManifest, WornModels } from "./look";
import { resolveLook } from "./look";
import type { RenderRequest } from "./render-params";
import { WornLook3D } from "./worn-look-3d";

declare global {
	interface Window {
		/** Set by the render page when the look could not be drawn. */
		__failed?: boolean;
		/** Set by the render page once the look is on screen. */
		__ready?: boolean;
	}
}

const failed = () => {
	window.__failed = true;
};

/**
 * One look, standing still, filling the window: what the render worker
 * photographs for the 96 and 256 px avatars. No site layout. It sets
 * `window.__ready` when the picture is complete and `window.__failed` when
 * the look cannot be drawn (unknown class, no WebGL, a model that does not
 * load). `sample` skips the manifest (development only).
 */
export function WornRender({
	request,
	sample,
	view,
	background,
}: {
	request: RenderRequest | null;
	sample: WornModels | null;
	view: WornView;
	background: "transparent" | "team";
}) {
	const [models, setModels] = useState<WornModels | null>(sample);

	useEffect(() => {
		if (!request) {
			return;
		}
		let gone = false;
		fetch(request.manifestUrl)
			.then((response) =>
				response.ok ? (response.json() as Promise<WornManifest>) : null
			)
			.then((manifest) => {
				if (gone) {
					return;
				}
				const resolved = manifest
					? resolveLook(manifest, request.manifestUrl, request.look)
					: null;
				if (resolved) {
					setModels(resolved);
				} else {
					failed();
				}
			})
			.catch(failed);
		return () => {
			gone = true;
		};
	}, [request]);

	return (
		<div
			className="worn-render"
			data-bg={background}
			data-team={models?.team ?? request?.look.team ?? "red"}
		>
			{models ? (
				<WornLook3D
					animate={false}
					models={models}
					onFail={failed}
					onReady={() => {
						window.__ready = true;
					}}
					turn="none"
					view={view}
				/>
			) : null}
		</div>
	);
}
