import { DEFAULT_WATER_SECONDS, WATER_PRESETS, parseWaterSeconds } from './water.js'

export const DEFAULT_CARE_RULES = {
	luxLowThreshold: 2000,
	soilDryThresholdPct: 30,
	waterDurationSec: DEFAULT_WATER_SECONDS,
	waterCooldownSec: 60
}

export const CARE_RULE_SPECS = [
	{
		key: 'luxLowThreshold',
		label: '柔和补光参考线',
		hint: '低于此光照时提示补光',
		unit: 'lx',
		min: 50,
		max: 5000,
		step: 50,
		coarseStep: 250,
		coarseFrom: 500,
		defaultVal: 2000,
		presets: [50, 1000, 2000, 3000],
		safetyNote: '室内暗环境展示可调低至 50 lx；耐阴观叶植物日常推荐 1500–2500 lx，喜阳多肉可调至 3500 lx 以上。'
	},
	{
		key: 'soilDryThresholdPct',
		label: '土壤偏干提醒线',
		hint: '低于此湿度提示补水',
		unit: '%',
		min: 15,
		max: 60,
		step: 5,
		defaultVal: 30,
		presets: [20, 30, 40, 50],
		safetyNote: '绿萝/常春藤推荐 30%；多肉可调低至 20%，蕨类/喜湿盆栽可调至 45%。'
	},
	{
		key: 'waterDurationSec',
		label: '自动浇水时长',
		hint: '每次自动浇水的时长，手动浇水可单独调整',
		unit: '秒',
		min: 5,
		max: 60,
		step: 1,
		defaultVal: DEFAULT_WATER_SECONDS,
		presets: WATER_PRESETS,
		safetyNote: '默认 5 秒。B 板最长运行 60 秒，触发保护会提前停泵。'
	},
	{
		key: 'waterCooldownSec',
		label: '浇水保护间隔',
		hint: '防止短时间重复浇水（不可低于 1 分钟）',
		unit: '分钟',
		displayScale: 60,
		min: 60,
		max: 600,
		step: 60,
		defaultVal: 60,
		presets: [60, 120, 300, 600],
		safetyNote: '受节点 B 固件 1 分钟最小冷却保护限制，可设为 1–10 分钟防止短时间重复浇水。'
	}
]

function normalizeSteppedInt(raw, { min, max, step, fallback }) {
	const n = Number(raw)
	if (!Number.isFinite(n)) return fallback
	const clamped = Math.min(max, Math.max(min, Math.round(n / step) * step))
	return Math.min(max, Math.max(min, clamped))
}

export function normalizeCareRules(values) {
	const raw = values || {}
	const luxSpec = CARE_RULE_SPECS[0]
	const soilSpec = CARE_RULE_SPECS[1]
	const coolSpec = CARE_RULE_SPECS[3]
	return {
		luxLowThreshold: normalizeSteppedInt(raw.luxLowThreshold, {
			min: luxSpec.min,
			max: luxSpec.max,
			step: luxSpec.step,
			fallback: DEFAULT_CARE_RULES.luxLowThreshold
		}),
		soilDryThresholdPct: normalizeSteppedInt(raw.soilDryThresholdPct, {
			min: soilSpec.min,
			max: soilSpec.max,
			step: soilSpec.step,
			fallback: DEFAULT_CARE_RULES.soilDryThresholdPct
		}),
		waterDurationSec: parseWaterSeconds(raw.waterDurationSec) ?? DEFAULT_WATER_SECONDS,
		waterCooldownSec: normalizeSteppedInt(raw.waterCooldownSec, {
			min: coolSpec.min,
			max: coolSpec.max,
			step: coolSpec.step,
			fallback: DEFAULT_CARE_RULES.waterCooldownSec
		})
	}
}

export function formatRuleValue(spec, rawVal) {
	const v = Number(rawVal != null ? rawVal : spec.defaultVal)
	if (spec.displayScale) {
		return `${Math.round(v / spec.displayScale)} ${spec.unit}`
	}
	return `${v} ${spec.unit}`
}

export function isDefaultCareRules(values) {
	if (!values) return true
	return CARE_RULE_SPECS.every((s) => Number(values[s.key]) === s.defaultVal)
}

/**
 * 规则微调步进：
 * - 普通规则按固定 spec.step 增减；
 * - 配置了 coarseFrom / coarseStep 的规则（如光照 50–500 lx 细调 50 lx、500–5000 lx 粗调 250 lx）
 *   同时兼顾低照度室内精确调节与常规档位快速跨越。
 */
export function stepCareRuleValue(spec, currentVal, dir) {
	if (!spec || !dir) return null
	const cur = Number.isFinite(Number(currentVal)) ? Number(currentVal) : spec.defaultVal
	if (spec.coarseStep && spec.coarseFrom != null) {
		if (dir > 0) {
			if (cur >= spec.max) return null
			if (cur < spec.coarseFrom) {
				const stepped = Math.round((cur + spec.step) / spec.step) * spec.step
				return Math.min(spec.coarseFrom, stepped)
			}
			const nextCoarse = (Math.floor(cur / spec.coarseStep) + 1) * spec.coarseStep
			return Math.min(spec.max, nextCoarse)
		}
		if (cur <= spec.min) return null
		if (cur <= spec.coarseFrom) {
			const stepped = Math.round((cur - spec.step) / spec.step) * spec.step
			return Math.max(spec.min, stepped)
		}
		const prevCoarse = (Math.ceil(cur / spec.coarseStep) - 1) * spec.coarseStep
		return Math.max(spec.coarseFrom, prevCoarse)
	}
	const next = cur + dir * spec.step
	if (next < spec.min || next > spec.max) return null
	return next
}
