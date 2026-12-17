/** 主机 I2C 寄存器替身：验证 MPU6050 错误路径与倾角计算，不代表实机传感器验收。 */
#include <assert.h>
#include <math.h>
#include <stdio.h>
#include <string.h>
#define usleep HostSleep
#include "../../applications/SproutSync/boards/e53_sc2/sproutsync_mpu6050.c"
#undef usleep

static unsigned char registers[128];
static I2CResetFunc signal_bus_fault;
static int operations, failure_operation = -1, gpio_calls, init_calls, reset_writes, hidden_read_fault;
int HostSleep(unsigned int microseconds) { assert(microseconds == 100000U); return 0; }
unsigned int GpioInit(void) { ++gpio_calls; return ++operations == failure_operation ? 1U : 0U; }
unsigned int IoSetFunc(WifiIotIoName pin, unsigned char function)
{
    assert((pin == WIFI_IOT_IO_NAME_GPIO_0 && function == WIFI_IOT_IO_FUNC_GPIO_0_I2C1_SDA) ||
        (pin == WIFI_IOT_IO_NAME_GPIO_1 && function == WIFI_IOT_IO_FUNC_GPIO_1_I2C1_SCL));
    return ++operations == failure_operation ? 1U : 0U;
}
unsigned int I2cInit(WifiIotI2cIdx id, unsigned int baudrate)
{
    assert(id == WIFI_IOT_I2C_IDX_1 && baudrate == 100000U);
    ++init_calls;
    return ++operations == failure_operation ? 1U : 0U;
}
unsigned int I2cSetBaudrate(WifiIotI2cIdx id, unsigned int baudrate)
{
    assert(id == WIFI_IOT_I2C_IDX_1 && baudrate == 100000U);
    return ++operations == failure_operation ? 1U : 0U;
}
void I2cRegisterResetBusFunc(WifiIotI2cIdx id, WifiIotI2cFunc callbacks)
{
    assert(id == WIFI_IOT_I2C_IDX_1 && callbacks.resetFunc != NULL);
    signal_bus_fault = callbacks.resetFunc;
}
unsigned int I2cWrite(WifiIotI2cIdx id, unsigned short address, const WifiIotI2cData *data)
{
    assert(id == WIFI_IOT_I2C_IDX_1 && address == 0xd0U && data->sendLen == 2U);
    if (++operations == failure_operation) return 1;
    if (data->sendBuf[0] == 0x6bU && data->sendBuf[1] == 0x80U) ++reset_writes;
    registers[data->sendBuf[0]] = data->sendBuf[1];
    return 0;
}
unsigned int I2cWriteread(WifiIotI2cIdx id, unsigned short address, const WifiIotI2cData *data)
{
    assert(id == WIFI_IOT_I2C_IDX_1 && address == 0xd0U && data->sendLen == 1U);
    if (++operations == failure_operation) return 1;
    memcpy(data->receiveBuf, registers + data->sendBuf[0], data->receiveLen);
    /* 固定 SDK 即使本次读失败也可能返回 0，甚至已填入部分字节。 */
    if (hidden_read_fault && data->receiveLen == 6U) signal_bus_fault();
    return 0;
}
static void Reset(void)
{
    memset(registers, 0, sizeof(registers));
    registers[0x75] = 0x68;
    signal_bus_fault = NULL;
    operations = gpio_calls = init_calls = reset_writes = hidden_read_fault = 0;
    gpio_ready = bus_ready = sensor_ready = transfer_failed = 0;
    failure_operation = -1;
}
static void TestZBiasCorrection(void)
{
    const int16_t bias = -5802;
    const int16_t face_samples[][3] = {{-2086, 2186, 10440}, {-460, 1184, -22700}};
    const int16_t tilted[3] = {0, 11585, 5783};
    const int16_t fast_motion[3] = {-17926, 5344, -18690};
    const int16_t saturated[3] = {0, 0, INT16_MIN};
    float pitch, roll;
    for (size_t i = 0; i < sizeof(face_samples) / sizeof(face_samples[0]); ++i) {
        assert(EstimateTiltWithZBias(face_samples[i], 0, &pitch, &roll) == SPROUTSYNC_MPU6050_ACCEL_RANGE);
        assert(EstimateTiltWithZBias(face_samples[i], bias, &pitch, &roll) == SPROUTSYNC_MPU6050_OK);
    }
    assert(EstimateTiltWithZBias(tilted, bias, &pitch, &roll) == SPROUTSYNC_MPU6050_OK);
    assert(fabsf(pitch) < 0.01f && fabsf(roll - 45.0f) < 0.01f);
    assert(EstimateTiltWithZBias(fast_motion, bias, &pitch, &roll) == SPROUTSYNC_MPU6050_ACCEL_RANGE);
    assert(EstimateTiltWithZBias(saturated, bias, &pitch, &roll) == SPROUTSYNC_MPU6050_ACCEL_SATURATED);
}

