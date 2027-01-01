// titan-challenges: the lines everyone reads about finished campaign contracts, packs and
// their rewards (#5080). A team that finishes a step together used to fill the chat with the
// same lines once per player. Now they wait until no new one came for TOGETHER_QUIET seconds
// (TOGETHER_LONGEST at most), and the same line of several players is one line. Each player
// reads their own rewards at once (Together_AddReward).

#define TOGETHER_TICK 0.5
#define TOGETHER_QUIET 1.0
#define TOGETHER_LONGEST 3.0

static ArrayList s_hTogether;
static Handle s_hTogetherTimer;
static float s_fTogetherFirst;
static float s_fTogetherLast;

/** Queue a line about `client`; `method`, `quality` and `rare` are for a reward. */
void Together_Add(int client, TogetherKind kind, const char[] text, const char[] method = "", const char[] quality = "", bool rare = false)
{
	char who[TITAN_CHAT_NAME_BYTES];
	Objective_ChatName(client, who, sizeof(who));
	TogetherLine line;
	line.kind = kind;
	strcopy(line.text, sizeof(line.text), text);
	strcopy(line.method, sizeof(line.method), method);
	strcopy(line.quality, sizeof(line.quality), quality);
	line.rare = rare;
	strcopy(line.who, sizeof(line.who), who);
	s_fTogetherLast = GetEngineTime();
	if (s_hTogether == null)
	{
		s_hTogether = new ArrayList(sizeof(TogetherLine));
		s_fTogetherFirst = s_fTogetherLast;
		s_hTogetherTimer = CreateTimer(TOGETHER_TICK, Together_Timer, _, TIMER_REPEAT);
	}
	Together_Merge(s_hTogether, line, client);
}

/** A reward of `client`: their own line now, the line for the others with the queue. */
void Together_AddReward(int client, const char[] method, RewardLine line, const char[] text)
{
	char who[TITAN_CHAT_NAME_BYTES];
	Objective_ChatName(client, who, sizeof(who));
	int self[1];
	self[0] = client;
	Objective_PrintRewardTo(self, 1, who, "", method, line.quality, text);
	Together_Add(client, Together_Reward, text, method, line.quality, Together_IsRare(line.quality, line.many));
}

public Action Together_Timer(Handle timer)
{
	float now = GetEngineTime();
	if (now - s_fTogetherLast < TOGETHER_QUIET && now - s_fTogetherFirst < TOGETHER_LONGEST)
	{
		return Plugin_Continue;
	}
	s_hTogetherTimer = null;
	Together_Flush();
	return Plugin_Stop;
}

/** Show what waits now (also at the end of the map and of the plugin). */
void Together_Flush()
{
	delete s_hTogetherTimer;
	ArrayList lines = s_hTogether;
	s_hTogether = null;
	if (lines == null)
	{
		return;
	}
	int players = Together_Players(lines);
	TogetherLine line;
	for (int i = 0; i < lines.Length; i++)
	{
		lines.GetArray(i, line);
		if (Together_IsPublic(line, players))
		{
			Together_Print(line);
		}
	}
	if (players > 1)
	{
		LogMessage("Campaign lines of %d players told together (#5080): %d kinds of line", players, lines.Length);
	}
	delete lines;
}

static void Together_Print(TogetherLine line)
{
	char others[32];
	Together_Others(line.count, others, sizeof(others));
	int[] clients = new int[MaxClients];
	int total;
	for (int i = 1; i <= MaxClients; i++)
	{
		if (!Challenges_IsHuman(i))
		{
			continue;
		}
		if (line.kind == Together_Reward)
		{
			if (!line.by[i]) // who got it has read it already
			{
				clients[total++] = i;
			}
		}
		else if (line.by[i] || Challenges_Setting(i, "campaignNotifications"))
		{
			Titan_PrintNamed(i, "%s%s completed the campaign %s " ... TITAN_CONTRACT_NAME, line.who, others,
				line.kind == Together_Pack ? "pack" : "contract", line.text);
		}
	}
	if (total > 0)
	{
		Objective_PrintRewardTo(clients, total, line.who, others, line.method, line.quality, line.text);
	}
}
