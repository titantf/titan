// Game contract — items domain: pet stadiums (#3613). Every map in the rotation
// has one, and the pets of a guild or of a player hold it. pets_tf2 reads who
// holds the stadium of its map a short time after the map starts and says it in
// chat; everything else happens on the website (`GET /pets/stadium`).
// After changing this file run `bun run game:gen-sp` and `bun run game:gen-docs`.
import { z } from "zod";

import { MapName } from "./maps";

/** `GET /pets/stadium?map=`: who holds the stadium of a map. */
export const PetStadiumResponse = z.object({
	/** The guild with its tag, or the player; empty: nobody holds it. */
	holder: z.string(),
	/** The first pet in it, by name or species; empty: none. */
	lead: z.string(),
	/** The map as players read it. */
	name: z.string(),
	/** The pets in it. */
	pets: z.number().int(),
	/** False: this map has no stadium. */
	stadium: z.boolean(),
});
export type PetStadiumResponse = z.infer<typeof PetStadiumResponse>;

export const PetStadiumQuery = z.object({ map: MapName });
