// Opening a titan.tf page signed in from any plugin (titantf/titan#1507).
//
// titan-players asks the server for a one-time sign-in link for the player and
// opens the page through it (titan-players/motd.sp), players and staff alike; a
// staff account gets player rights only. Always optional: Titan_ShowSite opens
// the public page signed out when titan-players is missing or no link can be made.
#if defined _titan_site_included
 #endinput
#endif
#define _titan_site_included

#include <titan/common/motd>

/** Open `url` signed in. False, with nothing opened, when it is not a page of this website. */
native bool Titan_OpenSite(int client, const char[] title, const char[] url);

/** Open a page in the MOTD panel: signed in when it is a page of this website, else as it is. */
stock void Titan_ShowSite(int client, const char[] title, const char[] url)
{
	if (GetFeatureStatus(FeatureType_Native, "Titan_OpenSite") == FeatureStatus_Available
		&& Titan_OpenSite(client, title, url))
	{
		return;
	}
	Titan_ShowMOTD(client, title, url);
}

public SharedPlugin __pl_titan_site = { name = "titan-site", file = "titan-players.smx", required = 0, };

public void __pl_titan_site_SetNTVOptional()
{
	MarkNativeAsOptional("Titan_OpenSite");
}
