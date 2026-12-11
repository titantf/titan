// The Festivizer lights of Team Fortress 2, drawn in SVG: one design for every
// string of festive lights on the site. Measured from the game files: the
// festive_lights_red texture and material, the festivizer_wire texture, and
// the c_scattergun_festivizer and c_rocketlauncher_festivizer models (paths
// in ART-CREDITS.md). Colours, timing and the reduced-motion and Quiet rules
// live in tf2-lights.css.
//
// A bulb is drawn in units of its glass width W and scaled by `size`. Its
// origin is the point on the wire it clips onto; it points down local +y:
// a dark socket (lip ring 1.23W wide), then a straight glass body 1W wide
// that tapers to a small nib, 2.85W of glass in all, 4W from socket to tip.

export type Tf2Tone = "team" | "amber" | "green";

/** The colours in the order they run along the wire, left to right. */
export const TF2_TONES: readonly Tf2Tone[] = ["team", "amber", "green"];

/** The tone of the bulb at `index` along the wire. */
export function tf2Tone(index: number): Tf2Tone {
	return TF2_TONES[index % TF2_TONES.length] ?? "team";
}

const GLASS =
	"M-0.5 1V3.05C-0.5 3.38-0.24 3.52-0.12 3.68L0 3.85 0.12 3.68C0.24 3.52 0.5 3.38 0.5 3.05V1Z";

const LIT_STOPS = [0, 0.35, 0.7, 1] as const;

/** A gradient stop coloured by a tf2-lights.css token. */
const tokenStop = (token: string, opacity = 1) => ({
	stopColor: `var(--tf2-${token})`,
	stopOpacity: opacity,
});

/** The gradients every bulb in one SVG shares; `id` keeps them apart. */
export function Tf2LightDefs({ id }: { id: string }) {
	return (
		<defs>
			{TF2_TONES.map((tone) => (
				<g key={tone}>
					<linearGradient id={`${id}-${tone}-lit`} x1="0" x2="0" y1="0" y2="1">
						{LIT_STOPS.map((offset, i) => (
							<stop
								key={offset}
								offset={offset}
								style={tokenStop(`${tone}-${i}`)}
							/>
						))}
					</linearGradient>
					<linearGradient id={`${id}-${tone}-off`} x1="0" x2="0" y1="0" y2="1">
						<stop offset="0" style={tokenStop(`${tone}-off-0`)} />
						<stop offset="1" style={tokenStop(`${tone}-off-1`)} />
					</linearGradient>
					<radialGradient id={`${id}-${tone}-halo`}>
						<stop offset="0" style={tokenStop(`${tone}-1`, 0.9)} />
						<stop offset="0.45" style={tokenStop(`${tone}-1`, 0.32)} />
						<stop offset="1" style={tokenStop(`${tone}-1`, 0)} />
					</radialGradient>
				</g>
			))}
			{/* Round glass: darker at both edges of the body */}
			<linearGradient id={`${id}-shade`} x1="0" x2="1" y1="0" y2="0">
				<stop offset="0" stopColor="#000" stopOpacity="0.3" />
				<stop offset="0.35" stopColor="#000" stopOpacity="0" />
				<stop offset="0.7" stopColor="#000" stopOpacity="0" />
				<stop offset="1" stopColor="#000" stopOpacity="0.38" />
			</linearGradient>
		</defs>
	);
}

/**
 * One Festivizer bulb clipped onto the wire at (x, y), pointing along
 * `angle` degrees from straight down, its glass `size` units wide.
 */
export function Tf2Bulb({
	id,
	tone,
	x,
	y,
	angle = 0,
	size,
}: {
	id: string;
	tone: Tf2Tone;
	x: number;
	y: number;
	angle?: number;
	size: number;
}) {
	const lit = `tf2-lit tf2-lit--${tone}`;
	return (
		<g
			transform={`translate(${x.toFixed(2)} ${y.toFixed(2)}) rotate(${angle.toFixed(1)}) scale(${size})`}
		>
			<g className={lit}>
				<ellipse
					className="tf2-halo"
					cx="0"
					cy="2.55"
					fill={`url(#${id}-${tone}-halo)`}
					rx="2.3"
					ry="2.9"
				/>
			</g>
			<path d={GLASS} fill={`url(#${id}-${tone}-off)`} />
			<path className={lit} d={GLASS} fill={`url(#${id}-${tone}-lit)`} />
			<path d={GLASS} fill={`url(#${id}-shade)`} />
			<rect
				fill="var(--tf2-socket)"
				height="1.05"
				rx="0.14"
				width="1.05"
				x="-0.525"
				y="-0.15"
			/>
			<rect
				fill="var(--tf2-socket-lip)"
				height="0.26"
				rx="0.1"
				width="1.23"
				x="-0.615"
				y="0.86"
			/>
			{/* The specular streak along the body and the glint by the nib */}
			<rect
				fill="#fff"
				height="1.55"
				opacity="0.55"
				rx="0.07"
				width="0.14"
				x="-0.3"
				y="1.4"
			/>
			<circle cx="0.13" cy="3.42" fill="#fff" opacity="0.75" r="0.1" />
		</g>
	);
}

/** The Festivizer wire: olive black, with a faint highlight along its top. */
export function Tf2Wire({ d, width }: { d: string; width: number }) {
	return (
		<g fill="none" strokeLinecap="round" strokeLinejoin="round">
			<path d={d} stroke="var(--tf2-wire)" strokeWidth={width} />
			<path
				d={d}
				stroke="var(--tf2-wire-hi)"
				strokeWidth={width * 0.35}
				transform={`translate(0 ${(-width * 0.22).toFixed(2)})`}
			/>
		</g>
	);
}
