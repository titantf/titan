// Mongoose types re-derived from the `@hype/db` mongoose instance (the server
// app does not depend on `mongoose` directly).
import type { mongoose } from "@hype/db";

export type ObjectIdT = InstanceType<typeof mongoose.Types.ObjectId>;
export type Session = Awaited<ReturnType<typeof mongoose.startSession>>;
