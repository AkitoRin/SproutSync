/**
 * 养护事件归一化、时间显示与台账分类筛选工具
 * 供「记录」页与独立「养护事件台账」页复用，避免重复逻辑。
 */

const CHINA_OFFSET_MS = 8 * 60 * 60 * 1000
const DAY_MS = 24 * 60 * 60 * 1000

const CATEGORY_MAP = {
	watering: 'watering',
	pump: 'watering',
	lighting: 'lighting',
	cover: 'guard',
	tilt: 'guard',
	protection: 'guard',
	alert: 'guard'
}

const ORIGIN_TAGS = {
	MP: '小程序操作',
	WEB: '网页操作',
	STATE: '设备变化',
	EVENT: '设备事件',
	SYSTEM: '系统'
}

function chinaDayNum(ms) {
	return Math.floor((ms + CHINA_OFFSET_MS) / DAY_MS)
}

/** 将 ISO 时间戳格式化为友好相对时间（今天 HH:MM / 昨天 HH:MM / MM-DD HH:MM） */
export function formatEventTime(iso, nowMs = Date.now()) {
	if (!iso) return '--:--'
	const ts = typeof iso === 'number' ? iso : Date.parse(iso)
	if (!Number.isFinite(ts)) return '--:--'
	const d = new Date(ts + CHINA_OFFSET_MS)
	const pad = (n) => (n < 10 ? '0' + n : '' + n)
	const hhmm = `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`
	const diffDays = chinaDayNum(nowMs) - chinaDayNum(ts)
	if (diffDays === 0) return `今天 ${hhmm}`
	if (diffDays === 1) return `昨天 ${hhmm}`
	return `${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${hhmm}`
}

export function eventCategory(ev) {
	const k = (ev && ev.kind) || ''
	return CATEGORY_MAP[k] || 'guard'
}

function resolveMood(ev) {
	if (!ev) return 'happy'
	const cat = eventCategory(ev)
	if (cat === 'watering') {
		return ['rejected', 'failed'].includes(ev.status) ? 'maint' : 'thirsty'
	}
	if (cat === 'lighting') {
		return 'lowLight'
	}
	if (ev.kind === 'tilt') {
		return ev.status === 'upright' ? 'happy' : 'maint'
	}
	if (ev.kind === 'cover') {
		return ev.status === 'closed' ? 'happy' : 'maint'
	}
	return ev.mood || 'maint'
}

/** 将后端 /api/v1/care/history 事件映射为 diary-item 展示对象 */
export function mapCareEventToDiaryItem(ev, nowMs = Date.now()) {
	const detailText = [ev?.title, ev?.detail].filter(Boolean).join(' · ')
	const origin = String(ev?.origin || '').toUpperCase()
	return {
		id: ev?.id || `${ev?.kind || 'ev'}-${ev?.at || Math.random()}`,
		kind: ev?.kind || 'guard',
		category: eventCategory(ev),
		at: ev?.at || '',
		date: formatEventTime(ev?.at, nowMs),
		text: detailText || '设备记录更新',
		mood: resolveMood(ev),
		tag: ORIGIN_TAGS[origin] || '设备记录'
	}
}

/** 演示模式 DIARY 归一化，使其也能在台账页按类别筛选 */
export function normalizeDemoDiaryItem(item, plantName = '沐芽') {
	const text = String(item?.text || '').replace(/沐芽/g, plantName || '沐芽')
	let category = 'guard'
	if (item?.mood === 'thirsty' || /浇水/.test(item?.tag || '') || /浇水/.test(text)) {
		category = 'watering'
	} else if (item?.mood === 'lowLight' || /光/.test(item?.tag || '')) {
		category = 'lighting'
	}
	return {
		...item,
		category,
		text
	}
}

export function filterDiaryEvents(items, category = 'all') {
	const list = Array.isArray(items) ? items : []
	if (!category || category === 'all') return list
	return list.filter((item) => item && item.category === category)
}
