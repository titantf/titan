// The short travel log of an expedition (#3612). It is written once, when the
// pets leave, and shown when they are back. The wild pet or the other
// expedition they meet is a story: the chance the player saw stays the chance.
import { petBattle } from "./battle";
import type { PetBattleStats } from "./battle-bases";
import type { RandomSource } from "./genes";
import { petSpecies } from "./species";

const ON_THE_WAY = [
	"They stopped for a snack behind a crate of Mann Co. supplies.",
	"They followed a trail of scrap metal and got a little lost.",
	"They hid from the rain under an old dispenser.",
	"They took a nap in the sun, then hurried to catch up.",
	"They crossed the bridge while nobody was looking.",
] as const;

const GOOD_ENDS = [
	"They found the good spot and came home with full bags.",
	"They searched every corner and found what they came for.",
	"It all went to plan, and they know it.",
] as const;

const BAD_ENDS = [
	"The best spots were empty, so they brought home what they could.",
	"They ran out of time and turned back early.",
	"It did not go to plan, but everyone came home safe.",
] as const;

/** How often (in percent) they meet someone on the way. */
const MEET_CHANCE = 50;

const oneOf = <T>(list: readonly T[], random: RandomSource): T =>
	list[Math.min(list.length - 1, Math.floor(random() * list.length))] as T;

/** "Rex", "Rex and Bo" or "Rex, Bo and Kit". */
export function nameList(names: readonly string[]): string {
	const last = names.at(-1) ?? "";
	return names.length < 2
		? last
		: `${names.slice(0, -1).join(", ")} and ${last}`;
}

export interface LogPet extends PetBattleStats {
	name: string;
}

export function expeditionLog(
	{
		pets,
		place,
		success,
		wild,
	}: {
		pets: readonly LogPet[];
		place: string;
		success: boolean;
		/** The pet they may meet. */
		wild: PetBattleStats & { species: number };
	},
	random: RandomSource
): string[] {
	const names = nameList(pets.map(({ name }) => name));
	const lines = [`${names} left for ${place}.`, oneOf(ON_THE_WAY, random)];
	if (random() * 100 < MEET_CHANCE) {
		const front = oneOf(pets, random);
		const met = petSpecies(wild.species)?.name ?? "pet";
		const who =
			random() < 0.5 ? `a wild ${met}` : `a ${met} of another expedition`;
		const { hits, winner } = petBattle([front, wild], random);
		const count = `${hits.length} ${hits.length === 1 ? "hit" : "hits"}`;
		lines.push(
			winner === 0
				? `They met ${who}. ${front.name} won the battle in ${count}.`
				: `They met ${who}. ${front.name} lost the battle after ${count}, and they went around.`
		);
	}
	lines.push(oneOf(success ? GOOD_ENDS : BAD_ENDS, random));
	return lines;
}
