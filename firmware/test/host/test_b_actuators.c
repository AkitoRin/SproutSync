#include <assert.h>
#include <stdio.h>
#include "sproutsync_actuators.h"
#include "wifiiot_gpio.h"
#include "wifiiot_gpio_ex.h"

typedef struct {
    char operation;
    unsigned int pin;
    unsigned int value;
} Operation;

static Operation calls[32];
static unsigned int count;
static unsigned int fail_at;

static unsigned int Record(char operation, unsigned int pin, unsigned int value)
{
    assert(count < sizeof(calls) / sizeof(calls[0]));
    calls[count++] = (Operation){operation, pin, value};
    return count == fail_at ? 1U : 0U;
}

unsigned int GpioInit(void) { return Record('I', 0, 0); }
unsigned int GpioSetDir(WifiIotGpioIdx pin, WifiIotGpioDir direction)
{ return Record('D', pin, direction); }
unsigned int IoSetPull(WifiIotIoName pin, WifiIotIoPull pull)
{ return Record('P', pin, pull); }
unsigned int IoSetFunc(WifiIotIoName pin, unsigned char function)
{ return Record('F', pin, function); }
unsigned int GpioSetOutputVal(WifiIotGpioIdx pin, WifiIotGpioValue value)
{ return Record('V', pin, value); }

static void Expect(unsigned int n, char operation, unsigned int pin, unsigned int value)
{
    assert(calls[n].operation == operation && calls[n].pin == pin && calls[n].value == value);
}

static void ExpectInit(unsigned int offset, WifiIotGpioIdx index, WifiIotIoName name,
    unsigned int function, int active_high)
{
    Expect(offset, 'D', index, WIFI_IOT_GPIO_DIR_IN);
    Expect(offset + 1U, 'P', name, active_high ? WIFI_IOT_IO_PULL_DOWN : WIFI_IOT_IO_PULL_UP);
    Expect(offset + 2U, 'F', name, function);
    Expect(offset + 3U, 'V', index, active_high ? WIFI_IOT_GPIO_VALUE0 : WIFI_IOT_GPIO_VALUE1);
    Expect(offset + 4U, 'D', index, WIFI_IOT_GPIO_DIR_OUT);
}

int main(void)
{
#if SPROUTSYNC_PUMP_RELAY_GPIO == 8
    const WifiIotIoName pump_name = WIFI_IOT_IO_NAME_GPIO_8;
    const WifiIotGpioIdx pump_index = WIFI_IOT_GPIO_IDX_8;
    const unsigned int pump_function = WIFI_IOT_IO_FUNC_GPIO_8_GPIO;
#else
    const WifiIotIoName pump_name = WIFI_IOT_IO_NAME_GPIO_6;
    const WifiIotGpioIdx pump_index = WIFI_IOT_GPIO_IDX_6;
    const unsigned int pump_function = WIFI_IOT_IO_FUNC_GPIO_6_GPIO;
#endif
    assert(SproutSyncActuatorsInit() == 0 && count == 11U);
    Expect(0, 'I', 0, 0);
    ExpectInit(1, pump_index, pump_name, pump_function, SPROUTSYNC_PUMP_RELAY_ACTIVE_HIGH);
    assert(WIFI_IOT_IO_FUNC_GPIO_14_GPIO == 4);
    ExpectInit(6, WIFI_IOT_GPIO_IDX_14, WIFI_IOT_IO_NAME_GPIO_14, WIFI_IOT_IO_FUNC_GPIO_14_GPIO,
        SPROUTSYNC_LIGHT_RELAY_ACTIVE_HIGH);
    assert(SproutSyncActuatorsWrite(SPROUTSYNC_RELAY_PUMP, 1) == 0);
    Expect(11, 'V', pump_index, SPROUTSYNC_PUMP_RELAY_ACTIVE_HIGH ? WIFI_IOT_GPIO_VALUE1 : WIFI_IOT_GPIO_VALUE0);
    assert(SproutSyncActuatorsWrite(SPROUTSYNC_RELAY_PUMP, 0) == 0);
    assert(SproutSyncActuatorsWrite(SPROUTSYNC_RELAY_LIGHT, 1) == 0);
    Expect(13, 'V', WIFI_IOT_GPIO_IDX_14,
        SPROUTSYNC_LIGHT_RELAY_ACTIVE_HIGH ? WIFI_IOT_GPIO_VALUE1 : WIFI_IOT_GPIO_VALUE0);
    fail_at = 15;
    assert(SproutSyncActuatorsWrite(SPROUTSYNC_RELAY_LIGHT, 0) != 0);
    Expect(15, 'D', WIFI_IOT_GPIO_IDX_14, WIFI_IOT_GPIO_DIR_IN);

    for (fail_at = 1U; fail_at <= 11U; ++fail_at) {
        unsigned int previous;
        count = 0U;
        assert(SproutSyncActuatorsInit() != 0);
        previous = count;
        assert(SproutSyncActuatorsWrite(SPROUTSYNC_RELAY_PUMP, 1) != 0);
        assert(SproutSyncActuatorsWrite(SPROUTSYNC_RELAY_LIGHT, 1) != 0);
        assert(count == previous);
    }
    printf("PASS B GPIO: K1 GPIO%d, K2 GPIO14 mux 4, OFF latch before OUT, polarity and every init error\n",
        SPROUTSYNC_PUMP_RELAY_GPIO);
    return 0;
}
