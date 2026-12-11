// Shared pieces of the foundation suites (protocol.test.ts,
// protocol-snapshot.test.ts): the players, the rev format, the section map of
// a snapshot and a player's credits.
import { ProfileModel } from "@hype/db";

export const A = "76561198000004321";
export const B = "76561198000000001";
export const C = "76561198000000002";

export const REV_RE = /^\d{16}$/u;

export type Sections = Record<string, Record<string, unknown> | undefined>;

export const credits = async (steamId: string) =>
	(await ProfileModel.findOne({ steamId }).lean())?.credits ?? 0;
