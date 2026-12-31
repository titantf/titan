// What each Mann vs Machine map calls its spawn points, made by
// tools/tf-assets/mvm_names.py. A big list: a website page loads it when it is
// needed, so ./place-checks takes it as an argument.
import spawns from "./map-spawns.json";

/** A map's spawn points by name, with spaces between. */
export const MAP_SPAWNS: Readonly<Record<string, string>> = spawns;
