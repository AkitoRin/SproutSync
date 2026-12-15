/**
 * 时间 / 数值格式化
 * 界面文案口语化，这里只做展示层格式化。
 */

/** 格式化相处天数 */
export function daysText(days) {
	return '陪你 ' + days + ' 天啦'
}

/** 调试页用：状态机阶段友好名（正式界面不出现） */
export function fsmLabel(phase) {
	const map = {
		IDLE: '待命',
		CONFIRMING: '确认中',
		WAITING: '等待回应',
		DONE: '已完成'
	}
	return map[phase] || phase
}

/** 质量枚举友好名 */
export function qualityLabel(key) {
	const map = {
		ok: '正常',
		stale: '已离线',
		offline: '未上线',
		invalid: '无效',
		not_installed: '未安装',
		calibrating: '校准中'
	}
	return map[key] || key
}

/** 板级离线标签，区分曾上报与尚未观测到的节点。 */
export function offlineNodeLabel(nodeId, node) {
	return node?.hasHistory ? `板 ${nodeId} 离线` : qualityLabel('offline')
}

export function clockTime(value) {
	if (value == null) return ''
	const date = new Date(value)
	if (Number.isNaN(date.getTime())) return ''
	return [date.getHours(), date.getMinutes(), date.getSeconds()]
		.map((part) => String(part).padStart(2, '0'))
		.join(':')
}

/** 数值安全显示：null / undefined 显示破折号 */
export function num(value) {
	return (value === null || value === undefined) ? '—' : String(value)
}
