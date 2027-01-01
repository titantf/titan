// titan-merchants: what they say. A bubble over his head that only players who
// are near and see him get, one line at a time. Nothing of it goes to chat.

#define TALK_ANNOTATION 0x7A00      // + merchant; clear of the other plugins' annotation ids
#define TALK_WATCH_SECONDS 0.5
#define TALK_RANGE 600.0
#define TALK_NEAR 250.0
#define TALK_HEAD 122.0             // over his name (sign.sp)
#define TALK_SECONDS 6.0
#define TALK_PAUSE_SECONDS 4.0
#define TALK_HOVER_SECONDS 40.0
#define TALK_IDLE_SECONDS 40.0      // and this much later when nobody near looks at him

static Handle s_Watch;
static int s_Last[MERCHANT_COUNT][Say_Count]; // the line of each kind he said last, + 1

/** Look who is near while a merchant stands on the map; stops with the last one. */
void Talk_Watch()
{
	if (s_Watch == null)
	{
		s_Watch = CreateTimer(TALK_WATCH_SECONDS, Timer_Watch, _, TIMER_REPEAT);
	}
}

public Action Timer_Watch(Handle timer)
{
	if (!Spawn_AnyOut())
	{
		s_Watch = null;
		return Plugin_Stop;
	}
	float now = GetGameTime();
	for (int who = 0; who < MERCHANT_COUNT; who++)
	{
		if (g_Merchant[who].out && Spawn_Stands(who, now))
		{
			Sign_Watch(who);
			Look_Pick(who);
			Talk_Look(who, now);
		}
	}
	return Plugin_Continue;
}

/** A player who is new here gets a hint and his name; one who only looks or stands there, a line now and then. */
static void Talk_Look(int who, float now)
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!Merchants_IsPlayer(client) || TitanAfk_Is(client) || Titan_IsHidden(client)) // his bubble would give a Spy away
		{
			continue;
		}
		float feet[3];
		GetClientAbsOrigin(client, feet);
		if (GetVectorDistance(feet, g_Merchant[who].at) > TALK_NEAR || !Merchants_Sees(client, who))
		{
			continue;
		}
		if (!(g_Met[client] & (1 << who)))
		{
			g_Met[client] |= 1 << who;
			Titan_PrintHint(client, "%s: %s\nLook at him and call for a Medic (E) or press your use key", g_sMerchantName[who], g_sMerchantSign[who]);
			Talk_Ambient(who, Say_PlayerNear, client);
			g_Merchant[who].hoverAt = now + TALK_HOVER_SECONDS;
			continue;
		}
		if (now >= g_Merchant[who].hoverAt + (Talk_LooksAt(client, who) ? 0.0 : TALK_IDLE_SECONDS))
		{
			g_Merchant[who].hoverAt = now + TALK_HOVER_SECONDS;
			Talk_Ambient(who, Say_Hover, client);
		}
	}
}

/** Near him and looking at him, without a wall between. */
bool Talk_LooksAt(int client, int who)
{
	float feet[3], angles[3];
	GetClientAbsOrigin(client, feet);
	GetClientEyeAngles(client, angles);
	return Merchants_Aims(feet, angles, g_Merchant[who].at) && Merchants_Sees(client, who);
}

/** A line nobody asked for waits for the one that is up. */
static void Talk_Ambient(int who, int say, int client)
{
	if (GetGameTime() >= g_Merchant[who].quietUntil)
	{
		Talk_Say(who, say, client);
	}
}

/** One line of this kind to everybody near. `client` is the player it is about, 0 for none; `team` the winner. */
void Talk_Say(int who, int say, int client = 0, const char[] team = "")
{
	if ((say == Say_Greeting || say == Say_Click) && GetURandomFloat() < g_flMerchantSecret[who])
	{
		say = Say_Secret;
	}
	char line[256], shown[320];
	int pick = Merchants_Choice(g_iMerchantLines[who][say], s_Last[who][say] - 1, GetURandomFloat());
	s_Last[who][say] = pick + 1;
	strcopy(line, sizeof(line), g_sMerchantLine[g_iMerchantFirst[who][say] + pick]);
	if (client > 0)
	{
		char name[MAX_NAME_LENGTH];
		GetClientName(client, name, sizeof(name));
		ReplaceString(line, sizeof(line), "{player}", name);
	}
	ReplaceString(line, sizeof(line), "{team}", team);
	FormatEx(shown, sizeof(shown), "%s\n%s", g_sMerchantName[who], line);
	Titan_HintSafe(shown, sizeof(shown));
	g_Merchant[who].quietUntil = GetGameTime() + TALK_SECONDS + TALK_PAUSE_SECONDS;
	int[] near = new int[MaxClients];
	int count;
	for (int viewer = 1; viewer <= MaxClients; viewer++)
	{
		if (!Merchants_IsPlayer(viewer))
		{
			continue;
		}
		float feet[3];
		GetClientAbsOrigin(viewer, feet);
		if (GetVectorDistance(feet, g_Merchant[who].at) <= TALK_RANGE && Merchants_Sees(viewer, who))
		{
			Talk_Bubble(viewer, who, shown);
			near[count++] = viewer;
		}
	}
	Voice_Say(who, say, near, count);
}

static void Talk_Bubble(int viewer, int who, const char[] text)
{
	Event event = CreateEvent("show_annotation", true);
	if (event == null)
	{
		return;
	}
	event.SetFloat("worldPosX", g_Merchant[who].at[0]);
	event.SetFloat("worldPosY", g_Merchant[who].at[1]);
	event.SetFloat("worldPosZ", g_Merchant[who].at[2] + TALK_HEAD);
	event.SetInt("id", TALK_ANNOTATION + who);
	event.SetFloat("lifetime", TALK_SECONDS);
	event.SetString("text", text);
	event.SetInt("visibilityBitfield", -1);
	event.SetBool("show_distance", false);
	event.SetBool("show_effect", false);
	event.SetString("play_sound", "misc/null.wav");
	event.FireToClient(viewer);
	event.Cancel();
}

public void Event_RoundStart(Event event, const char[] name, bool dontBroadcast)
{
	for (int who = 0; who < MERCHANT_COUNT; who++)
	{
		if (g_Merchant[who].out)
		{
			Talk_Ambient(who, Say_RoundStart, 0);
		}
	}
}

/** He is glad when his own team wins: the Broker's easter egg changes it. */
public void Event_RoundWin(Event event, const char[] name, bool dontBroadcast)
{
	int team = event.GetInt("team");
	if (team != view_as<int>(TFTeam_Red) && team != view_as<int>(TFTeam_Blue))
	{
		return;
	}
	for (int who = 0; who < MERCHANT_COUNT; who++)
	{
		if (!g_Merchant[who].out || GetGameTime() < g_Merchant[who].quietUntil)
		{
			continue;
		}
		int own = view_as<int>(TFTeam_Red) + g_iMerchantSkin[who][g_Merchant[who].egg ? 1 : 0];
		Talk_Say(who, team == own ? Say_RoundWin : Say_RoundLose, 0, team == view_as<int>(TFTeam_Red) ? "RED" : "BLU");
	}
}
