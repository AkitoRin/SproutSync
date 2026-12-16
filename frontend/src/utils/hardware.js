import {
	fetchCommandById,
	formatCommandReason,
	issueLightCommand,
	issueStopCommand,
	issueWaterCommand
} from '../api/account.js'

export const HARDWARE_ACTIONS = [
	{ key: 'water', label: '定量浇水', labLabel: '点动试水 2s' },
	{ key: 'lightOn', label: '开启补光', labLabel: '开补光灯' },
	{ key: 'lightOff', label: '关闭补光', labLabel: '关补光灯' },
	{ key: 'autoLight', label: '恢复自动补光' },
	{ key: 'stop', label: '紧急停机' },
	{ key: 'resume', label: '解除急停' }
]

export function canOperateBoardB(user, chamber, authMethod = user?.authMethod) {
	return Boolean(user && !user.isDemo && authMethod !== 'DEMO' &&
		chamber?.source === 'REAL' && chamber.id === 'SS-CHAMBER-B01')
}

export function sendHardwareAction(action, { origin, durationMs }) {
	switch (action) {
		case 'water':
			return issueWaterCommand(durationMs === undefined ? { origin } : { durationMs, origin })
		case 'lightOn':
		case 'lightOff':
			return issueLightCommand({ lightOn: action === 'lightOn', origin })
		case 'autoLight':
			return issueLightCommand({ lightOn: false, autoResume: true, origin })
		case 'stop':
		case 'resume':
			return issueStopCommand({ resume: action === 'resume', origin })
		default:
			throw new Error('未知的硬件操作')
	}
}

export function isCommandInProgress(command) {
	return ['pending', 'accepted', 'running'].includes(command?.status)
}

export async function waitForCommandReceipt(command, shouldContinue) {
	let latest = command
	for (let attempt = 0; attempt < 2 && latest.requestId && isCommandInProgress(latest); attempt++) {
		await new Promise((resolve) => setTimeout(resolve, 1300))
		if (!shouldContinue()) break
		try {
			latest = await fetchCommandById(latest.requestId)
		} catch (error) {
			// 保留已经收到的回执，查询失败时不重复下发指令。
			if (error.statusCode === 401) break
		}
	}
	return latest
}

export function formatCommandStatus(status) {
	return {
		pending: '等待 B 板回执',
		accepted: 'B 板已受理',
		running: 'B 板执行中',
		completed: '已完成',
		rejected: 'B 板已拒绝',
		failed: '执行失败'
	}[status] || '回执状态未知'
}

export function formatCommandReceipt(command) {
	const duration = Number.isFinite(command.actualDurationMs)
		? `实测 ${(command.actualDurationMs / 1000).toFixed(1)} 秒`
		: ''
	return [formatCommandStatus(command.status), formatCommandReason(command.reasonCode), duration]
		.filter(Boolean).join(' · ')
}

export function formatHardwareError(error, fallback) {
	const code = error?.payload?.reasonCode || error?.code
	const reason = formatCommandReason(code)
	return (reason && reason !== code ? reason : '') || error?.message || fallback
}

export function formatSessionConfirmation(results = []) {
	const confirmed = results.filter((result) => result.confirmed).map((result) => result.nodeId)
	const unconfirmed = results.filter((result) => !result.confirmed &&
		(result.reason || result.outcome) !== 'no_fresh_candidate').map((result) => result.nodeId)
	const messages = []
	if (confirmed.length) messages.push(`已确认板 ${confirmed.join('、')} 的新会话`)
	if (unconfirmed.length) messages.push(`板 ${unconfirmed.join('、')} 会话仍待确认`)
	return messages.join(' · ') || '暂无可确认的开发板新会话'
}

export function formatCommandAction(record) {
	const data = record.command?.data
	switch (record.action) {
		case 'WATER_ONCE': return '定量浇水'
		case 'SET_LIGHT': return data?.lightOn ? '开启补光' : '关闭补光'
		case 'STOP_ALL': return '紧急停机'
		case 'UPDATE_CONFIG':
			if (data?.config?.clearStop) return '解除急停'
			if (data?.config?.autoLight) return '恢复自动补光'
			if (data?.config?.acceptNewSessions) return '同步开发板会话'
			return '更新守护配置'
		default: return record.action || '硬件指令'
	}
}
