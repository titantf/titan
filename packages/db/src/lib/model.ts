import type { Schema } from "mongoose";
import mongoose from "mongoose";

/**
 * Compile a model once. Safe under `bun --hot` / Next.js HMR where modules are
 * re-evaluated but the mongoose singleton (and its model registry) survives.
 *
 * @example
 * export const ThingModel = defineModel("Thing", thingSchema);
 */
export function defineModel<S extends Schema>(
	name: string,
	schema: S,
	collection?: string
) {
	const compile = () => mongoose.model(name, schema, collection);
	return (
		(mongoose.models[name] as ReturnType<typeof compile> | undefined) ??
		compile()
	);
}
