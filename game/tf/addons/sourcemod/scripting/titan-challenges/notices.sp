// titan-challenges: server notices (legacy Client_CheckChallenge announcements,
// T_ChallengeRewards / T_CheckChallengeSet / T_ChallengeSetRewards messages).
// The server completed the challenge and granted the rewards; this only tells
// the players. They heard the sound when they reached the goal (#1516,
// titan/common/complete.inc), so it only plays here when that did not happen.
//
// notice `challenges.completed`:
//   { userChallengeId, name, rewards[{label, quality, itemId?, many?, quantity?}],
//     set: { name, rewards[] } | null,
//     limited?: { limit, resetsAt, span: "day" | "week" } } (it paid nothing, #219)
// The reward lines are in rewards.sp, the lines for everyone in together.sp, the limit in reward_limit.sp.

void Notices_OnChallengeCompleted(int client, JSONObject data)
{
	if (!Challenges_IsHuman(client) || data == null)
	{
		return;
	}
	char name[128];
	data.GetString("name", name, sizeof(name));
	TitanAPI_SanitizeRemoteText(name, sizeof(name));

	char id[32];
	data.GetString("userChallengeId", id, sizeof(id));
	if (!Titan_GoalConfirmed(client, id))
	{
		EmitSoundToClient(client, SND_CHALLENGE_COMPLETE);
	}
	ChallengeSlot slot;
	int pos = Cache_Find(client, id, slot);
	bool first = pos != -1 && slot.firstStep > 0;
	// A new player's First steps (#2089): the small steps are for them alone, everyone hears of the whole pack.
	if (!first)
	{
		Together_Add(client, Together_Contract, name);
	}
	else
	{
		char who[TITAN_CHAT_NAME_BYTES];
		Objective_ChatName(client, who, sizeof(who));
		Titan_PrintNamed(client, "%s completed the campaign contract " ... TITAN_CONTRACT_NAME, who, name);
		First_OnCompleted(client, data);
	}
	Rewards_Add(client, data, "rewards", false);
	RewardLimit_Tell(client, data);

	if (data.HasKey("set") && !data.IsNull("set"))
	{
		JSONObject set = view_as<JSONObject>(data.Get("set"));
		if (set != null)
		{
			char pack[128];
			set.GetString("name", pack, sizeof(pack));
			TitanAPI_SanitizeRemoteText(pack, sizeof(pack));
			Together_Add(client, Together_Pack, pack);
			Rewards_Add(client, set, "rewards", true);
			delete set;
		}
	}

	// The completed challenge leaves the list: drop it locally until the section refetch.
	if (pos != -1)
	{
		g_hSlots[client].Erase(pos);
		Codes_Erase(g_hCodes[client], pos);
	}
	TitanAPI_RefreshPlayer(client, "challenges");
}
