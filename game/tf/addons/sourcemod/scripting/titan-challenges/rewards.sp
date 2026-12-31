// titan-challenges: the reward lines of completed challenges in chat, right
// after the server confirmed them. Challenges finished together share one
// line: REWARDS_SOON covers one answer of the server, REWARDS_WAIT the other
// goals of this player that still wait for theirs (#1516). together.sp tells the
// other players.

#define REWARDS_SOON 0.1
#define REWARDS_WAIT 3.0

static ArrayList s_hLines[MAXPLAYERS + 1];
static Handle s_hTimer[MAXPLAYERS + 1];

/** Queue the rewards of `data[key]` (notice `challenges.completed`) for `client`. */
void Rewards_Add(int client, JSONObject data, const char[] key, bool setBonus)
{
	if (!data.HasKey(key))
	{
		return;
	}
	JSONArray rewards = view_as<JSONArray>(data.Get(key));
	for (int i = 0; rewards != null && i < rewards.Length; i++)
	{
		JSONObject reward = view_as<JSONObject>(rewards.Get(i));
		if (reward == null)
		{
			continue;
		}
		RewardLine line;
		reward.GetString("label", line.label, sizeof(line.label));
		reward.GetString("quality", line.quality, sizeof(line.quality));
		if (reward.HasKey("itemId") && !reward.IsNull("itemId") && reward.HasKey("many"))
		{
			reward.GetString("itemId", line.itemId, sizeof(line.itemId));
			reward.GetString("many", line.many, sizeof(line.many));
			line.quantity = reward.GetInt("quantity");
		}
		line.payouts = 1;
		line.setBonus = setBonus;
		delete reward;
		TitanAPI_SanitizeRemoteText(line.label, sizeof(line.label));
		TitanAPI_SanitizeRemoteText(line.many, sizeof(line.many));
		if (s_hLines[client] == null)
		{
			s_hLines[client] = new ArrayList(sizeof(RewardLine));
		}
		Rewards_Merge(s_hLines[client], line);
	}
	delete rewards;
	if (s_hLines[client] == null)
	{
		return;
	}
	bool last = Titan_GoalsWaiting(client) == 0;
	if (last)
	{
		delete s_hTimer[client]; // nothing more to share the line with
	}
	if (s_hTimer[client] == null)
	{
		s_hTimer[client] = CreateTimer(last ? REWARDS_SOON : REWARDS_WAIT, Rewards_Timer, client);
	}
}

/** Show what waits for `client` now (also before they leave: the lines are for everyone). */
void Rewards_Flush(int client)
{
	delete s_hTimer[client];
	ArrayList lines = s_hLines[client];
	s_hLines[client] = null;
	if (lines == null)
	{
		return;
	}
	RewardLine line;
	char method[64], text[160], number[16];
	for (int i = 0; i < lines.Length && IsClientInGame(client); i++)
	{
		lines.GetArray(i, line);
		strcopy(method, sizeof(method), line.setBonus ? "earned from a campaign contract set bonus" : "earned from a campaign contract");
		strcopy(text, sizeof(text), line.label);
		if (line.payouts > 1)
		{
			Format(method, sizeof(method), "earned from %d %s", line.payouts, line.setBonus ? "campaign contract set bonuses" : "campaign contracts");
			Objective_Number(line.quantity, number, sizeof(number));
			Format(text, sizeof(text), "%s %s", number, line.many);
		}
		Together_AddReward(client, method, line, text);
		LogMessage("Reward shown: %s: %s", method, text);
	}
	delete lines;
}

// One timer per client slot; Rewards_Flush on disconnect stops it before the slot is used again.
public Action Rewards_Timer(Handle timer, int client)
{
	s_hTimer[client] = null;
	Rewards_Flush(client);
	return Plugin_Stop;
}
