#ifndef SPROUTSYNC_ACTUATORS_H
#define SPROUTSYNC_ACTUATORS_H

#include "sproutsync_control.h"

/* Initialize both OFF output latches before starting the controller. */
int SproutSyncActuatorsInit(void);
/* After initialization only SproutSyncControlTask calls this function. */
int SproutSyncActuatorsWrite(SproutSyncRelay relay, int on);

#endif
