// The app's single session gate (see session-gate.ts). Platform-free.
import { createSessionGate } from "./session-gate";

export const sessionGate = createSessionGate();
