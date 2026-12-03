/**
 * 状态模型：传感器 → 业务状态推导 → 植物表现
 * 纯函数，无 UI、无定时器；定时器句柄由页面持有并在 onUnload 清理。
 */
import { PLANT_STATES } from './mock.js'

/** 植物状态派生（优先级从高到低）
 * 1. coverState === 'OPEN'           → maint
 * 2. soilStatus === 'dry'            → thirsty
 * 3. luxStatus === 'low' && 土壤 ok   → lowLight
 * 4. 其余                             → happy
 * sleeping 不由传感器派生，仅手动触发。
 */
export function derivePlantState(sensor, manualState) {
	if (manualState === 'sleeping') return 'sleeping'
	if (sensor.coverState === 'OPEN') return 'maint'
	if (sensor.soilStatus === 'dry') return 'thirsty'
	if (sensor.luxStatus === 'low' && sensor.soilStatus === 'ok') return 'lowLight'
	return 'happy'
}

/** 浇水按钮可用性（按序判断） */
export function deriveWaterButton(stateKey, soilStatus) {
	if (stateKey === 'maint') {
		return { enabled: false, reason: '维护中，暂不可浇水' }
	}
	if (stateKey === 'sleeping') {
		return { enabled: false, reason: '植物休眠中，明天再浇吧' }
	}
	if (soilStatus === 'wet') {
		return { enabled: false, reason: '土壤已经很湿啦' }
	}
	return { enabled: true, reason: '' }
}

/** 取状态展示信息（表情 / 文案 / 标签）—— 表现层用 */
export function getPresentation(stateKey) {
	return PLANT_STATES[stateKey] || PLANT_STATES.happy
}

/** 浇水状态机常量与转移
 * IDLE →(点浇水,可用)→ CONFIRMING
 * CONFIRMING →(确认)→ WAITING →(2s)→ DONE →(1.5s)→ IDLE
 * CONFIRMING →(取消)→ IDLE
 */
export const WATER_FSM = {
	IDLE: 'IDLE',
	CONFIRMING: 'CONFIRMING',
	WAITING: 'WAITING',
	DONE: 'DONE'
}

export const WATER_WAIT_MS = 2000
export const WATER_DONE_MS = 1500

/** 状态机合法转移表（页面调用前可校验，防重复触发） */
export const WATER_TRANSITIONS = {
	IDLE: ['CONFIRMING'],
	CONFIRMING: ['IDLE', 'WAITING'],
	WAITING: ['DONE'],
	DONE: ['IDLE']
}

export function canTransition(from, to) {
	return (WATER_TRANSITIONS[from] || []).indexOf(to) !== -1
}

/* ===== 成长阶段（与情绪状态正交）=====
   发芽 0-2 天 / 成长 3-9 天 / 成熟 10 天以上
*/
export const STAGES = ['sprout', 'grow', 'mature']
export const STAGE_LABELS = { sprout: '发芽', grow: '成长', mature: '成熟' }

export function deriveStage(days) {
	const d = Number(days) || 0
	if (d < 3) return 'sprout'
	if (d < 10) return 'grow'
	return 'mature'
}

/** 下一个阶段（调试页轮换用） */
export function nextStage(cur) {
	const i = STAGES.indexOf(cur)
	return STAGES[(i + 1) % STAGES.length]
}
