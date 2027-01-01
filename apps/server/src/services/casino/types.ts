import type { Giveaway, mongoose } from "@hype/db";

/** Mongo ObjectId (type only; mongoose is a dependency of @hype/db, not of the server). */
export type ObjectId = mongoose.Types.ObjectId;
/** Mongo client session (type only). */
export type Session = mongoose.ClientSession;

/** A giveaway as a lean read returns it. */
export type GiveawayDoc = Giveaway & { _id: ObjectId };
