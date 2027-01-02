// Low Performance Mode (the account setting `lowPerformance`, titantf/titan#1646): a player with
// a slow PC is not sent Titan's heavy effects: pets, trails, backblings, robot and title effects,
// fireworks, snow. Theirs alone; everyone else sees them. titan-api answers `hideEffects` and `snow` as
// hidden for such a player, so whatever reads those two needs nothing else.
//
// A player whose Titan content is outdated is not sent them either, until Titan Launcher has
// updated it (titantf/titan#1442): the setting `contentOff`, which titan-api answers itself.
// Effects made only of TF2's own files, such as the firework shows and Backblings, look right with any
// content and ask Titan_ChoseLowPerformance instead (#1768, #7005).
#if defined _titan_lowperf_included
 #endinput
#endif
#define _titan_lowperf_included

#include <titan/api>

/** What a command says that would show one of those effects again. */
#define TITAN_LOWPERF_TEXT "Low Performance Mode hides this. Turn it off in !settings, General."

/** The same, for a player whose content is outdated. */
#define TITAN_CONTENTOFF_TEXT "Custom content is off for you until Titan Launcher has updated it. Type /launcher for its page."

/** Whether the player is not sent the heavy effects. Only with titan-api loaded; cache it for a SetTransmit hook. */
stock bool Titan_IsLowPerformance(int client)
{
	int on;
	return Titan_IsContentOff(client) || (TitanAPI_GetSetting(client, "lowPerformance", on) && on != 0);
}

/** Whether the player turned Low Performance Mode on, whatever their content: for effects made only of TF2's own files. */
stock bool Titan_ChoseLowPerformance(int client)
{
	int on;
	return TitanAPI_GetSetting(client, "lowPerformance", on) && on != 0;
}

/** Whether custom content is off for the player: theirs is outdated. Only with titan-api loaded; cache it too. */
stock bool Titan_IsContentOff(int client)
{
	int off;
	return TitanAPI_GetSetting(client, "contentOff", off) && off != 0;
}

/** For a SetTransmit hook: without this flag the hook decides, else the game always sends it. */
stock void Titan_LetHookDecide(int entity)
{
	int flags = GetEdictFlags(entity);
	if (flags & FL_EDICT_ALWAYS)
	{
		SetEdictFlags(entity, flags & ~FL_EDICT_ALWAYS);
	}
}
