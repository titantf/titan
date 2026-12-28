// The side the players are on in MvM (titantf/titan#3560): RED, or BLU on a normal map where
// Attack on Teufort (aot.smx) has all humans on BLU. For titan-* and game/server/plugins; titan-mvm has its
// own copy (Mvm_HumanTeam). Call Titan_MarkAotOptional() in AskPluginLoad2: not every server has AOT.
#if defined _titan_common_aot_side_included
 #endinput
#endif
#define _titan_common_aot_side_included

native bool AOT_IsActive();    // this is a normal map that AOT runs a mission on
native int AOT_GetHumanTeam(); // the side all humans play in its team mode (RED on mvm_ maps), 0 in its other modes

stock void Titan_MarkAotOptional()
{
	MarkNativeAsOptional("AOT_IsActive");
	MarkNativeAsOptional("AOT_GetHumanTeam");
}

/** On an AOT map with all humans on one side: that side (2 RED, 3 BLU). 0 everywhere else. */
stock int Titan_AotSide()
{
	if (GetFeatureStatus(FeatureType_Native, "AOT_IsActive") != FeatureStatus_Available
		|| GetFeatureStatus(FeatureType_Native, "AOT_GetHumanTeam") != FeatureStatus_Available
		|| !AOT_IsActive())
	{
		return 0;
	}
	return AOT_GetHumanTeam();
}

/** The team of the humans who fight the wave: 3 (BLU) when AOT has them there, else 2 (RED). */
stock int Titan_HumanTeam()
{
	return Titan_AotSide() == 3 ? 3 : 2;
}

/** The players are on BLU. */
stock bool Titan_HumansOnBlu()
{
	return Titan_HumanTeam() == 3;
}
