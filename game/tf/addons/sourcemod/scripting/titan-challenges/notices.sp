// titan-challenges: server notices (legacy Client_CheckChallenge announcements,
// T_ChallengeRewards / T_CheckChallengeSet / T_ChallengeSetRewards messages).
// The server completed the challenge and granted the rewards; this only tells
// the players.
//
// notice `challenges.completed`:
//   { userChallengeId, name, setName, rewards[{label, quality}], set: { name, rewards[] } | null }

static void Notices_PrintRewards(int client, JSONObject data, const char[] key, const char[] method)
{
	if (!data.HasKey(key))
	{
		return;
	}
	JSONArray rewards = view_as<JSONArray>(data.Get(key));
	char label[128], quality[32];
	for (int i = 0; rewards != null && i < rewards.Length; i++)
	{
		JSONObject reward = view_as<JSONObject>(rewards.Get(i));
		if (reward == null)
		{
			continue;
		}
		reward.GetString("label", label, sizeof(label));
		reward.GetString("quality", quality, sizeof(quality));
		Objective_PrintRewardAll(client, method, quality, label);
		delete reward;
	}
	delete rewards;
}

void Notices_OnChallengeCompleted(int client, JSONObject data)
{
	if (!Challenges_IsHuman(client) || data == null)
	{
		return;
	}
	char name[128], setName[128], who[MAX_NAME_LENGTH + 16];
	data.GetString("name", name, sizeof(name));
	data.GetString("setName", setName, sizeof(setName));
	TitanAPI_SanitizeRemoteText(name, sizeof(name));
	TitanAPI_SanitizeRemoteText(setName, sizeof(setName));
	Objective_ChatName(client, who, sizeof(who));

	EmitSoundToClient(client, SND_CHALLENGE_COMPLETE);
	PrintToChatAll("%s completed '%s' challenge from the '%s' challenge pack", who, name, setName);
	Notices_PrintRewards(client, data, "rewards", "earned from a challenge");

	if (data.HasKey("set") && !data.IsNull("set"))
	{
		JSONObject set = view_as<JSONObject>(data.Get("set"));
		if (set != null)
		{
			char pack[128];
			set.GetString("name", pack, sizeof(pack));
			TitanAPI_SanitizeRemoteText(pack, sizeof(pack));
			PrintToChatAll("%s completed '%s' challenge pack", who, pack);
			Notices_PrintRewards(client, set, "rewards", "earned from a challenge set bonus");
			delete set;
		}
	}

	// The completed challenge leaves the list: drop it locally until the section refetch.
	char id[32];
	data.GetString("userChallengeId", id, sizeof(id));
	ChallengeSlot slot;
	int pos = Cache_Find(client, id, slot);
	if (pos != -1)
	{
		g_hSlots[client].Erase(pos);
	}
	TitanAPI_RefreshPlayer(client, "challenges");
}
