/** 仅供未执行的遥测编码函数完成主机编译检查。 */
#ifndef SPROUTSYNC_HOST_CJSON_H
#define SPROUTSYNC_HOST_CJSON_H
typedef struct cJSON cJSON;
cJSON *cJSON_CreateObject(void);
cJSON *cJSON_AddNumberToObject(cJSON *object, const char *name, double number);
cJSON *cJSON_AddStringToObject(cJSON *object, const char *name, const char *value);
cJSON *cJSON_AddNullToObject(cJSON *object, const char *name);
cJSON *cJSON_AddObjectToObject(cJSON *object, const char *name);
int cJSON_AddItemToObject(cJSON *object, const char *name, cJSON *item);
char *cJSON_PrintUnformatted(const cJSON *object);
void cJSON_free(void *object);
void cJSON_Delete(cJSON *object);
#endif
