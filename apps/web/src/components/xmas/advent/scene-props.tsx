// Street furniture of the advent town, as SVG children: the big tree in the
// square, lamp posts, and the far row of roofs behind the street. No hooks.
import { round1, XMAS } from "../shared/season";
import { SCENE } from "./layout";

const G = SCENE.ground;
const POST = "#0e1730";

const TIERS = [
	{ bottom: 12, half: 84, top: 104 },
	{ bottom: 64, half: 68, top: 152 },
	{ bottom: 114, half: 52, top: 196 },
	{ bottom: 160, half: 36, top: 236 },
] as const;

/** [dx, up, red?]: baubles hung on the tree. */
const BAUBLES: readonly (readonly [number, number, boolean])[] = [
	[-52, 30, true],
	[-14, 22, false],
	[34, 34, true],
	[58, 20, false],
	[-34, 82, false],
	[8, 74, true],
	[40, 86, false],
	[-18, 132, true],
	[22, 126, false],
	[-4, 176, false],
	[12, 168, true],
];

const STAR =
	"0,-12 3,-4.1 11.4,-3.7 4.8,1.6 7.1,9.7 0,5 -7.1,9.7 -4.8,1.6 -11.4,-3.7 -3,-4.1";

/** The big tree in the square: four tiers, snow on the boughs, a star. */
export function TreeArt({ x, height }: { x: number; height: number }) {
	const k = height / 236;
	const tier = (t: (typeof TIERS)[number]) =>
		`M ${x} ${round1(G - t.top * k)} L ${round1(x + t.half * k)} ${round1(G - t.bottom * k)} L ${round1(x - t.half * k)} ${round1(G - t.bottom * k)} Z`;
	return (
		<g>
			<rect fill="#3a2a22" height="26" width="14" x={x - 7} y={G - 18} />
			{TIERS.map((t, i) => (
				<g key={t.top}>
					<path d={tier(t)} fill={i % 2 === 0 ? XMAS.green : "#195a40"} />
					<ellipse
						cx={round1(x - t.half * k * 0.58)}
						cy={round1(G - t.bottom * k - 7)}
						fill={XMAS.snow}
						rx={round1(15 * k)}
						ry="4.5"
					/>
					<ellipse
						cx={round1(x + t.half * k * 0.52)}
						cy={round1(G - t.bottom * k - 9)}
						fill={XMAS.snow}
						rx={round1(12 * k)}
						ry="4"
					/>
				</g>
			))}
			{BAUBLES.map(([dx, up, red]) => (
				<circle
					cx={round1(x + dx * k)}
					cy={round1(G - up * k)}
					fill={red ? XMAS.red : XMAS.warm}
					key={`${dx}:${up}`}
					r="4.4"
				/>
			))}
			<polygon
				fill={XMAS.warm}
				points={STAR}
				transform={`translate(${x} ${round1(G - height - 6)})`}
			/>
		</g>
	);
}

/** A lamp post with a lit lantern and snow on its cap. */
export function LampArt({ x }: { x: number }) {
	return (
		<g>
			<rect fill={POST} height="122" width="4" x={x - 2} y={G - 116} />
			<rect fill={POST} height="20" rx="2" width="14" x={x - 7} y={G - 136} />
			<rect fill={XMAS.warm} height="13" width="9" x={x - 4.5} y={G - 132.5} />
			<rect
				fill={XMAS.snow}
				height="5"
				rx="2.5"
				width="19"
				x={x - 9.5}
				y={G - 140}
			/>
		</g>
	);
}

/** Far roofs behind the street, a few with a lit window. */
export function BackRow({
	houses,
}: {
	houses: { h: number; lit: boolean; roof: number; w: number; x: number }[];
}) {
	return (
		<g>
			{houses.map((house) => {
				const top = 400 - house.h;
				const mid = round1(house.x + house.w / 2);
				return (
					<g key={house.x}>
						<rect
							fill="#1c3362"
							height={G - top}
							width={house.w}
							x={house.x}
							y={top}
						/>
						<path
							d={`M ${house.x - 5} ${top} L ${mid} ${top - house.roof} L ${house.x + house.w + 5} ${top} Z`}
							fill="#132650"
						/>
						<path
							d={`M ${house.x - 5} ${top - 2} L ${mid} ${top - house.roof - 2} L ${house.x + house.w + 5} ${top - 2}`}
							fill="none"
							opacity="0.7"
							stroke={XMAS.snowShade}
							strokeLinecap="round"
							strokeLinejoin="round"
							strokeWidth="4"
						/>
						{house.lit ? (
							<>
								<rect
									fill={XMAS.warmDeep}
									height="7"
									opacity="0.85"
									width="5"
									x={round1(house.x + house.w * 0.28)}
									y={top + 16}
								/>
								<rect
									fill={XMAS.warmDeep}
									height="7"
									opacity="0.85"
									width="5"
									x={round1(house.x + house.w * 0.62)}
									y={top + 34}
								/>
							</>
						) : null}
					</g>
				);
			})}
		</g>
	);
}
