import assert from 'node:assert/strict'
import test from 'node:test'
import {
  CARE_RULE_SPECS,
  DEFAULT_CARE_RULES,
  normalizeCareRules,
  stepCareRuleValue
} from '../src/utils/care-rules.js'

const luxSpec = CARE_RULE_SPECS.find((item) => item.key === 'luxLowThreshold')

test('luxLowThreshold allows 50..5000 lx with 50 lx preset and adaptive stepping', () => {
  assert.equal(DEFAULT_CARE_RULES.luxLowThreshold, 2000)
  assert.equal(luxSpec.min, 50)
  assert.equal(luxSpec.max, 5000)
  assert.equal(luxSpec.step, 50)
  assert.ok(luxSpec.presets.includes(50))

  // 从 500 向下进入暗环境区间：每次 50 lx
  assert.equal(stepCareRuleValue(luxSpec, 500, -1), 450)
  assert.equal(stepCareRuleValue(luxSpec, 100, -1), 50)
  assert.equal(stepCareRuleValue(luxSpec, 50, -1), null)

  // 从 50 向上：500 以下按 50 lx，500 以上按 250 lx
  assert.equal(stepCareRuleValue(luxSpec, 50, 1), 100)
  assert.equal(stepCareRuleValue(luxSpec, 450, 1), 500)
  assert.equal(stepCareRuleValue(luxSpec, 500, 1), 750)
  assert.equal(stepCareRuleValue(luxSpec, 750, -1), 500)
  assert.equal(stepCareRuleValue(luxSpec, 600, -1), 500)
  assert.equal(stepCareRuleValue(luxSpec, 600, 1), 750)
  assert.equal(stepCareRuleValue(luxSpec, 5000, 1), null)
})

test('normalizeCareRules clamps luxLowThreshold within 50..5000 on 50 lx grid', () => {
  assert.equal(normalizeCareRules({ luxLowThreshold: 50 }).luxLowThreshold, 50)
  assert.equal(normalizeCareRules({ luxLowThreshold: 120 }).luxLowThreshold, 100)
  assert.equal(normalizeCareRules({ luxLowThreshold: 20 }).luxLowThreshold, 50)
  assert.equal(normalizeCareRules({ luxLowThreshold: 6000 }).luxLowThreshold, 5000)
  assert.equal(normalizeCareRules({}).luxLowThreshold, 2000)
})
