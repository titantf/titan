// Domain contract: presentation-gamemodes, owned by the presentation-gamemodes domain (ARCHITECTURE.md §15.2).
//
// HUD, Titan+ customisation, cosmetics and game modes (§12, §13, §16 rows
// 1–12, 101, 165–182, 211–212, 233, I6–I8, I11):
// - `cosmetics.set` (skins per class, body colour, respawn effect) and
//   `plus.set` (tag, tag colour, custom trail, target HUD colour, lost trails)
//   are per-key last-write-wins against `GameCosmetics.updatedAt` /
//   `Profile.plusUpdatedAt` (the website writes the same stamps, §9.3 item 9);
//   values are allow-listed here (legacy menus) and Titan+ entries need an
//   active `Profile.plusUntil`;
// - `plus.lostTrails.copy` copies another present player's lost trails;
// - `dodgeball.kill` (server-side Elo, K=16, killer ×3, clamped 0..5000,
//   season high) and `dodgeball.speed` (personal best `$max`, ≤ 3 000 mph);
// - `mvm.wave` / `mvm.mission.complete` ingest Novus MvM stats
//   (`NovusSession` / `NovusWave` / `NovusMissionCompletion`); a finished
//   mission gets stars, a credit grade and bonus XP (mvm-rating.ts, #1483),
//   and `GET /mvm/star-times` tells its star times before it starts;
// - `seasonal.boss.defeated` (server-scoped, class value): boss XP for every
//   present participant through the reward kernel (legacy 300 XP);
// - Defeat the 7 Legends: counter `legend:<legendId>` (damage on a legend's
//   shared pool), `legend.wave.lost` (heals 2%) and `legend.killed` (the
//   robot's health left, final blow), plus the `GET /legends` game read;
// - XP reasons `pageCollected`, `escaped`, `tribute` (SF2 / Rick May glue,
//   sent with `TitanEconomy_AwardXP`, base milli-XP);
// - snapshot sections `cosmetics`, `plus`, `dodgeball`; server sections
//   `dodgeball` (world record) and `seasonal` (holiday calendar).
//
// After changing this file run `bun run game:gen-sp` and `bun run game:gen-docs`.
//
// One module per feature under ./presentation-gamemodes. Their `define*` calls
// fill the catalogue in import order, so the side-effect imports below pin the
// order of sections and events (Biome never reorders side-effect imports).
import "./presentation-gamemodes/cosmetics";
import "./presentation-gamemodes/plus";
import "./presentation-gamemodes/dodgeball";
import "./presentation-gamemodes/mvm";
import "./presentation-gamemodes/mvm-challenges";
import "./presentation-gamemodes/seasonal";
import "./presentation-gamemodes/legends";
import "./presentation-gamemodes/legends-loot";

/** Domain key. */
export const presentationGamemodesDomain = "presentation-gamemodes" as const;

export * from "./presentation-gamemodes/cosmetic-options";
export * from "./presentation-gamemodes/cosmetics";
export * from "./presentation-gamemodes/dodgeball";
export * from "./presentation-gamemodes/legends";
export * from "./presentation-gamemodes/legends-loot";
export * from "./presentation-gamemodes/lost-trail-options";
export * from "./presentation-gamemodes/mvm";
export * from "./presentation-gamemodes/mvm-challenges";
export { WAVE30_ADVENTURES } from "./presentation-gamemodes/mvm-challenges-30wave";
export * from "./presentation-gamemodes/mvm-rating";
export * from "./presentation-gamemodes/mvm-star-times";
export * from "./presentation-gamemodes/plus";
export * from "./presentation-gamemodes/seasonal";
export * from "./presentation-gamemodes/unusual-lists";
