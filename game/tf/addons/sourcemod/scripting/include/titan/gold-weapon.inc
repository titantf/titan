// The gold weapon of an Australium robot (titantf/titan#1763). titan-mvm says
// which robot is one, titan-cosmetics makes what it holds gold (skin_robot.sp)
// and knows who has the files of a gold body (#2074).
#if defined _titan_gold_weapon_included
 #endinput
#endif
#define _titan_gold_weapon_included

/**
 * The weapon in the robot's hands is gold from now on, the next ones it draws
 * too, until this is called with false. Cheap to call again and again.
 */
native void TitanSkin_GoldRobot(int client, bool on);

/**
 * The game of this player does not have our model files and does not fetch them: a model of ours would draw nothing
 * for them. False until their game answered (titan-cosmetics/custom_taunts_viewers.sp).
 */
native bool TitanSkin_LacksFiles(int client);

/**
 * The custom model on this player is their own skin from !skins (Horsemann, Skeleton, Yeti): they are no boss, robot or
 * zombie.
 */
native bool TitanSkin_IsModel(int client);

/** TitanSkin_GoldRobot; does nothing without titan-cosmetics. */
stock void Titan_GoldRobotWeapon(int client, bool on)
{
	if (GetFeatureStatus(FeatureType_Native, "TitanSkin_GoldRobot") == FeatureStatus_Available)
	{
		TitanSkin_GoldRobot(client, on);
	}
}

/** A player here does not have our model files, or nobody can say so (no titan-cosmetics). */
stock bool Titan_AnyLacksSkinFiles()
{
	bool known = GetFeatureStatus(FeatureType_Native, "TitanSkin_LacksFiles") == FeatureStatus_Available;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsClientInGame(client) && !IsFakeClient(client) && (!known || TitanSkin_LacksFiles(client)))
		{
			return true;
		}
	}
	return false;
}

/** TitanSkin_IsModel, and false without titan-cosmetics. */
stock bool Titan_IsSkinModel(int client)
{
	return GetFeatureStatus(FeatureType_Native, "TitanSkin_IsModel") == FeatureStatus_Available && TitanSkin_IsModel(client);
}

public SharedPlugin __pl_titan_gold_weapon =
{
	name = "titan-cosmetics",
	file = "titan-cosmetics.smx",
	required = 0,
};

public void __pl_titan_gold_weapon_SetNTVOptional()
{
	MarkNativeAsOptional("TitanSkin_GoldRobot");
	MarkNativeAsOptional("TitanSkin_LacksFiles");
	MarkNativeAsOptional("TitanSkin_IsModel");
}
