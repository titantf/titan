// Side-effect import for suites that test player jobs in game: the feature is
// held off by default (PLAYER_JOBS_COMMUNITY_ENABLED, lib/feature-gate.ts;
// security/feature-gates.test.ts pins the default). Import it FIRST, before
// anything that loads the server env.
import { setTestEnv } from "../../testing/test-env";

setTestEnv({ PLAYER_JOBS_COMMUNITY_ENABLED: "true" });
