// Staff email addresses (new, no legacy table). One row per admin or owner
// with a handle@titan.tf address that Cloudflare Email Routing forwards to an
// inbox of their own (apps/server/src/services/admin/email). Cloudflare holds
// the live state (the routing rule, the destination address and whether it is
// verified); this row is what hype asked for and which rule is hype's.
import type { InferSchemaType } from "mongoose";
import { Schema } from "mongoose";

import { defineModel } from "../lib/model";

const { ObjectId } = Schema.Types;

/**
 * `hype`: hype created the Cloudflare rule. `imported`: the rule was set up
 * by hand in Cloudflare and an owner linked it to this staff member; hype
 * edits it but only an owner may delete it.
 */
export const STAFF_EMAIL_ORIGINS = ["hype", "imported"] as const;

const staffEmailAliasSchema = new Schema(
	{
		/** Inbox the mail goes to, lower case. */
		destination: { required: true, type: String },
		/** Lower-case local part: the address is `${handle}@${domain}`. */
		handle: { required: true, type: String, unique: true },
		origin: { enum: STAFF_EMAIL_ORIGINS, required: true, type: String },
		/** Cloudflare routing rule id; null until the destination is verified. */
		ruleId: { default: null, type: String },
		/** Who asked last (the member or an owner). */
		updatedBy: { ref: "User", type: ObjectId },
		userId: { ref: "User", required: true, type: ObjectId, unique: true },
	},
	{ collection: "staff_email_aliases", timestamps: true }
);

export const StaffEmailAliasModel = defineModel(
	"StaffEmailAlias",
	staffEmailAliasSchema
);
export type StaffEmailAlias = InferSchemaType<typeof staffEmailAliasSchema>;
