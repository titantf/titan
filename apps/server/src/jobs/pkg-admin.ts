// Work package: admin — extra scheduled jobs owned by this package (append here).
//
// Staff role expiry is handled by the core `core-expire-role-grants` job:
// staff roles live in RoleGrant (see services/admin/staff.ts), so there is a
// single expiry job.
import type { Job } from "./types";

export const adminJobs: Job[] = [];
