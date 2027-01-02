// titan-chat: the Discord invite line (#794). Every `titan_discord_advert_interval`
// seconds (default 300, 0 = off, at least 60) the players with the `tips` setting read
//   titan.tf | Enjoying Titan? Join our Discord server! Link: https://discord.gg/<code>
// with the invite code of `titan_discord_invite_code` (tips.sp), the same invite as
// !discord and the website. The timer is not tied to the map, so the line keeps the
// same spacing across map changes; it is separate from the 180 s tip rotation, whose
// %DISCORD% entries show the online and member counts instead.

#define DISCORD_ADVERT_MIN_SECONDS 60.0

static ConVar g_cvAdvertInterval;
static ConVar g_cvAdvertCode;
static Handle g_hAdvertTimer;

/** After Tips_Init (it creates `titan_discord_invite_code`). */
void DiscordAdvert_Init()
{
	g_cvAdvertInterval = CreateConVar("titan_discord_advert_interval", "300",
		"Seconds between the Discord invite line in chat (invite code from titan_discord_invite_code; 0 = off, at least 60)", _, true, 0.0, true, 3600.0);
	g_cvAdvertCode = FindConVar("titan_discord_invite_code");
	g_cvAdvertInterval.AddChangeHook(DiscordAdvert_OnIntervalChanged);
	DiscordAdvert_Start();
}

public void DiscordAdvert_OnIntervalChanged(ConVar convar, const char[] oldValue, const char[] newValue)
{
	DiscordAdvert_Start();
}

static void DiscordAdvert_Start()
{
	delete g_hAdvertTimer;
	float interval = g_cvAdvertInterval.FloatValue;
	if (interval <= 0.0)
	{
		return;
	}
	if (interval < DISCORD_ADVERT_MIN_SECONDS)
	{
		interval = DISCORD_ADVERT_MIN_SECONDS;
	}
	g_hAdvertTimer = CreateTimer(interval, Timer_DiscordAdvert, _, TIMER_REPEAT);
}

public Action Timer_DiscordAdvert(Handle timer)
{
	if (timer != g_hAdvertTimer)
	{
		return Plugin_Stop;
	}
	char code[64];
	if (g_cvAdvertCode != null)
	{
		g_cvAdvertCode.GetString(code, sizeof(code));
	}
	if (code[0] == '\0')
	{
		return Plugin_Continue;
	}
	for (int client = 1; client <= MaxClients; client++)
	{
		if (Chat_IsHuman(client) && g_Cache[client].tips)
		{
			Titan_PrintPlain(client, "Enjoying Titan? Join our Discord server! Link: %shttps://discord.gg/%s", C_BLUE, code);
		}
	}
	return Plugin_Continue;
}
