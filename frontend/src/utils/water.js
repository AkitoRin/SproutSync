export const DEFAULT_WATER_SECONDS = 5
export const WATER_PRESETS = [10, 30, 60]

// Keep the raw input until confirmation. Never round, clamp or truncate pasted text.
export function parseWaterSeconds(value) {
	if (typeof value === 'string' && /^[0-9]{1,2}$/.test(value)) value = Number(value)
	return Number.isInteger(value) && value >= 5 && value <= 60 ? value : null
}

export function waterProgress(command, now = Date.now()) {
	if (command.status === 'pending') return '等待 B 板受理'
	const ms = command.command?.data?.durationMs
	const started = Date.parse(command.ackedAt)
	if (!Number.isFinite(ms) || !Number.isFinite(started)) return 'B 板已受理'
	const left = Math.ceil((ms - Math.max(0, now - started)) / 1000)
	return left > 0 ? '预计剩余 ' + left + ' 秒' : '等待停泵回执'
}
