// Entry of `@hype/game-contract/envelope` (and of the package barrel): the
// wire format of /api/game/v1 (ARCHITECTURE.md §5, §7).
// - ./envelope/server-trust: capability classes, trust tiers, default
//   capabilities and value-flow budgets;
// - ./envelope/statuses: per-event statuses and error codes;
// - ./envelope/limits: every numeric limit;
// - ./envelope/payload-storage: what MongoDB can store as a payload;
// - ./envelope/batch-request, ./envelope/batch-response: `POST /events:batch`;
// - ./envelope/plugin-sync: flat values and tuning the plugin syncs;
// - ./envelope/read-responses: snapshot, ping and bootstrap.
// `players:revs` and `GET /rcon` (long-poll reads): ./long-poll.ts.
export * from "./envelope/batch-request";
export * from "./envelope/batch-response";
export * from "./envelope/limits";
export * from "./envelope/payload-storage";
export {
	type ApiTuning,
	ApiTuningSchema,
	DEFAULT_TUNING,
	FlatValues,
} from "./envelope/plugin-sync";
export * from "./envelope/read-responses";
export * from "./envelope/server-trust";
export * from "./envelope/statuses";
