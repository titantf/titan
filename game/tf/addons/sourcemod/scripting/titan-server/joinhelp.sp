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
// The decisions and texts are in pure.sp.

/** Longer than a quick retry, shorter than a restart of TF2 with a new join. */
#define JOINHELP_SECONDS 60

enum struct JoinHelpDrop
{
	JoinDrop why;
	int at;
	char map[64];
}

/** Address -> JoinHelpDrop. */
static StringMap s_Drops;

void JoinHelp_Init()
{
	s_Drops = new StringMap();
}

void JoinHelp_OnMapStart()
{
	s_Drops.Clear();
}

/** From launcherlog.sp, for a player who left before entering the game. */
void JoinHelp_OnDrop(int client, JoinDrop why, int seconds)
{
	char ip[64];
	if (!JoinHelp_FailsAgain(why, seconds) || !GetClientIP(client, ip, sizeof(ip)))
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
	if (IsFakeClient(client) || !GetClientIP(client, ip, sizeof(ip)) || !s_Drops.GetArray(ip, drop, sizeof(drop)))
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
