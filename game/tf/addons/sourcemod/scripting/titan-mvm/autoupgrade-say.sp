// titan-mvm auto-upgrade: tells a player whether it is on (titantf/titan#1550). Used by autoupgrade.sp.
//
// Log line (grep "autoupgrade:"):
//   autoupgrade: <steamid> was told at the mission start that it is on|off
//   autoupgrade: <steamid> was told that the cash waits: the station has the <class> list

#include "autoupgrade-text.sp"

static int s_iAutoHeldSaid[MAXPLAYERS + 1];   // bit per class: that the cash waits for its list to go was said

/** The answer to !autoupgrade. */
void AutoSay_Switched(int client, bool on)
{
	if (on && Mvm_HumanTeam() == view_as<int>(TFTeam_Blue))
	{
		// Attack on Teufort: autoupgrade.sp buys only on RED (#3942).
		Titan_PrintToChat(client, "Auto-upgrade is on, but it does not buy while the players are on BLU.");
		Titan_PrintToChat(client, "Buy at an upgrade station, or type !upgrades there.");
		return;
	}
	if (on)
	{
		Titan_PrintToChat(client, AUTO_TEXT_ON);
		Titan_PrintToChat(client, AUTO_TEXT_ON_ORDER);
		return;
	}
	Titan_PrintToChat(client, AUTO_TEXT_OFF);
	Titan_PrintToChat(client, AUTO_TEXT_OFF_ORDER);
}

/** Once per mission: what it does, and the command that changes it. */
void AutoSay_MissionStart(int client, bool on)
{
	if (on)
	{
		AutoSay_Switched(client, true);
	}
	else
	{
		Titan_PrintToChat(client, AUTO_TEXT_START_OFF);
	}
	char steamid[32];
	AutoUpgrade_SteamId(client, steamid, sizeof(steamid));
	LogMessage("autoupgrade: %s was told at the mission start that it is %s", steamid, on ? "on" : "off");
}

/** Another player, or another map. */
void AutoSay_ForgetHeld(int client)
{
	s_iAutoHeldSaid[client] = 0;
}

/** Once per list on a map: the station has another class's list (`list`), so the cash waits (#1596). */
void AutoSay_Held(int client, int list, const char[] name)
{
	if (s_iAutoHeldSaid[client] & (1 << list))
	{
		return;
	}
	s_iAutoHeldSaid[client] |= 1 << list;
	char steamid[32], shown[12];
	strcopy(shown, sizeof(shown), name);
	shown[0] = CharToUpper(shown[0]);
	Titan_PrintToChat(client, AUTO_TEXT_HELD, shown);
	AutoUpgrade_SteamId(client, steamid, sizeof(steamid));
	LogMessage("autoupgrade: %s was told that the cash waits: the station has the %s list", steamid, name);
}
