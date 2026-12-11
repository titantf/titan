/**
 * Titan Farm art: the plot. The backdrop behind it is the farmhouse of
 * Harvest, TF2's farm map (farm-art-tf2.tsx); the bed in front is a TF2 crate.
 */

/** The soil inside the tray, in the planter image's own pixels. */
const SOIL = "35,64 753,64 766,266 46,270";

/**
 * The bed the crop grows in: the swamp crate tray from TF2 (props_swamp/
 * crate_ref, "Cracky Pop!"), rendered in the backpack icon view and filled
 * with TF2's dirtground004 soil (mkcrops.py in the render pipeline). `wet`
 * darkens the soil after a watering (CSS on .tf-plot-wet); `planted` turns
 * a darker patch where the seed went in.
 */
export function PlotArt({ planted }: { planted: boolean }) {
	return (
		<svg aria-hidden="true" className="tf-plot-svg" viewBox="0 0 800 412">
			<image height="412" href="/arcade/farm/tf2/planter.webp" width="800" />
			<polygon className="tf-plot-wet" points={SOIL} />
			{planted ? (
				<ellipse
					cx="400"
					cy="196"
					fill="#2a160c"
					opacity="0.35"
					rx="120"
					ry="26"
				/>
			) : null}
		</svg>
	);
}
