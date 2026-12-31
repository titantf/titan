// titan-mvm: the commands a player's game sends with values: the upgrade station (MVM_*, MvM_*) and the action key for
// spells. Each module that needs one gets it here, before TF2 runs it or after.

/**
 * Buying upgrades is being there: idlesystem sees no keys in that menu (#1154). What auto-upgrade buys comes here as
 * the player's command too, and says nothing about them (#4810). A pick in our own menu counts in upgrade-menu.sp.
 */
public Action OnClientCommandKeyValues(int client, KeyValues kv)
{
	char section[32];
	if (!kv.GetSectionName(section, sizeof(section)))
	{
		return Plugin_Continue;
	}
	if (!g_bUpOwn && strncmp(section, "MVM_", 4, false) == 0)
	{
		WaveAfk_Touch(client);
	}
	InspectCash_OnCommand(client, section);
	UpLists_BeforeCommand(client, section, kv); // first: the others read the place TF2 gets
	Disposable_BeforeCommand(client, section, kv);
	AutoCarry_BeforeCommand(client, section);
	return Spells_OnCommand(client, section) ? Plugin_Handled : Plugin_Continue;
}

public void OnClientCommandKeyValues_Post(int client, KeyValues kv)
{
	char section[32];
	if (kv.GetSectionName(section, sizeof(section)))
	{
		AutoCarry_AfterCommand(client, section);
		UpLists_AfterCommand(client);
	}
}
