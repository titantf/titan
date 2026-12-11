// The HUD's own animation file. Colour states (overheal, low health, low
// ammo, full charge) and the hitmarker hang off events the client fires; an
// event in a file listed earlier in the manifest replaces TF2's event, so
// each one here starts from TF2's commands and adds or swaps its own.

import type { AnimCommand, AnimEvent } from "../animations/script";
import {
	findEvent,
	parseAnimations,
	writeAnimations,
} from "../animations/script";
import { STATE_PANELS } from "../schema/state-panels";
import { block, leaf, rootBlock, sameKey } from "../vdf/model";
import { parseVdf } from "../vdf/parse";
import { writeVdf } from "../vdf/write";
import type { BaseView } from "./base-view";

export const ANIMATION_MANIFEST = "scripts/hudanimations_manifest.txt";
export const TITAN_ANIMATIONS = "scripts/hudanimations_titan.txt";
export const HITMARKER_PANEL = "TitanHitmarker";

const CHARGE_PANELS = STATE_PANELS.uberCharged;

/** Colour names or "R G B A" values for each state the layout sets. */
export interface AnimationColours {
	ammoLow?: string;
	healthBuffed?: string;
	healthLow?: string;
	uberCharged?: string;
}

export interface AnimationInput {
	colours: AnimationColours;
	hitmarker: boolean;
	/** The colour a panel shows at rest, to return to when a state ends. */
	resting: (panel: string) => string;
}

function setColour(panel: string, colour: string, duration = "0"): AnimCommand {
	return {
		args: ["Animate", panel, "FgColor", colour, "Linear", "0", duration],
	};
}

function isColourOf(command: AnimCommand, panels: readonly string[]): boolean {
	const [verb, panel, variable] = command.args;
	return (
		sameKey(verb ?? "", "animate") &&
		sameKey(variable ?? "", "fgcolor") &&
		panels.some((name) => sameKey(name, panel ?? ""))
	);
}

class EventBuilder {
	readonly #defaults: AnimEvent[][];
	readonly events: AnimEvent[] = [];

	constructor(defaults: AnimEvent[][]) {
		this.#defaults = defaults;
	}

	/** TF2's event with some of its commands dropped and new ones added. */
	extend(name: string, add: AnimCommand[], drop: readonly string[] = []): void {
		const commands = (findEvent(this.#defaults, name)?.commands ?? []).filter(
			(command) => !isColourOf(command, drop)
		);
		this.events.push({ commands: [...commands, ...add], name });
	}

	/** A pulse event that tints panels, and its stop event that tints them back. */
	state(
		pulse: string,
		colour: string | undefined,
		panels: readonly string[],
		resting: (panel: string) => string
	): void {
		if (!colour) {
			return;
		}
		this.extend(
			pulse,
			panels.map((panel) => setColour(panel, colour)),
			panels
		);
		this.extend(
			`${pulse}Stop`,
			panels.map((panel) => setColour(panel, resting(panel))),
			panels
		);
	}
}

/** TF2's manifest: its root name and the animation files it lists, in order. */
function readManifest(base: BaseView): { files: string[]; name: string } {
	const manifest = rootBlock(parseVdf(base.text(ANIMATION_MANIFEST)));
	const files = manifest.value.flatMap((pair) =>
		typeof pair.value === "string" && sameKey(pair.key, "file")
			? [pair.value]
			: []
	);
	return { files, name: manifest.key };
}

/** The events this layout needs; empty when it changes no animation. */
export function buildAnimations(
	base: BaseView,
	input: AnimationInput
): AnimEvent[] {
	const defaults = readManifest(base).files.map((file) =>
		parseAnimations(base.text(file))
	);
	const builder = new EventBuilder(defaults);
	const { colours, resting } = input;
	builder.state(
		"HudHealthBonusPulse",
		colours.healthBuffed,
		STATE_PANELS.healthBuffed,
		resting
	);
	builder.state(
		"HudHealthDyingPulse",
		colours.healthLow,
		STATE_PANELS.healthLow,
		resting
	);
	builder.state(
		"HudLowAmmoPulse",
		colours.ammoLow,
		STATE_PANELS.ammoLow,
		resting
	);
	if (colours.uberCharged) {
		builder.extend(
			"HudMedicCharged",
			CHARGE_PANELS.map((panel) =>
				setColour(panel, colours.uberCharged ?? "", "0.1")
			),
			CHARGE_PANELS
		);
		builder.extend(
			"HudMedicChargedStop",
			CHARGE_PANELS.map((panel) => setColour(panel, resting(panel))),
			CHARGE_PANELS
		);
	}
	if (input.hitmarker) {
		builder.extend("DamagedPlayer", [
			{
				args: ["Animate", HITMARKER_PANEL, "Alpha", "255", "Linear", "0", "0"],
			},
			{
				args: [
					"Animate",
					HITMARKER_PANEL,
					"Alpha",
					"0",
					"Linear",
					"0.1",
					"0.15",
				],
			},
		]);
	}
	return builder.events;
}

export function animationFile(events: readonly AnimEvent[]): string {
	return `// Made by titan.tf: colour states and hitmarker.\r\n${writeAnimations(events)}`;
}

/** TF2's manifest with the HUD's own file first, so its events win. */
export function animationManifest(base: BaseView): string {
	const { files, name } = readManifest(base);
	const entries = [TITAN_ANIMATIONS, ...files].map((file) =>
		leaf("file", file)
	);
	return writeVdf({ directives: [], pairs: [block(name, entries)] });
}
