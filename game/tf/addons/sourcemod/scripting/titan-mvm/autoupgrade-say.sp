// titan-mvm auto-upgrade: tells a player whether it is on (titantf/titan#1550). Used by autoupgrade.sp.
//
// Log line (grep "autoupgrade:"):
//   autoupgrade: <steamid> was told at the mission start that it is on|off

#include "autoupgrade-text.sp"

/** The answer to !autoupgrade. */
void AutoSay_Switched(int client, bool on)
{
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
