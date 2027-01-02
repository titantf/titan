// titan-chat: `!wts`, the replacement for typing "selling X" in chat. It
// prints the player's top open trade post of the website board
// (titan.tf/outpost?kind=titan) to the server as ONE chat line:
//
//   <name> is selling: <items>. Wants: <wants>. titan.tf/market/posts/<code>
//
// The phrases come from `GET /players/:id/trade-post` (read only; nothing is
// created or moved). Rules: only with an open post, never while gagged, and
// at most once per POSTS_COOLDOWN seconds per player on this server. The
// cooldown is kept per SteamID, so reconnecting or a map change does not
// reset it. `!posts` (titan-items, outpost.sp) lists the posts of everyone.

#define POSTS_COOLDOWN 600

static StringMap s_LastBroadcast;            // steamId64 → GetTime() of the last broadcast
static int s_PendingUser[MAXPLAYERS + 1];    // userid with a request in flight (0 = none)

void Posts_Init()
{
	s_LastBroadcast = new StringMap();
	RegConsoleCmd("sm_wts", Command_TradePost, "Show your trade post from the website to everyone on the server");
}

/** Seconds until this SteamID may broadcast again (0 = now). */
static int Posts_Wait(const char[] steamId)
{
	int last = 0;
	if (!s_LastBroadcast.GetValue(steamId, last))
	{
		return 0;
	}
	int wait = last + POSTS_COOLDOWN - GetTime();
	return wait > 0 ? wait : 0;
}

public Action Command_TradePost(int client, int args)
{
	if (!Chat_IsHuman(client))
	{
		return Plugin_Handled;
	}
	if (Chat_IsGagged(client))
	{
		Chat_Reply(client, "You cannot show a trade post as you are gagged.");
		return Plugin_Handled;
	}
	char steamId[24];
	if (!g_bApi || !TitanAPI_GetSteamId64(client, steamId, sizeof(steamId)))
	{
		Chat_Reply(client, "Trade posts are temporarily unavailable. Please try again later.");
		return Plugin_Handled;
	}
	int wait = Posts_Wait(steamId);
	if (wait > 0)
	{
		Chat_Reply(client, "You can show your trade post again in %d min.", (wait + 59) / 60);
		return Plugin_Handled;
	}
	if (s_PendingUser[client] == GetClientUserId(client))
	{
		Chat_Reply(client, "Your trade post is already on its way.");
		return Plugin_Handled;
	}
	s_PendingUser[client] = GetClientUserId(client);
	char path[64];
	Format(path, sizeof(path), "/players/%s/trade-post", steamId);
	TitanAPI_Get(path, null, Posts_OnLoaded, GetClientUserId(client));
	return Plugin_Handled;
}

public void Posts_OnLoaded(int httpStatus, JSON body, const char[] error, any userId)
{
	int client = GetClientOfUserId(userId);
	if (client == 0)
	{
		return;
	}
	s_PendingUser[client] = 0;
	if (httpStatus != 200 || body == null)
	{
		Chat_Reply(client, "Trade posts are temporarily unavailable. Please try again later.");
		return;
	}
	JSONObject root = view_as<JSONObject>(body);
	if (!root.HasKey("post") || root.IsNull("post"))
	{
		Chat_Reply(client, "You have no open trade post. Make one at titan.tf/market/posts/new.");
		return;
	}
	char selling[64], wants[44], link[48];
	JSONObject post = view_as<JSONObject>(root.Get("post"));
	post.GetString("selling", selling, sizeof(selling));
	post.GetString("wants", wants, sizeof(wants));
	post.GetString("link", link, sizeof(link));
	delete post;
	TitanAPI_SanitizeRemoteText(selling, sizeof(selling));
	TitanAPI_SanitizeRemoteText(wants, sizeof(wants));
	TitanAPI_SanitizeRemoteText(link, sizeof(link));
	// The answer came later: check the gag and the cooldown again before printing.
	char steamId[24];
	if (selling[0] == '\0' || !IsClientInGame(client) || Chat_IsGagged(client) || !TitanAPI_GetSteamId64(client, steamId, sizeof(steamId)) || Posts_Wait(steamId) > 0)
	{
		return;
	}
	s_LastBroadcast.SetValue(steamId, GetTime());
	// One line: tag 26, styled name (title, tags, colours: up to CHAT_MAX_NAME), phrases 60 + 40, link about 30.
	// Titan_PrintLine makes a line with a long styled name fit, or sends it as two lines.
	char name[CHAT_MAX_NAME + 8], line[512];
	Format_Name(client, name, sizeof(name) - strlen(C_WHITE)); // room for the closing white (#1644)
	StrCat(name, sizeof(name), C_WHITE);
	FormatEx(line, sizeof(line), "%s%s is selling: %s. Wants: %s. %s%s", TITAN_PLAIN, name, selling, wants, C_BLUE, link);
	Titan_PrintLine(0, "", line);
}
