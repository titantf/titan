// Two staff members with the same row open (titantf/titan#5426): the editor
// sends back the version it was opened with, and the server refuses the save
// when somebody changed the row since.
import { isoDateTimeSchema } from "./dates";

/**
 * The `version` of the row the editor was opened with, null for a row that has
 * none yet. Left out, the save goes through whatever happened since.
 */
export const editVersionSchema = isoDateTimeSchema.nullable().optional();
