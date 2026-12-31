// titan-economy: who reached a new level, in chat (#5080). The player reads their own line at
// once. The others read it LEVELS_WAIT seconds later: when a whole team levels up at the end of
// a wave, that is one line and not one per player. "Items" in !settings turns all of it off.

#define LEVELS_WAIT 1.5

static ArrayList s_hLevels;
static Handle s_hLevelsTimer;

void Levels_Tell(int client, const char[] text)
{
	Display_ItemMessage(client, text);
	char who[TITAN_CHAT_NAME_BYTES];
	TitanChat_StyledName(client, who, sizeof(who));
	LevelLine line;
	line.client = client;
	strcopy(line.who, sizeof(line.who), who);
	strcopy(line.text, sizeof(line.text), text);
	if (s_hLevels == null)
	{
		s_hLevels = new ArrayList(sizeof(LevelLine));
		s_hLevelsTimer = CreateTimer(LEVELS_WAIT, Levels_Timer);
	}
	Levels_Put(s_hLevels, line);
}

public Action Levels_Timer(Handle timer)
{
	s_hLevelsTimer = null;
	Levels_Flush();
	return Plugin_Stop;
}

/** Tell what waits now (also at the end of the map and of the plugin). */
void Levels_Flush()
{
	delete s_hLevelsTimer;
	ArrayList lines = s_hLevels;
	s_hLevels = null;
	if (lines == null)
	{
		return;
	}
	bool together = lines.Length > LEVELS_NAMED;
	LevelLine line;
	for (int n = 0; n < (together ? 1 : lines.Length); n++)
	{
		lines.GetArray(n, line);
		for (int i = 1; i <= MaxClients; i++)
		{
			if (!Economy_IsHuman(i) || !g_bItemNotify[i])
			{
				continue;
			}
			if (together)
			{
				Titan_PrintNamed(i, "\x01%s and %d other players have reached a new level", line.who, lines.Length - 1);
			}
			else if (i != line.client)
			{
				Titan_PrintLine(i, "\x01", line.text);
			}
		}
	}
	if (together)
	{
		LogMessage("Level-ups of %d players told in one line (#5080)", lines.Length);
	}
	delete lines;
}
