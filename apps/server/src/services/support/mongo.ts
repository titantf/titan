// mongoose types/helpers via @hype/db (apps/server does not depend on mongoose directly).
import { mongoose } from "@hype/db";

export type ObjectIdType = mongoose.Types.ObjectId;
export type ClientSession = mongoose.ClientSession;
export const { ObjectId } = mongoose.Types;
export const isValidObjectId = (value: unknown): boolean =>
	mongoose.isValidObjectId(value);
