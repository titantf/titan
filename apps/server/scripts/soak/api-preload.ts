// `bun --preload` of the API child: the shared virtual clock (./clock.ts).
import { installClockFromEnv } from "./clock";

installClockFromEnv();
