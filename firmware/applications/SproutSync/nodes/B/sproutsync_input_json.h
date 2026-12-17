/** Shared, bounded JSON validation for B's sensor inputs and commands. */
#ifndef SPROUTSYNC_INPUT_JSON_H
#define SPROUTSYNC_INPUT_JSON_H

#include <stddef.h>
#include "cJSON.h"

/* The caller owns the returned tree. Invalid syntax and duplicate keys return NULL. */
cJSON *SproutSyncInputJsonParse(const char *payload, size_t length);
int SproutSyncInputJsonOnlyFields(const cJSON *object, const char *const *names, size_t count);
int SproutSyncInputJsonSafeInteger(const cJSON *item);
int SproutSyncInputJsonCopyNonblank(char *target, size_t capacity, const cJSON *item);

#endif
