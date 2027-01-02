// The travel log of an expedition (#3612). It is written once, when the pets
// leave. Since #6995 its owner can follow it: each line shows when its time has
// come, and the last one, which tells how it went, once they are back. What
// happens on the way is a story: the chance the player saw stays the chance, and
// no line before the last one says anything about the finds.
import { petBattle } from "./battle";
import type { PetBattleStats } from "./battle-bases";
import type { RandomSource } from "./genes";
import { petSpecies } from "./species";

/** What can happen on the way. `pet` is the name of one of the team. */
const ON_THE_WAY: readonly ((pet: string) => string)[] = [
	() => "They stopped for a snack behind a crate of Mann Co. supplies.",
	() => "They followed a trail of scrap metal and got a little lost.",
	() => "They hid from the rain under an old dispenser.",
	() => "They took a nap in the sun, then hurried to catch up.",
	() => "They crossed the bridge while nobody was looking.",
	(pet) => `${pet} sniffed out half a Sandvich and ate it on the spot.`,
	(pet) => `${pet} found a berry bush. Lunch is sorted.`,
	(pet) => `${pet} met a robot with an empty battery and let it sleep.`,
	() => "A robot asked them for the way. They pointed at the wrong door.",
	(pet) => `${pet} barked at a Sentry Gun until it turned around.`,
	(pet) => `${pet} rode on the back of a friendly Tank robot for a while.`,
	(pet) => `${pet} chased a pigeon over three rooftops.`,
	() => "They walked past a sleeping Sniper on the tips of their paws.",
	(pet) =>
		`${pet} dug a hole. There was nothing in it, but it was a good hole.`,
];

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

/** The hours that add another event to a trip; the shortest one has two. */
const HOURS_PER_EVENT = 4;
const FEWEST_EVENTS = 2;

const placeIn = (length: number, random: RandomSource): number =>
	Math.min(length - 1, Math.floor(random() * length));

const oneOf = <T>(list: readonly T[], random: RandomSource): T =>
	list[placeIn(list.length, random)] as T;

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

/** What happened on the way: more on a longer trip, and nothing twice. */
function eventsOf(
	pets: readonly LogPet[],
	hours: number,
	random: RandomSource
): string[] {
	const left = [...ON_THE_WAY];
	const count = FEWEST_EVENTS + Math.floor(hours / HOURS_PER_EVENT);
	return Array.from({ length: Math.min(count, left.length) }, () => {
		const [line] = left.splice(placeIn(left.length, random), 1);
		return line?.(oneOf(pets, random).name) ?? "";
	});
}

export function expeditionLog(
	{
		hours,
		pets,
		place,
		success,
		wild,
	}: {
		hours: number;
		pets: readonly LogPet[];
		place: string;
		success: boolean;
		/** The pet they may meet. */
		wild: PetBattleStats & { species: number };
	},
	random: RandomSource
): string[] {
	const names = nameList(pets.map(({ name }) => name));
	const events = eventsOf(pets, hours, random);
	if (random() * 100 < MEET_CHANCE) {
		const front = oneOf(pets, random);
		const met = petSpecies(wild.species)?.name ?? "pet";
		const who =
			random() < 0.5 ? `a wild ${met}` : `a ${met} of another expedition`;
		const { hits, winner } = petBattle([front, wild], random);
		const count = `${hits.length} ${hits.length === 1 ? "hit" : "hits"}`;
		events.splice(
			placeIn(events.length + 1, random),
			0,
			winner === 0
				? `They met ${who}. ${front.name} won the battle in ${count}.`
				: `They met ${who}. ${front.name} lost the battle after ${count}, and they went around.`
		);
	}
	return [
		`${names} left for ${place}.`,
		...events,
		oneOf(success ? GOOD_ENDS : BAD_ENDS, random),
	];
}

/**
 * The lines whose time has come at `now`, spread evenly from the moment they
 * left to the moment they are back. The last one comes with the pets.
 */
export function eventsSoFar(
	log: readonly string[],
	{ leftAt, returnsAt }: { leftAt: Date; returnsAt: Date },
	now: Date
): { at: string; text: string }[] {
	const from = leftAt.getTime();
	const step = (returnsAt.getTime() - from) / Math.max(1, log.length - 1);
	return log.flatMap((text, place) => {
		const last = place === log.length - 1;
		const at = last ? returnsAt : new Date(from + step * place);
		return at <= now ? [{ at: at.toISOString(), text }] : [];
	});
}
