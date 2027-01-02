// What the stadium routes answer (#3613). Types only: the zod schemas are in
// ./stadiums-schemas, so the browser does not load them.
import type { GuildLandOwner } from "../farm-guild-land";
import type { PlayerRef } from "../stats";
import type { FamilyPet } from "./breeding-api";

/** One of the two is set: a guild, or a player on their own. */
export interface StadiumHolder {
	guild: GuildLandOwner | null;
	player: PlayerRef | null;
}

export interface StadiumRow {
	/** The file of the map our servers play now, for its picture. */
	file: string;
	heldSince: string | null;
	/** Null: nobody holds it. */
	holder: StadiumHolder | null;
	/** The first pet in it. */
	lead: FamilyPet | null;
	/** Names the map, without its version. */
	map: string;
	name: string;
	/** The pets in it. */
	pets: number;
	/** Players on this map on our servers now. */
	playing: number;
	protectedUntil: string | null;
	/** True for a stadium of the day: its pets earn double today. */
	today: boolean;
}

export interface StadiumGuildRank {
	guild: GuildLandOwner;
	/** Stadiums it holds now. */
	held: number;
	/** Hours it held stadiums in the last 30 days, all of them added up. */
	hours: number;
}

export interface StadiumsResponse {
	guilds: StadiumGuildRank[];
	/** The map the player is on now; null when signed out or not in a game. */
	here: string | null;
	/** Stadiums held by the player or by their guild. */
	mine: StadiumRow[];
	now: string;
	page: number;
	pages: number;
	rows: StadiumRow[];
	/** Credits the player's pets earned today, in cents. */
	todayCents: number;
	total: number;
}

export interface StadiumPet {
	food: number;
	/** When it comes home by itself. */
	homeAt: string;
	/** True for the player's own. */
	mine: boolean;
	pet: FamilyPet;
	placedAt: string;
	player: PlayerRef | null;
	/** Its Attack, Defence and Health together, as strong as it is with this food. */
	power: number;
}

export interface StadiumReign {
	from: string;
	/** Its name then, for a guild that is gone. */
	guildName: string;
	holder: StadiumHolder;
	/** Null: it still holds the place. */
	to: string | null;
}

export interface StadiumFightRound {
	/** Names of the two pets. */
	challenger: string;
	defender: string;
	healthLeft: number;
	won: boolean;
}

export interface StadiumFight {
	at: string;
	challenger: PlayerRef | null;
	rounds: StadiumFightRound[];
	won: boolean;
}

/** What the signed-in player can do here. */
export interface StadiumYou {
	/** They lost this stadium and can come back then. */
	barredUntil: string | null;
	/** They are on this map on a Titan server now. */
	here: boolean;
	/** True when they are in a guild: it is the guild that holds a stadium. */
	inGuild: boolean;
	/** They or their guild hold it. */
	own: boolean;
	todayCents: number;
}

export interface StadiumDetail extends StadiumRow {
	battles: StadiumFight[];
	defenders: StadiumPet[];
	history: StadiumReign[];
	/** A Titan server has the map in its rotation: only then can it be taken. */
	inRotation: boolean;
	now: string;
	/** Null when signed out. */
	you: StadiumYou | null;
}

export interface StadiumPetRequest {
	petId: string;
}

export interface StadiumChallengeRequest {
	/** In the order they fight. */
	petIds: string[];
}

export interface StadiumChallengeResponse {
	fight: StadiumFight;
	stadium: StadiumDetail;
}
