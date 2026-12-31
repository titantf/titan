// titan-server: the boost level of the server in its name (#6311),
// "titan.tf HK Level 3 | x1000". The level comes from the bootstrap
// (`boosts.server.level`); without one the name is as before. titan-api
// refetches the bootstrap when a boost is placed or ends, so the name follows
// the level at once, with no restart or map change.

/** The boost level of this server; 0 = none, not loaded yet or an older API. */
int BoostLevel_Now()
{
	int level;
	return g_bApi && TitanAPI_GetServerInt("boosts.server.level", level) && level > 0 ? level : 0;
}

/** On every bootstrap: puts a changed level in the name, everything else in it stays. */
void BoostLevel_OnBootstrap()
{
	// No name yet: Cvars_FormatHostname makes it, with the level.
	if (g_sOriginalHostname[0] == '\0')
	{
		return;
	}
	char formatted[256], hostname[256];
	Names_Format(g_sOriginalHostname, "", BoostLevel_Now(), formatted, sizeof(formatted));
	if (StrEqual(formatted, g_sOriginalHostname))
	{
		return;
	}
	ConVar hostnameCv = FindConVar("hostname");
	hostnameCv.GetString(hostname, sizeof(hostname));
	// Another name: a map config just wrote it, and it is about to be formatted.
	bool ours = StrEqual(hostname, g_sOriginalHostname);
	strcopy(g_sOriginalHostname, sizeof(g_sOriginalHostname), formatted);
	if (ours)
	{
		hostnameCv.SetString(formatted, true, true);
	}
}
