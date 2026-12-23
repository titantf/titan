// titan-mvm: the full refund of a player's upgrades for a class change in place (titantf/titan#1327).
// Used by autoupgrade.sp.
//
// TF2 gives nothing back on a class change: the old class keeps its upgrades and gets them again when
// the player returns to it. The Change Class item (titan-consumables, classswap.sp) refunds them instead,
// also for players who have auto-upgrade off, through this native:
//
//   native int TitanMvm_RefundUpgrades(int client);   // the cash given back, -1 when nothing was done
//
// It runs the game's own refund (the station's Refund button, CTFPlayer::GrantOrRemoveAllUpgrades): every
// weapon and body upgrade the player bought, for any class, is gone, also from the checkpoint of a lost
// wave, and the cash becomes the mission's starting cash plus what the team collected minus what is still
// spent (canteens, buybacks). So a second refund gives nothing, and changing back and forth gains nothing.
// Fast mode's bonus is not in the game's count, so it is added. Nobody ends with less than they had.
// Upgrades on a robot weapon or a Titan loadout weapon go too: titan-robotweapons keeps those (#1349).
//
// Log line (grep "autoupgrade:"):
//   autoupgrade: <steamid> <class> refund cash=<before> after=<after> refund=<n>

/** titan-robotweapons: forget the upgrades on the player's custom weapons. */
native void TitanRobotWeapons_ForgetUpgrades(int client);

/** From AutoUpgrade_MarkOptional (AskPluginLoad2). */
void AutoRefund_CreateNative()
{
	CreateNative("TitanMvm_RefundUpgrades", Native_RefundUpgrades);
	MarkNativeAsOptional("TitanRobotWeapons_ForgetUpgrades");
}

public any Native_RefundUpgrades(Handle plugin, int numParams)
{
	int client = GetNativeCell(1);
	if (client < 1 || client > MaxClients || !IsClientInGame(client) || IsFakeClient(client)
		|| !Mvm_Playing() || TF2_GetClientTeam(client) != TFTeam_Red)
	{
		return -1;
	}
	int before = AutoUpgrade_Cash(client);
	SetVariantString("self.GrantOrRemoveAllUpgrades(true, true)");
	AcceptEntityInput(client, "RunScriptCode", client, client); // runs now, in this frame
	if (GetFeatureStatus(FeatureType_Native, "TitanRobotWeapons_ForgetUpgrades") == FeatureStatus_Available)
	{
		TitanRobotWeapons_ForgetUpgrades(client);
	}
	int given = AutoUpgrade_Cash(client);
	int after = given + Fast_BonusIn(client);
	if (after < before)
	{
		after = before;
	}
	if (after != given)
	{
		SetEntProp(client, Prop_Send, "m_nCurrency", after);
	}
	// The caps auto-upgrade reached are open again.
	AutoUpgrade_ForgetAll(client);
	char steamid[32];
	AutoUpgrade_SteamId(client, steamid, sizeof(steamid));
	LogMessage("autoupgrade: %s %s refund cash=%d after=%d refund=%d", steamid,
		g_AutoClassNames[view_as<int>(TF2_GetPlayerClass(client))], before, after, after - before);
	return after - before;
}
