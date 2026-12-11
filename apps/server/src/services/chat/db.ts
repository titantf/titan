// mongoose is a dependency of @hype/db only; reach it through that package.
import { mongoose } from "@hype/db";

export const { ObjectId } = mongoose.Types;
export type ObjectId = mongoose.Types.ObjectId;
export type QueryFilter<T> = mongoose.QueryFilter<T>;
