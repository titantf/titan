import "./parcel-3d.css";

import type { SantaPaper } from "@hype/contracts/secret-santa";
import { cn } from "@hype/ui/lib/utils";
import type { CSSProperties } from "react";

/**
 * What the parcel is doing. `still`: sits on the desk. `landed`: just
 * wrapped, it hops once. `waiting`: a gift is
 * in it for the viewer, so it gives a small shake now and then. `shake`: it
 * rattles hard (the open was pressed). `untie`: the ribbon comes off. `open`:
 * the lid has popped off and light comes out of the box.
 */
export type ParcelPhase =
	"still" | "landed" | "waiting" | "shake" | "untie" | "open";

const FACES = ["front", "back", "left", "right", "top"] as const;

/** One side of a box: the paper, a shade for the light, and the ribbon band. */
function Face({
	side,
	ribbon,
	cross = false,
}: {
	side: (typeof FACES)[number];
	ribbon: boolean;
	cross?: boolean;
}) {
	return (
		<span className={`p3-f p3-${side}`}>
			{ribbon ? <span className="p3-rb" /> : null}
			{ribbon && cross ? <span className="p3-rb p3-rb-x" /> : null}
		</span>
	);
}

/** The bow on the lid: two loops seen from the front and from the side. */
function Bow() {
	const loops = (
		<svg aria-hidden="true" viewBox="0 0 100 60">
			<path
				d="M50 52 C34 20 6 14 10 38 C12 52 34 54 50 52 Z"
				fill="var(--sd-ribbon)"
				stroke="var(--sd-ribbon-shade)"
				strokeWidth="3"
			/>
			<path
				d="M50 52 C66 20 94 14 90 38 C88 52 66 54 50 52 Z"
				fill="var(--sd-ribbon)"
				stroke="var(--sd-ribbon-shade)"
				strokeWidth="3"
			/>
			<circle cx="50" cy="51" fill="var(--sd-ribbon-shade)" r="7" />
		</svg>
	);
	return (
		<span className="p3-bow">
			<span className="p3-bow-plane">{loops}</span>
			<span className="p3-bow-plane p3-bow-side">{loops}</span>
		</span>
	);
}

/**
 * The Secret Santa parcel in 3D (CSS 3D, no WebGL: it costs nothing to load
 * and draws the same on the server). A box and a lid in the chosen paper,
 * tied with a gold ribbon and a bow. Decoration:
 * the caller says what it stands for.
 */
export function Parcel3D({
	paper,
	phase = "still",
	sealed = true,
	size,
	className,
}: {
	paper: SantaPaper;
	phase?: ParcelPhase;
	/** Tied with the ribbon (false: wrapped paper, nothing in it yet). */
	sealed?: boolean;
	/** Width in rem. Leave out to size it with `--p3-size` in `className`. */
	size?: number;
	className?: string;
}) {
	const tied = sealed && phase !== "untie" && phase !== "open";
	return (
		<span
			aria-hidden="true"
			className={cn("p3", className)}
			data-lid={phase === "open" ? "off" : "on"}
			data-paper={paper}
			data-phase={phase}
			data-ribbon={tied ? "on" : "off"}
			style={
				size ? ({ "--p3-size": `${size}rem` } as CSSProperties) : undefined
			}
		>
			<span className="p3-glow" />
			<span className="p3-wob">
				<span className="p3-rig">
					<span className="p3-shadow" />
					<span className="p3-cub p3-box">
						{FACES.map((side) =>
							side === "top" ? (
								<span className="p3-f p3-top p3-inside" key={side} />
							) : (
								<Face key={side} ribbon={sealed} side={side} />
							)
						)}
					</span>
					<span className="p3-cub p3-lid">
						{FACES.map((side) => (
							<Face
								cross={side === "top"}
								key={side}
								ribbon={sealed}
								side={side}
							/>
						))}
						{sealed ? <Bow /> : null}
					</span>
				</span>
			</span>
		</span>
	);
}
