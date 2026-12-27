// A party (titantf/titan#2202): players who go to a server together. One
// document holds its members, so the site, the server queue, "Challenge now"
// and party contracts read one list (apps/server/src/services/servers/party).
import { type InferSchemaType, Schema } from "mongoose";

import { defineModel } from "../lib/model";

const { ObjectId } = Schema.Types;

const PARTY_JOIN_MODES = ["open", "ask", "invite"] as const;

const person = {
	steamId: { required: true, type: String },
	userId: { ref: "User", required: true, type: ObjectId },
};

const partySchema = new Schema(
	{
		/** Opens the party to whoever has it: the invite link. */
		code: { required: true, type: String },
		createdAt: { required: true, type: Date },
		/** Set anew with every sign of a member; the database clears it then. */
		expiresAt: { required: true, type: Date },
		invites: [
			new Schema(
				{
					...person,
					byId: { ref: "User", required: true, type: ObjectId },
					sentAt: { required: true, type: Date },
				},
				{ _id: false }
			),
		],
		joinMode: { default: "open", enum: PARTY_JOIN_MODES, type: String },
		leaderId: { ref: "User", required: true, type: ObjectId },
		/** SteamID64 of `leaderId`: the game reads it. */
		leaderSteamId: { required: true, type: String },
		/** Who came first first. */
		members: [
			new Schema(
				{
					...person,
					/** The time of the newest line of the chat they have seen. */
					chatReadAt: Date,
					joinedAt: { required: true, type: Date },
					/** When they pressed Ready; null while they are not. */
					readyAt: { default: null, type: Date },
					/** Last sign of an open page, or of joining or leaving a server. */
					seenAt: { required: true, type: Date },
				},
				{ _id: false }
			),
		],
		/** Removed by the leader: they come back only when invited again. */
		removed: [{ ref: "User", type: ObjectId }],
		/** Who asked to join and waits for the leader's answer. */
		requests: [
			new Schema(
				{ ...person, sentAt: { required: true, type: Date } },
				{ _id: false }
			),
		],
		/** Most members, where `target` alone does not say it: a contract. */
		size: { default: null, type: Number },
		/** What they play: an `interestedKey`; null until the leader picks. */
		target: { default: null, type: String },
		/** The name of `target`. */
		title: { default: "", type: String },
	},
	{ collection: "parties", timestamps: false }
);
partySchema.index({ code: 1 }, { unique: true });
// One party per player.
partySchema.index({ "members.userId": 1 }, { unique: true });
partySchema.index({ "invites.userId": 1 });
partySchema.index({ "requests.userId": 1 });
partySchema.index({ "members.steamId": 1 });
partySchema.index({ joinMode: 1, "members.seenAt": -1 });
partySchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const PartyModel = defineModel("Party", partySchema);
export type Party = InferSchemaType<typeof partySchema>;
