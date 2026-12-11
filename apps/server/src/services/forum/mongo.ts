// mongoose is a dependency of @hype/db (not of the server app): take the
// runtime helpers and types from the instance it re-exports.
import { mongoose } from "@hype/db";

export const { Types } = mongoose;
export type ObjectId = mongoose.Types.ObjectId;
export type ClientSession = mongoose.ClientSession;
