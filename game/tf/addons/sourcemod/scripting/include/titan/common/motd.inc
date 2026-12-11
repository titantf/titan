// MOTD helper (ported from titan/function/url.sp). FROZEN for domains (§10.1.1).
// Signed-in pages use the one-time token of POST /players/:id/motd-token (§9.5).
#if defined _titan_common_motd_included
 #endinput
#endif
#define _titan_common_motd_included

/** Open `url` in the client's MOTD panel (big when `fullscreen`). */
stock void Titan_ShowMOTD(int client, const char[] title, const char[] url, bool fullscreen = true)
{
	KeyValues kv = new KeyValues("data");
	kv.SetString("title", title);
	kv.SetString("type", "2"); // MOTDPANEL_TYPE_URL
	kv.SetString("msg", url);
	if (fullscreen)
	{
		kv.SetNum("customsvr", 1);
	}
	ShowVGUIPanel(client, "info", kv, true);
	delete kv;
}

/** Close the client's MOTD panel. */
stock void Titan_CloseMOTD(int client)
{
	KeyValues kv = new KeyValues("data");
	kv.SetString("title", "");
	kv.SetString("type", "2");
	kv.SetString("msg", "about:blank");
	ShowVGUIPanel(client, "info", kv, false);
	delete kv;
}
