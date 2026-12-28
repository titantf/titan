// What the MvM mission still sends (titantf/titan#4444): titan-mvm reads it from the mission file
// (titan-mvm/rating-load.sp), titan-missions asks before it draws a goal contract.
#if defined _titan_mission_left_included
 #endinput
#endif
#define _titan_mission_left_included

#define TITAN_LEFT_GIANTS      0
#define TITAN_LEFT_TANKS       1
#define TITAN_LEFT_TANK_HEALTH 2
#define TITAN_LEFT_BUSTERS     3  // Sentry Busters, when there is a sentry all the time

#define TITAN_LEFT_UNKNOWN    -1

/**
 * How many of `what` (TITAN_LEFT_*) come in the waves that did not start yet and can be out within
 * `seconds`. TITAN_LEFT_UNKNOWN when the mission file can not be read.
 */
native int TitanMvm_MissionLeft(int what, int seconds);

/** From AskPluginLoad2. */
stock void Titan_MarkMissionLeftOptional()
{
	MarkNativeAsOptional("TitanMvm_MissionLeft");
}

/** TitanMvm_MissionLeft, and TITAN_LEFT_UNKNOWN when titan-mvm is not loaded. */
stock int Titan_MissionLeft(int what, int seconds)
{
	return GetFeatureStatus(FeatureType_Native, "TitanMvm_MissionLeft") == FeatureStatus_Available
		? TitanMvm_MissionLeft(what, seconds) : TITAN_LEFT_UNKNOWN;
}
