import type { mongoose } from "@hype/db";

/** Mongo ObjectId (type only; mongoose is a dependency of @hype/db, not of the server). */
export type ObjectId = mongoose.Types.ObjectId;
/** Mongo client session (type only). */
export type Session = mongoose.ClientSession;
