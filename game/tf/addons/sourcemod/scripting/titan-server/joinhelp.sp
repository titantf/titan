// titan-server: tells a player why they cannot join before it fails again (#1584).
//
// A player whose game has no copy of the map, or another file with the same
// name, is dropped while they connect. TF2 shows a short line that does not say
// what to do, and most of them try again at once and are dropped again.
// The server cannot write to a player who is still loading, but it can refuse
// a connection with a text. So the first try after such a drop, on the same map
// and within JoinHelp_Window, is refused once with the steps that help. The
// try after that always goes through: nobody is kept out by this.
//
// For that text players are told apart by their address. It
// stays in memory until the map changes and is never written to the log.
//
// Some players have downloads on and still get no file: their game or home network
// never reaches our download host (#1690). Their next tries get the address of a copy
// outside titan.tf instead of the text. Only that player gets it: the
// server's setting is changed while the engine writes their first message
// (CBaseClient::SendServerInfo) and put back right after. It is kept for
// two weeks after their last join, also over an update of this plugin: data/titan-used-mirror.txt holds a
// number made from the address and one made from the account, as an address can change between two tries. The servers share these numbers through the website
// (POST /server/second-address, #3421), so a player is dropped on one of them only. The lines of launcherlog.sp then say from=mirror.
// The decisions and texts are in joinhelp-pure.sp.

#undef REQUIRE_EXTENSIONS
#include <dhooks>
#define REQUIRE_EXTENSIONS

/** Who gets the mirror, for all servers. */
#define JOINHELP_SHARE_ROUTE "/server/second-address"
/** Seconds between two looks at the list of the other servers: a dropped player tries another one within a minute or two. */
#define JOINHELP_SHARE_TIME 60.0
/** SECOND_ADDRESS_MAX of packages/game-contract/src/domains/server-second-address.ts. */
#define JOINHELP_SHARE_MOST 500
/** The same files as titan_fastdl_url, on a host that is not behind titan.tf. */
#define JOINHELP_MIRROR "https://titanfastdlmirror.blob.core.windows.net/fastdl/tf/"

enum struct JoinHelpDrop
{
	JoinDrop why;
	int at;
	char map[64];
}

/** Address -> JoinHelpDrop. */
static StringMap s_Drops;
/** This connection gets it. Set before the engine sends the first message, also of the next maps. */
static bool s_bFromMirror[MAXPLAYERS + 1];
/** Both hooks are on; without them everyone keeps the normal address. */
static bool s_bMirrorWorks;
static Handle s_hPlayerSlot;
static ConVar s_cvDownloadUrl;
/** The server's own address while the setting holds the mirror, else empty. */
static char s_sNormalUrl[256];
/** The website said no; logged once. */
static bool s_bShareRefused;

void JoinHelp_Init()
{
	s_Drops = new StringMap();
	UsedLately_Load("mirror");
	JoinHelp_HookServerInfo();
	CreateTimer(JOINHELP_SHARE_TIME, Timer_JoinHelpShare, _, TIMER_REPEAT);
}

static void JoinHelp_HookServerInfo()
{
	s_cvDownloadUrl = FindConVar("sv_downloadurl");
	if (s_cvDownloadUrl == null || GetFeatureStatus(FeatureType_Native, "DynamicDetour.FromConf") != FeatureStatus_Available)
	{
		LogError("Join help: DHooks or sv_downloadurl missing, no second download address");
		return;
	}
	GameData conf = new GameData("tf2.titan");
	if (conf == null)
	{
		LogError("Join help: gamedata tf2.titan missing, no second download address");
		return;
	}
	StartPrepSDKCall(SDKCall_Raw);
	if (PrepSDKCall_SetFromConf(conf, SDKConf_Signature, "CBaseClient::GetPlayerSlot"))
	{
		PrepSDKCall_SetReturnInfo(SDKType_PlainOldData, SDKPass_Plain);
		s_hPlayerSlot = EndPrepSDKCall();
	}
	DynamicDetour detour = DynamicDetour.FromConf(conf, "CBaseClient::SendServerInfo");
	delete conf;
	// The one that puts the address back goes first: never one without the other.
	s_bMirrorWorks = s_hPlayerSlot != null && detour != null
		&& detour.Enable(Hook_Post, Detour_JoinHelpInfoSent) && detour.Enable(Hook_Pre, Detour_JoinHelpInfo);
	if (!s_bMirrorWorks)
	{
		LogError("Join help: CBaseClient::SendServerInfo not hooked, no second download address");
	}
}

public MRESReturn Detour_JoinHelpInfo(Address baseClient, DHookReturn result)
{
	int client = SDKCall(s_hPlayerSlot, baseClient) + 1;
	if (client < 1 || client > MaxClients)
	{
		return MRES_Ignored;
	}
	char key[16];
	if (JoinHelp_ClientAccountKey(client, key, sizeof(key)) && (s_bFromMirror[client] || UsedLately(key, USED_LATELY_KEEP)))
	{
		s_bFromMirror[client] = true;
		UsedLately_Mark(key);
	}
	if (s_bFromMirror[client])
	{
		s_cvDownloadUrl.GetString(s_sNormalUrl, sizeof(s_sNormalUrl));
		JoinHelp_SetUrlQuietly(JOINHELP_MIRROR);
	}
	return MRES_Ignored;
}

public MRESReturn Detour_JoinHelpInfoSent(Address baseClient, DHookReturn result)
{
	if (s_sNormalUrl[0] != '\0')
	{
		JoinHelp_SetUrlQuietly(s_sNormalUrl);
		s_sNormalUrl[0] = '\0';
	}
	return MRES_Ignored;
}

