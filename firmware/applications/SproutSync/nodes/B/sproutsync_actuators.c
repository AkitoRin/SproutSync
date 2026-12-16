#include "sproutsync_private_config.h"

#if defined(SPROUTSYNC_NODE_PROFILE_B)
#include "sproutsync_actuators.h"
#include "wifiiot_gpio.h"
#include "wifiiot_gpio_ex.h"

#if SPROUTSYNC_PUMP_RELAY_GPIO == SPROUTSYNC_LIGHT_RELAY_GPIO
#error "K1 and K2 must use different GPIO pins"
#endif
#if (SPROUTSYNC_PUMP_RELAY_ACTIVE_HIGH != 0 && SPROUTSYNC_PUMP_RELAY_ACTIVE_HIGH != 1) || \
    (SPROUTSYNC_LIGHT_RELAY_ACTIVE_HIGH != 0 && SPROUTSYNC_LIGHT_RELAY_ACTIVE_HIGH != 1)
#error "Relay polarity must be 0 or 1"
#endif

#define RELAY_PIN(pin, active_high) RELAY_PIN_IMPL(pin, active_high)
#define RELAY_PIN_IMPL(pin, active_high) \
    { WIFI_IOT_IO_NAME_GPIO_##pin, WIFI_IOT_GPIO_IDX_##pin, WIFI_IOT_IO_FUNC_GPIO_##pin##_GPIO, active_high }

typedef struct {
    WifiIotIoName name;
    WifiIotGpioIdx index;
    unsigned char function;
    int active_high;
} RelayPin;

static const RelayPin pins[] = {
    RELAY_PIN(SPROUTSYNC_PUMP_RELAY_GPIO, SPROUTSYNC_PUMP_RELAY_ACTIVE_HIGH),
    RELAY_PIN(SPROUTSYNC_LIGHT_RELAY_GPIO, SPROUTSYNC_LIGHT_RELAY_ACTIVE_HIGH)
};
static int initialized;

static WifiIotGpioValue PinValue(const RelayPin *pin, int on)
{
    return on == pin->active_high ? WIFI_IOT_GPIO_VALUE1 : WIFI_IOT_GPIO_VALUE0;
}

static int InitPin(const RelayPin *pin)
{
    if (GpioSetDir(pin->index, WIFI_IOT_GPIO_DIR_IN) != 0U ||
        IoSetPull(pin->name, pin->active_high ? WIFI_IOT_IO_PULL_DOWN : WIFI_IOT_IO_PULL_UP) != 0U ||
        IoSetFunc(pin->name, pin->function) != 0U ||
        GpioSetOutputVal(pin->index, PinValue(pin, 0)) != 0U) return -1;
    if (GpioSetDir(pin->index, WIFI_IOT_GPIO_DIR_OUT) == 0U) return 0;

    (void)GpioSetDir(pin->index, WIFI_IOT_GPIO_DIR_IN);
    return -1;
}

int SproutSyncActuatorsInit(void)
{
    int pump;
    int light;
    initialized = 0;
    if (GpioInit() != 0U) return -1;
    pump = InitPin(&pins[SPROUTSYNC_RELAY_PUMP]);
    light = InitPin(&pins[SPROUTSYNC_RELAY_LIGHT]);
    initialized = pump == 0 && light == 0;
    return initialized ? 0 : -1;
}

int SproutSyncActuatorsWrite(SproutSyncRelay relay, int on)
{
    const RelayPin *pin = &pins[relay];
    if (!initialized) return -1;
    if (GpioSetOutputVal(pin->index, PinValue(pin, on)) == 0U) return 0;
    if (!on) (void)GpioSetDir(pin->index, WIFI_IOT_GPIO_DIR_IN);
    return -1;
}
#endif
