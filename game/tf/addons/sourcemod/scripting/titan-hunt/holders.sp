// titan-hunt: who holds cards of the running hunt, as the website says it twice
// a minute, and what they hear (#6859). Empty while no card drops.

#define HOLDERS_MAX 9
#define HOLDERS_ID_LEN 32

static char s_Ids[HOLDERS_MAX][HOLDERS_ID_LEN];
static int s_Cards[HOLDERS_MAX];
static int s_Count;
static int s_Seconds;              // how long a card lies on the ground
static bool s_Told[MAXPLAYERS + 1];

void Holders_Clear()
{
	s_Count = 0;
	s_Seconds = 0;
}

void Holders_ResetClient(int client)
{
	s_Told[client] = false;
}

/** Anybody at all? Before every look at a player, so that a hunt without drops costs nothing. */
bool Holders_Any()
{
	return s_Count > 0;
}

/** The place of this player in the list, -1 when they hold none. */
static int Holders_Find(int client)
{
	char id[HOLDERS_ID_LEN];
	if (s_Count == 0 || IsFakeClient(client) || !GetClientAuthId(client, AuthId_SteamID64, id, sizeof(id)))
	{
		return -1;
	}
	for (int i = 0; i < s_Count; i++)
	{
		if (StrEqual(s_Ids[i], id))
		{
			return i;
		}
	}
	return -1;
}

bool Holders_Has(int client)
{
	return Holders_Find(client) != -1;
}

/** They just took a card here: it counts before the website says so. */
void Holders_Add(int client)
{
	int at = Holders_Find(client);
	if (at != -1)
	{
		s_Cards[at]++;
		return;
	}
	if (s_Seconds > 0 && s_Count < HOLDERS_MAX
		&& GetClientAuthId(client, AuthId_SteamID64, s_Ids[s_Count], HOLDERS_ID_LEN))
	{
		s_Cards[s_Count++] = 1;
	}
}

/** `drops` of the website's answer; null while no card drops. */
void Holders_Read(JSONObject drops)
{
	Holders_Clear();
	if (drops == null)
	{
		return;
	}
	s_Seconds = drops.GetInt("seconds");
	JSONArray list = view_as<JSONArray>(drops.Get("holders"));
	int count = list.Length;
	for (int i = 0; i < count && s_Count < HOLDERS_MAX; i++)
	{
		JSONObject holder = view_as<JSONObject>(list.Get(i));
		holder.GetString("steamId", s_Ids[s_Count], HOLDERS_ID_LEN);
		s_Cards[s_Count++] = holder.GetInt("cards");
		delete holder;
	}
	delete list;
	Holders_Tell();
}

/** Every holder hears once after joining that their cards drop. */
static void Holders_Tell()
{
	char mode[64];
	if (s_Count == 0 || !Prop_ModeOk(mode, sizeof(mode)))
	{
		return;
	}
	for (int client = 1; client <= MaxClients; client++)
	{
		if (s_Told[client] || !IsClientInGame(client) || GetClientTeam(client) < 2)
		{
			continue;
		}
		int at = Holders_Find(client);
		if (at == -1)
		{
			continue;
		}
		s_Told[client] = true;
		char time[24];
		Drop_Words(s_Seconds, time, sizeof(time));
		Titan_PrintPlain(client, "You hold %s%d Hunt Card%s%s. When you die, %s and any player can take %s for %s.", TITAN_COLOR_GOLD, s_Cards[at],
			s_Cards[at] == 1 ? "" : "s", TITAN_COLOR_DEFAULT, s_Cards[at] == 1 ? "it drops" : "they drop", s_Cards[at] == 1 ? "it" : "them", time);
	}
}
