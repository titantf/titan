// The query of a TF2 route that reads none: any key is refused (400), so a
// client cannot send a field the route would silently ignore.

import { z } from "zod";

export const noQuerySchema = z.strictObject({});
