// titan-server: tells a player why they cannot join before it fails again (#1584).
//
// A player whose game has no copy of the map, or another file with the same
// name, is dropped while they connect. TF2 shows a short line that does not say
// what to do, and most of them try again at once and are dropped again.
// The server cannot write to a player who is still loading, but it can refuse
// a connection with a text. So the first try after such a drop, on the same map
// and within JOINHELP_SECONDS, is refused once with the steps that help. The
// try after that always goes through: nobody is kept out by this.
//
// Players are told apart by their address, the only thing known this early. It
// stays in memory until the map changes and is never written to the log.
//
// Some players have downloads on and still get no file: their game or home network
// never reaches our download host (#1690). Their next tries get the address of a copy
// outside titan.tf instead of the text. Only that player gets it: the
// server's setting is changed while the engine writes their first message
// (CBaseClient::SendServerInfo) and put back right after. It is kept over map
// changes, until this plugin loads again. The lines of launcherlog.sp then say from=mirror.
// The decisions and texts are in pure.sp.

#undef REQUIRE_EXTENSIONS
#include <dhooks>
#define REQUIRE_EXTENSIONS

/** Longer than a quick retry, shorter than a restart of TF2 with a new join. */
#define JOINHELP_SECONDS 60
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
/** Addresses that get JOINHELP_MIRROR. */
static StringMap s_Mirror;
/** This connection gets it. Set before the engine sends the first message, also of the next maps. */
static bool s_bFromMirror[MAXPLAYERS + 1];
/** Both hooks are on; without them everyone keeps the normal address. */
static bool s_bMirrorWorks;
static Handle s_hPlayerSlot;
static ConVar s_cvDownloadUrl;
/** The server's own address while the setting holds the mirror, else empty. */
static char s_sNormalUrl[256];

void JoinHelp_Init()
{
	s_Drops = new StringMap();
	s_Mirror = new StringMap();
	JoinHelp_HookServerInfo();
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
	if (client >= 1 && client <= MaxClients && s_bFromMirror[client])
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

/** From launcherlog.sp, for a player who left before entering the game. */
void JoinHelp_OnDrop(int client, JoinDrop why, int seconds)
{
	char ip[64];
	if (!GetClientIP(client, ip, sizeof(ip)))
	{
		return;
	}
	if (s_bMirrorWorks && JoinHelp_TriesMirror(why, s_bFromMirror[client]))
	{
		s_Mirror.SetValue(ip, true);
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
	char ip[64];
	JoinHelpDrop drop;
	s_bFromMirror[client] = false;
	if (IsFakeClient(client) || !GetClientIP(client, ip, sizeof(ip)))
	{
		return true;
	}
	s_bFromMirror[client] = s_bMirrorWorks && s_Mirror.ContainsKey(ip);
	if (!s_Drops.GetArray(ip, drop, sizeof(drop)))
	{
		return true;
	}
	s_Drops.Remove(ip);

	char map[64];
	Server_GetMapName(map, sizeof(map));
	if (GetTime() - drop.at > JOINHELP_SECONDS || !StrEqual(map, drop.map))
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
