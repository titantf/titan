// The objectives TF2 draws in code on the in-game screen: King of the Hill
// clocks, the tournament round counter, control points and capturing, the
// boss bar and the flags. Each draws inside its panel's box.

import type { ArtProps, ArtTable } from "./context";
import { at, Bar, FACES, FaceWords, Plate } from "./kit";

/** One team's King of the Hill clock. */
function TeamClock({ ctx, team }: ArtProps & { team: "blu" | "red" }) {
	return (
		<Plate className="hb-centre hb-fill" tone={team}>
			<FaceWords ctx={ctx} face={FACES.smallNumber}>
				{team === "blu" ? "1:52" : "2:40"}
			</FaceWords>
		</Plate>
	);
}

/** Rounds won in a tournament match, as pips. */
function RoundCounter({ ctx }: ArtProps) {
	return (
		<Plate className="hb-centre hb-fill hb-row">
			<FaceWords colour="var(--hb-blu)" ctx={ctx} face={FACES.smallNumber}>
				2
			</FaceWords>
			<FaceWords ctx={ctx} face={FACES.label}>
				Round 4
			</FaceWords>
			<FaceWords colour="var(--hb-red)" ctx={ctx} face={FACES.smallNumber}>
				1
			</FaceWords>
		</Plate>
	);
}

/** Five control points of an attack and defend map, by their owner team. */
const POINTS = [
	{ id: "a", owner: "blu" },
	{ id: "b", owner: "blu" },
	{ id: "c", owner: "neutral" },
	{ id: "d", owner: "red" },
	{ id: "e", owner: "red" },
] as const;
const KOTH_POINT = [{ id: "koth", owner: "neutral" }] as const;

/** The control point icons, centred at the top of their strip. */
function ControlPoints({ ctx, panel }: ArtProps) {
	const shown = ctx.state.objective === "koth" ? KOTH_POINT : POINTS;
	const size = 24;
	const wide = shown.length * (size + 4);
	return (
		<span
			className="hb-points"
			style={at(panel.frame.wide / 2 - wide / 2, 0, wide, size)}
		>
			{shown.map((point) => (
				<i className={`hb-point hb-point--${point.owner}`} key={point.id} />
			))}
		</span>
	);
}

/** Standing on a point: its icon filling up, and how many cap it. */
function Capture({ ctx }: ArtProps) {
	return (
		<span className="hb-centre hb-fill hb-row">
			<i className="is-capping hb-point hb-point--neutral" />
			<FaceWords ctx={ctx} face={FACES.number}>
				x2
			</FaceWords>
		</span>
	);
}

/** A boss's health over the top of the screen. */
function BossHealth({ ctx }: ArtProps) {
	return (
		<span className="hb-centre hb-fill hb-stack">
			<FaceWords ctx={ctx} face={FACES.name}>
				Monoculus
			</FaceWords>
			<Bar colour="#8ee07a" fill={0.55} />
		</span>
	);
}

/** A flag icon in its team's colour. */
function Flag({ panel }: ArtProps) {
	const team = panel.def.id === "blueFlag" ? "blu" : "red";
	return (
		<span className="hb-centre hb-fill">
			<i className={`hb-flag hb-flag--${team}`} />
		</span>
	);
}

export const OBJECTIVE_ART: ArtTable = {
	"game:bossHealth": BossHealth,
	"game:capture": Capture,
	"game:controlPoints": ControlPoints,
	"game:flags.blueFlag": Flag,
	"game:flags.carried": Flag,
	"game:flags.redFlag": Flag,
	"game:kothTimer.blue": (props) => <TeamClock {...props} team="blu" />,
	"game:kothTimer.red": (props) => <TeamClock {...props} team="red" />,
	"game:roundCounter": RoundCounter,
};
