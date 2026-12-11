/**
 * Titan Farm art kit: the SVG defs the farm pictures share, once per page.
 * The night tint every TF2 render in the scene (crops, planter, props) is
 * filtered through after dark: the purple moonlight of the Harvest night
 * plate, dim but never muddy. Put
 * `FarmArtDefs` on any page that shows farm art.
 */

/** The defs every farm picture uses. */
export function FarmArtDefs() {
	return (
		<svg aria-hidden="true" className="absolute size-0" focusable="false">
			<defs>
				<filter colorInterpolationFilters="sRGB" id="tf-night-tint">
					<feColorMatrix
						type="matrix"
						values="0.74 0 0 0 0.01  0 0.68 0 0 0  0 0 0.88 0 0.03  0 0 0 1 0"
					/>
				</filter>
			</defs>
		</svg>
	);
}
