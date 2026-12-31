import { serverAhead } from "@/lib/server-clock";

/**
 * The date by titan.tf's clock, for what the server decides by its own: which
 * day it is, or whether a time it set has passed. Right on a PC whose clock is
 * not.
 */
export const serverDate = (): Date => new Date(Date.now() + serverAhead());