int main(void)
{
    SproutSyncMpu6050Sample sample;
    float pitch, roll;
    int16_t axes[3] = {0, 0, 16384};
    /* 对照主机标准 atan2，覆盖四象限、轴向、零值及极端分量比例。 */
    const double components[] = {-1.0, -0.000001, 0.0, 0.000001, 1.0};
    for (size_t i = 0; i < sizeof(components) / sizeof(components[0]); ++i) {
        for (size_t j = 0; j < sizeof(components) / sizeof(components[0]); ++j) {
            assert(fabs(TiltAngle(components[i], components[j]) -
                atan2(components[i], components[j])) < 1e-12);
        }
    }
    assert(SproutSyncMpu6050EstimateTilt(axes, &pitch, &roll) == 0);
    assert(fabsf(pitch) < 0.01f && fabsf(roll) < 0.01f);
    axes[0] = -11585; axes[2] = 11585;
    assert(SproutSyncMpu6050EstimateTilt(axes, &pitch, &roll) == 0 && fabsf(pitch - 45.0f) < 0.01f);
    axes[0] = axes[2] = 0; axes[1] = 16384;
    assert(SproutSyncMpu6050EstimateTilt(axes, &pitch, &roll) == 0 && fabsf(roll - 90.0f) < 0.01f);
    memset(axes, 0, sizeof(axes));
    assert(SproutSyncMpu6050EstimateTilt(axes, &pitch, &roll) == SPROUTSYNC_MPU6050_ACCEL_RANGE);
    axes[2] = 12287;
    assert(SproutSyncMpu6050EstimateTilt(axes, &pitch, &roll) == SPROUTSYNC_MPU6050_ACCEL_RANGE);
    axes[2] = 12288;
    assert(SproutSyncMpu6050EstimateTilt(axes, &pitch, &roll) == SPROUTSYNC_MPU6050_OK);
    axes[2] = 20480;
    assert(SproutSyncMpu6050EstimateTilt(axes, &pitch, &roll) == SPROUTSYNC_MPU6050_OK);
    axes[2] = 20481;
    assert(SproutSyncMpu6050EstimateTilt(axes, &pitch, &roll) == SPROUTSYNC_MPU6050_ACCEL_RANGE);
    axes[2] = 32767;
    assert(SproutSyncMpu6050EstimateTilt(axes, &pitch, &roll) == SPROUTSYNC_MPU6050_ACCEL_SATURATED);
    assert(SproutSyncMpu6050Read(NULL) == SPROUTSYNC_MPU6050_BAD_ARGUMENT);
    Reset(); assert(SproutSyncMpu6050Init() == 0);
    int initialization_operations = operations;
    registers[0x3f] = 0x40; /* Z=16384，大端数值。 */
    assert(SproutSyncMpu6050Read(&sample) == 0 && sample.accel[2] == 16384);
    registers[0x3b] = 0xc0; registers[0x3f] = 0;
    assert(SproutSyncMpu6050Read(&sample) == 0 && sample.accel[0] == -16384);
    registers[0x3b] = 0x08;
    assert(SproutSyncMpu6050Read(&sample) == SPROUTSYNC_MPU6050_ACCEL_RANGE);
    assert(sensor_ready && sample.accel[0] == 2048);
    registers[0x3b] = 0xc0;
    assert(SproutSyncMpu6050Read(&sample) == SPROUTSYNC_MPU6050_OK && reset_writes == 1);
    failure_operation = operations + 1;
    assert(SproutSyncMpu6050Read(&sample) == SPROUTSYNC_MPU6050_I2C_ERROR && !sensor_ready);
    failure_operation = -1;
    assert(SproutSyncMpu6050Read(&sample) == SPROUTSYNC_MPU6050_OK && reset_writes == 2 && init_calls == 1);
    hidden_read_fault = 1;
    assert(SproutSyncMpu6050Read(&sample) == SPROUTSYNC_MPU6050_I2C_ERROR);
    assert(sample.accel[0] == 0 && !sensor_ready);
    hidden_read_fault = 0;
    assert(SproutSyncMpu6050Read(&sample) == SPROUTSYNC_MPU6050_OK && reset_writes == 3 && init_calls == 1);
    Reset(); registers[0x75] = 0;
    assert(SproutSyncMpu6050Init() == -1);
    for (int fail = 1; fail <= initialization_operations; ++fail) {
        Reset(); failure_operation = fail;
        assert(SproutSyncMpu6050Init() == -1 && !sensor_ready);
    }
    Reset();
    failure_operation = 2;
    assert(SproutSyncMpu6050Init() == -1 && gpio_calls == 1);
    failure_operation = -1;
    assert(SproutSyncMpu6050Init() == 0 && gpio_calls == 1);
    TestZBiasCorrection();

    /* One upright and one side frame from the installed SC2 after applying Z bias. */
    const double upright[3] = {-0.005379844, 0.982795337, -0.184619565};
    const int16_t measured_upright[3] = {-98, 15982, -8768};
    const int16_t measured_side[3] = {-13386, 3304, 1394};
    assert(GravityCosineWithZBias(measured_upright, upright, -5802) > 0.999);
    double aligned = GravityCosineWithZBias(measured_side, upright, -5802);
    assert(aligned > 0.12 && aligned < 0.14);
    puts("PASS MPU6050: I2C setup, signed samples, bus failure recovery, tilt, range and Z bias");
    return 0;
}
