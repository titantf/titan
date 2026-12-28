// Names in a mission that lead nowhere. TF2 says nothing about them: a group that waits for a name no group of its
// wave has does not wait at all and comes at the start (titantf/titan#3458), and an output for a relay the map does
// not have does nothing (titantf/titan#3459, #4542, #4544). So does a change to attributes that the robot does not
// have (titantf/titan#4545).
import { type PopNode, parsePopfile } from "./mvm-assets";

const WAITS = new Set(["waitforallspawned", "waitforalldead"]);

/** Relays of other maps that missions of these maps have called. The right name is in the comment. */
const NOT_ON_MAP: [RegExp, string][] = [
	// wave_finished_relay
	[
		/^mvm_(?:processingv1|pitchfork_v3|sleet_a1|totalwar)_/u,
		"bombpath_wavefinished",
	],
	// bombpath_wavefinished
	[/^mvm_mannworkstakedown_/u, "wave_finished_relay"],
	// bombpath_arrows_clear_relay
	[/^mvm_mannworkstakedown_/u, "wave_start_relay"],
	// wave_start_relay
	[/^mvm_(?:winter_b5|decoyinvasion)_/u, "wave_start_relay_boss"],
	[/^mvm_teien_rc6_/u, "bosswave_start_relay"],
	// bombpath_arrows_clear_relay_ironman
	[/^mvm_blizzardworks_b5_/u, "ironman_mode_intel"],
	// pop_interface, ChangeBotAttributes: these relays are Winterbridge's own
	[/^mvm_aeon_a16_/u, "botattributes1_relay"],
	[/^mvm_aeon_a16_/u, "botattributes2_relay"],
	[/^mvm_aeon_a16_/u, "botattributes3_relay"],
	// nav_interface, RecomputeBlockers
	[/^mvm_dockyard_rc7b_/u, "recomputeblockers"],
	// wave_finished_relay
	[/^mvm_skullcove_/u, "holograms_centerpath_relay"],
	[/^mvm_skullcove_/u, "humans_win"],
];

const blocks = (nodes: PopNode[], key: string): PopNode[][] =>
	nodes.flatMap((node) =>
		node.children && node.key.toLowerCase() === key ? [node.children] : []
	);

/** The names one wave's groups wait for that no group of the wave has, in lower case. */
function waitsOfWave(wave: PopNode[]): string[] {
	const groups = blocks(wave, "wavespawn");
	const names = new Set(
		groups.flatMap((group) =>
			group
				.filter((node) => node.key.toLowerCase() === "name")
				.map((node) => node.value?.toLowerCase())
		)
	);
	return groups.flatMap((group) =>
		group
			.filter((node) => WAITS.has(node.key.toLowerCase()) && node.value)
			.map((node) => node.value?.toLowerCase() ?? "")
			.filter((name) => !names.has(name))
	);
}

/** Every wait of a popfile for a group its wave does not have. */
export function waitsForNobody(text: string): { name: string; wave: number }[] {
	return parsePopfile(text).flatMap((mission) =>
		blocks(mission.children ?? [], "wave").flatMap((wave, index) =>
			waitsOfWave(wave).map((name) => ({ name, wave: index + 1 }))
		)
	);
}

/** The first waves of the Mission blocks that name no spawn: TF2 never sends their robots. */
export function missionsWithoutSpawn(text: string): number[] {
	const value = (block: PopNode[], key: string) =>
		block.find((node) => node.key.toLowerCase() === key)?.value;
	return parsePopfile(text)
		.flatMap((mission) => blocks(mission.children ?? [], "mission"))
		.filter((block) => !value(block, "where"))
		.map((block) => Number(value(block, "beginatwave") ?? 1));
}

/** The relays a popfile calls that its map is known not to have. */
export function relaysNotOnMap(file: string, text: string): string[] {
	const targets = new Set<string>();
	const read = (nodes: PopNode[]) => {
		for (const node of nodes) {
			if (node.children) {
				read(node.children);
			} else if (node.key.toLowerCase() === "target" && node.value) {
				targets.add(node.value.toLowerCase());
			}
		}
	};
	read(parsePopfile(text));
	return NOT_ON_MAP.filter(
		([map, relay]) => map.test(file.toLowerCase()) && targets.has(relay)
	).map(([, relay]) => relay);
}

/** The event names a robot's ChangeAttributes blocks call that its own EventChangeAttributes block does not have. */
export function eventsNotDefined(text: string): string[] {
	const missing: string[] = [];
	const read = (nodes: PopNode[]) => {
		const events = blocks(nodes, "eventchangeattributes").flat();
		const names = new Set(events.map((event) => event.key.toLowerCase()));
		for (const node of blocks(nodes, "changeattributes").flat()) {
			const name = node.value?.toLowerCase();
			// A robot without events of its own may have them from a template.
			if (
				names.size > 0 &&
				node.key.toLowerCase() === "name" &&
				name &&
				name !== "default" &&
				!names.has(name)
			) {
				missing.push(name);
			}
		}
		for (const node of nodes) {
			read(node.children ?? []);
		}
	};
	read(parsePopfile(text));
	return missing;
}

/** The waves of a popfile, from 1, whose start does not send this input to this entity of the map. */
export function wavesStartingWithout(
	text: string,
	target: string,
	action: string
): number[] {
	// TF2 keeps the last output block of a wave and the last line of each kind in it.
	const last = (nodes: PopNode[], key: string) =>
		nodes.findLast((node) => node.key.toLowerCase() === key);
	return parsePopfile(text)
		.flatMap((mission) => blocks(mission.children ?? [], "wave"))
		.flatMap((wave, index) => {
			const output = last(wave, "startwaveoutput")?.children ?? [];
			const sent =
				last(output, "target")?.value?.toLowerCase() === target &&
				last(output, "action")?.value?.toLowerCase() === action;
			return sent ? [] : [index + 1];
		});
}
