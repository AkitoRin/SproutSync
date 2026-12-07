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
		stale: '陈旧',
		invalid: '无效',
		not_installed: '未安装',
		calibrating: '校准中'
	}
	return map[key] || key
}

/** 数值安全显示：null / undefined 显示破折号 */
export function num(value) {
	return (value === null || value === undefined) ? '—' : String(value)
}
