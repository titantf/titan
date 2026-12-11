// Where the trading board's API lives, and the one read that tells a client
// whether the board is switched on. The board's routes answer 404 FEATURE_OFF
// while the server holds it off (TF2_TRADING_API_ENABLED), so a screen asks
// this first and shows the Outpost only when it is on.

import { z } from "zod";

/** Where the server mounts the board's routes. */
export const TF2_TRADING_API_PATH = "/api/tf2/trading";

/** The public on or off read; it answers also while the board is off. */
export const TF2_TRADING_STATUS_PATH = "/api/tf2/trading-status";

export const tradingStatusSchema = z.object({ enabled: z.boolean() });
export type TradingStatus = z.infer<typeof tradingStatusSchema>;
