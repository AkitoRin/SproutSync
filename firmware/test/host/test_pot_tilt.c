#include <assert.h>
#include <math.h>
#include <stddef.h>
#include <stdio.h>
#include "sproutsync_pot_tilt.h"

#define TEST_TICK_FREQUENCY 100U
#define TEST_SAMPLE_TICKS 20U

static void ExpectRepeated(SproutSyncPotTiltTracker *tracker, uint32_t *tick, unsigned int count,
    double cosine, SproutSyncPotTiltState expected)
{
    for (unsigned int i = 0; i < count; ++i) {
        assert(SproutSyncPotTiltUpdate(tracker, cosine, 1, *tick, TEST_TICK_FREQUENCY) == expected);
        *tick += TEST_SAMPLE_TICKS;
    }
}

static double CosineToCalibratedUpright(double pitch_deg, double roll_deg)
{
    /* 2026-12-15 实机直立的八帧有效样本产生的平均单位向量。 */
    static const double reference[] = {-0.005379844407, 0.982795336531, -0.184619564962};
    const double to_radians = 0.017453292519943295;
    double pitch = pitch_deg * to_radians;
    double roll = roll_deg * to_radians;
    return -sin(pitch) * reference[0] + cos(pitch) * sin(roll) * reference[1] +
        cos(pitch) * cos(roll) * reference[2];
}

static void TestShortTiltAndDeadline(double upright, double tilted)
{
    SproutSyncPotTiltTracker tracker = {0};
    uint32_t tick = UINT32_MAX - 200U;

    ExpectRepeated(&tracker, &tick, 6U, 0.8, SPROUTSYNC_POT_TILT_UNKNOWN);
    ExpectRepeated(&tracker, &tick, 4U, upright, SPROUTSYNC_POT_TILT_UNKNOWN);
    ExpectRepeated(&tracker, &tick, 1U, upright, SPROUTSYNC_POT_TILT_UPRIGHT);
    assert(tracker.upright_ready);
    ExpectRepeated(&tracker, &tick, 1U, tilted, SPROUTSYNC_POT_TILT_UPRIGHT);
    assert(!tracker.upright_ready);
    ExpectRepeated(&tracker, &tick, 124U, tilted, SPROUTSYNC_POT_TILT_UPRIGHT);
    ExpectRepeated(&tracker, &tick, 4U, upright, SPROUTSYNC_POT_TILT_UPRIGHT);
    assert(!tracker.upright_ready);
    ExpectRepeated(&tracker, &tick, 1U, upright, SPROUTSYNC_POT_TILT_UPRIGHT);
    assert(tracker.upright_ready);
    tick += 100U;
    ExpectRepeated(&tracker, &tick, 1U, upright, SPROUTSYNC_POT_TILT_UPRIGHT);
    assert(!tracker.upright_ready);
    ExpectRepeated(&tracker, &tick, 4U, upright, SPROUTSYNC_POT_TILT_UPRIGHT);
    assert(tracker.upright_ready);
    ExpectRepeated(&tracker, &tick, 1U, 0.8, SPROUTSYNC_POT_TILT_UPRIGHT);
    assert(!tracker.upright_ready);

    uint32_t start = tick;
    ExpectRepeated(&tracker, &tick, 125U, tilted, SPROUTSYNC_POT_TILT_UPRIGHT);
    assert((uint32_t)(tick - start) == 2500U);
    assert(SproutSyncPotTiltUpdate(&tracker, tilted, 1, tick - 1U, TEST_TICK_FREQUENCY) ==
        SPROUTSYNC_POT_TILT_UPRIGHT);
    ExpectRepeated(&tracker, &tick, 1U, tilted, SPROUTSYNC_POT_TILT_TIPPED);

    ExpectRepeated(&tracker, &tick, 8U, 0.8, SPROUTSYNC_POT_TILT_TIPPED);
    ExpectRepeated(&tracker, &tick, 4U, upright, SPROUTSYNC_POT_TILT_TIPPED);
    assert(SproutSyncPotTiltUpdate(&tracker, NAN, 1, tick, TEST_TICK_FREQUENCY) == SPROUTSYNC_POT_TILT_TIPPED);
    tick += TEST_SAMPLE_TICKS;
    ExpectRepeated(&tracker, &tick, 4U, upright, SPROUTSYNC_POT_TILT_TIPPED);
    ExpectRepeated(&tracker, &tick, 1U, upright, SPROUTSYNC_POT_TILT_UPRIGHT);
}

static void TestInterruptedTilt(double tilted)
{
    SproutSyncPotTiltTracker tracker = {0};
    uint32_t tick = 0U;

    ExpectRepeated(&tracker, &tick, 125U, tilted, SPROUTSYNC_POT_TILT_UNKNOWN);
    assert(SproutSyncPotTiltUpdate(&tracker, tilted, 0, tick, TEST_TICK_FREQUENCY) == SPROUTSYNC_POT_TILT_UNKNOWN);
    tick += TEST_SAMPLE_TICKS;
    ExpectRepeated(&tracker, &tick, 125U, tilted, SPROUTSYNC_POT_TILT_UNKNOWN);
    ExpectRepeated(&tracker, &tick, 1U, 0.8, SPROUTSYNC_POT_TILT_UNKNOWN);

    ExpectRepeated(&tracker, &tick, 125U, tilted, SPROUTSYNC_POT_TILT_UNKNOWN);
    tick += 100U; /* Extra missing samples just before the expiry. */
    ExpectRepeated(&tracker, &tick, 125U, tilted, SPROUTSYNC_POT_TILT_UNKNOWN);
    ExpectRepeated(&tracker, &tick, 1U, tilted, SPROUTSYNC_POT_TILT_TIPPED);
}

static void TestTippedAtBootAcrossRollover(void)
{
    SproutSyncPotTiltTracker tracker = {0};
    uint32_t tick = UINT32_MAX - 500U;

    ExpectRepeated(&tracker, &tick, 125U, -1.0, SPROUTSYNC_POT_TILT_UNKNOWN);
    ExpectRepeated(&tracker, &tick, 1U, -1.0, SPROUTSYNC_POT_TILT_TIPPED);
}

int main(void)
{
    double upright = CosineToCalibratedUpright(0.34, 100.6);
    double tilted = CosineToCalibratedUpright(59.26, 24.65);
    double roll_positive_wrap = CosineToCalibratedUpright(0.7, 180.0);
    double roll_negative_wrap = CosineToCalibratedUpright(0.7, -180.0);
    assert(upright > 0.999 && upright <= 1.0);
    assert(tilted > 0.12 && tilted < 0.14);
    assert(fabs(roll_positive_wrap - roll_negative_wrap) < 1e-12);
    assert(SproutSyncPotTiltUpdate(NULL, upright, 1, 0U, TEST_TICK_FREQUENCY) == SPROUTSYNC_POT_TILT_UNKNOWN);

    TestShortTiltAndDeadline(upright, tilted);
    TestInterruptedTilt(tilted);
    TestTippedAtBootAcrossRollover();
    puts("PASS pot tilt: full 25-second dwell, brief tilt, sample gap, hysteresis and tick rollover");
    return 0;
}