/** False when the account is not known: then only the address counts. Steam has not confirmed it this early, which is enough to choose a download address. */
static bool JoinHelp_ClientAccountKey(int client, char[] key, int maxlen)
{
	int account = IsClientConnected(client) && !IsFakeClient(client) ? GetSteamAccountID(client, false) : 0;
	return JoinHelp_AccountKey(account, key, maxlen);
}

/** Without FCVAR_REPLICATED the engine does not send the change to everyone who plays. */
static void JoinHelp_SetUrlQuietly(const char[] url)
{
	int flags = s_cvDownloadUrl.Flags;
	s_cvDownloadUrl.Flags = flags & ~(FCVAR_REPLICATED | FCVAR_NOTIFY);
	s_cvDownloadUrl.SetString(url);
	s_cvDownloadUrl.Flags = flags;
}

/** Did this connection get the address of the mirror? */
bool JoinHelp_FromMirror(int client)
{
	return s_bFromMirror[client];
}

void JoinHelp_OnMapStart()
{
	s_Drops.Clear();
}

public Action Timer_JoinHelpShare(Handle timer)
{
	JoinHelp_Share();
	return Plugin_Continue;
}

/** Sends who gets the mirror here; the answer is the list of all servers. */
static void JoinHelp_Share()
{
	if (!s_bMirrorWorks || !g_bApi || !TitanAPI_IsOnline())
	{
		return; // This server's own list still works.
	}
	JSONArray keys = new JSONArray();
	StringMapSnapshot names = UsedLately_Names();
	char key[16];
	for (int i = 0; names != null && i < names.Length && keys.Length < JOINHELP_SHARE_MOST; i++)
	{
		names.GetKey(i, key, sizeof(key));
		int at = UsedLately_At(key);
		if (at > 0)
		{
			JSONObject entry = new JSONObject();
			entry.SetInt("at", at);
			entry.SetString("key", key);
			keys.Push(entry);
			delete entry;
		}
	}
	delete names;
	JSONObject body = new JSONObject();
	body.Set("keys", keys);
	TitanAPI_Post(JOINHELP_SHARE_ROUTE, body, JoinHelp_OnShared);
	delete keys;
	delete body;
}

public void JoinHelp_OnShared(int status, JSON body, const char[] error, any data)
{
	if (status != 200 || body == null)
	{
		// Offline or a restart: the next minute tries again. 403: not a server of ours.
		if (status >= 400 && status < 500 && !s_bShareRefused)
		{
			s_bShareRefused = true;
			LogMessage("[Join] second address: the list of the other servers was refused (HTTP %d)", status);
		}
		return;
	}
	JSONArray keys = view_as<JSONArray>(view_as<JSONObject>(body).Get("keys"));
	if (keys == null)
	{
		return;
	}
	char key[16];
	int learned = 0;
	int total = keys.Length;
	for (int i = 0; i < total; i++)
	{
		JSONObject entry = view_as<JSONObject>(keys.Get(i));
		if (entry.GetString("key", key, sizeof(key)))
		{
			bool known = UsedLately(key, USED_LATELY_KEEP);
			if (UsedLately_Learn(key, entry.GetInt("at")) && !known)
			{
				learned++;
			}
		}
		delete entry;
	}
	delete keys;
	if (learned > 0)
	{
		UsedLately_Save();
		LogMessage("[Join] second address: %d new from the other servers, %d in the list", learned, total);
	}
}

/** From launcherlog.sp, for a player who left before entering the game. */
void JoinHelp_OnDrop(int client, JoinDrop why, int seconds)
{
	char ip[64], key[16];
	if (!GetClientIP(client, ip, sizeof(ip)))
	{
		return;
	}
	if (s_bMirrorWorks && JoinHelp_TriesMirror(why, s_bFromMirror[client]))
	{
		JoinHelp_AddressKey(ip, key, sizeof(key));
		UsedLately_Mark(key);
		if (JoinHelp_ClientAccountKey(client, key, sizeof(key)))
		{
			UsedLately_Mark(key);
		}
		JoinHelp_Share(); // The next try can be on another server.
		return;
	}
	if (!JoinHelp_FailsAgain(why, seconds))
	{
		return;
	}
	JoinHelpDrop drop;
	drop.why = why;
	drop.at = GetTime();
	Server_GetMapName(drop.map, sizeof(drop.map));
	s_Drops.SetArray(ip, drop, sizeof(drop));
}

bool JoinHelp_OnClientConnect(int client, char[] rejectmsg, int maxlen)
{
	char ip[64], key[16];
	JoinHelpDrop drop;
	s_bFromMirror[client] = false;
	if (IsFakeClient(client) || !GetClientIP(client, ip, sizeof(ip)))
	{
		return true;
	}
	JoinHelp_AddressKey(ip, key, sizeof(key));
	s_bFromMirror[client] = s_bMirrorWorks && UsedLately(key, USED_LATELY_KEEP);
	if (s_bFromMirror[client])
	{
		UsedLately_Mark(key);
	}
	if (!s_Drops.GetArray(ip, drop, sizeof(drop)))
	{
		return true;
	}
	s_Drops.Remove(ip);

	char map[64];
	Server_GetMapName(map, sizeof(map));
	if (GetTime() - drop.at > JoinHelp_Window(drop.why) || !StrEqual(map, drop.map))
	{
		return true;
	}
	char label[16], message[JOINHELP_MESSAGE];
	JoinHelp_Label(drop.why, label, sizeof(label));
	JoinHelp_Message(drop.why, map, message, sizeof(message));
	strcopy(rejectmsg, maxlen, message);
	LogMessage("[Join] refused one try with help: why=%s map=%s", label, map);
	return false;
}
