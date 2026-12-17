/**
 * 个性化养护建议引擎（P2 AI 顾问的本地规则实现）
 *
 * 原则（对齐《01 需求》REQ-AI-01 与《02 架构 v0.6》）：
 *   1. 基于当前真实或演示环境数据给出可解释的温和建议；
 *   2. 诚实标明当前为本地规则分析（云端大模型接入后可无缝替换）；
 *   3. AI 仅提供建议与解释，绝不绕过 B 节点的本地安全保护。
 */
import * as state from './state.js'

export function buildDailyWhisper(sensor, plantName, isReal) {
	const name = plantName || '沐芽'
	const dev = state.deriveDeviceState(sensor)
	const s = sensor || {}
	const luxQ = state.getQuality(s, 'lux')
	const soilQ = state.getQuality(s, 'soil')
	const effectiveLux = s.lux != null ? s.lux : s.feedbackLux

	if (dev.coverState === 'OPEN') {
		return `检测到养成舱盖正打开，已贴心暂停自动浇水，放心给${name}修剪吧。`
	}
	if (dev.coverState === 'UNKNOWN') {
		return isReal
			? `正在等待舱盖状态确认，为确保安全，目前暂不发起自动浇水。`
			: `舱盖状态待确认，安全守护生效中，合好盖子后即可恢复正常照料。`
	}
	if (dev.safetyMode === 'FAULT') {
		return `养成舱检测到异常并已进入保护模式，建议先检查一下设备状态哦。`
	}
	if (soilQ === 'ok' && s.soilMoisturePct != null && s.soilMoisturePct < state.SOIL_DRY_THRESHOLD_PCT) {
		return `土壤湿度降到 ${Math.round(s.soilMoisturePct)}% 啦，${name}有点口渴，可以给它浇一次水。`
	}
	if ((luxQ === 'ok' || s.feedbackLux != null) && effectiveLux != null && effectiveLux < state.LUX_LOW_THRESHOLD) {
		return `当前照度约 ${Math.round(effectiveLux)} lx，室内光线偏柔和，打开补光会让${name}更精神。`
	}
	if (s.lightOn) {
		return `柔和补光正在陪伴${name}，叶片状态很舒服，今天不用太操心。`
	}
	return isReal
		? `已同步到养成舱最新读数，${name}此刻环境平和，继续保持这样就很好。`
		: `光线与水分都很舒心，${name}今天状态很放松，顺手摸摸它的叶子吧。`
}

export function buildAdvisorReport(sensor, plantName, isReal) {
	const name = plantName || '沐芽'
	const dev = state.deriveDeviceState(sensor)
	const s = sensor || {}
	const luxQ = state.getQuality(s, 'lux')
	const soilQ = state.getQuality(s, 'soil')
	const effectiveLux = s.lux != null ? s.lux : s.feedbackLux

	// 光照建议
	let lightCard = {
		key: 'light',
		icon: 'sun',
		tone: 'amber',
		title: '光照与补光评估',
		badge: '待感知',
		summary: '暂未收到有效光照读数，建议先确认光照节点在线。',
		action: '桌面绿萝喜欢明亮的散射光，避免正午强光直射。'
	}
	if (effectiveLux != null && (luxQ === 'ok' || s.feedbackLux != null)) {
		const rounded = Math.round(effectiveLux)
		if (rounded < 600) {
			lightCard = {
				key: 'light',
				icon: 'sun',
				tone: 'amber',
				title: '光照与补光评估',
				badge: `${rounded} lx · 偏暗`,
				summary: `当前环境光约 ${rounded} lx，对${name}来说略微偏暗，长时间缺光容易让叶片失去光泽。`,
				action: s.lightOn
					? '补光灯已开启，建议维持 2–4 小时温和补光。'
					: '可以回到首页打开柔和补光，或将养成舱移近窗边散射光处。'
			}
		} else if (rounded < state.LUX_LOW_THRESHOLD) {
			lightCard = {
				key: 'light',
				icon: 'sun',
				tone: 'amber',
				title: '光照与补光评估',
				badge: `${rounded} lx · 柔和`,
				summary: `当前照度 ${rounded} lx，属于柔和室内光，刚好够维持日常呼吸。`,
				action: '阴雨天或傍晚时段可以顺手开启短时补光，帮助新叶舒展。'
			}
		} else {
			lightCard = {
				key: 'light',
				icon: 'sun',
				tone: 'mint',
				title: '光照与补光评估',
				badge: `${rounded} lx · 充足`,
				summary: `当前照度约 ${rounded} lx，光线明亮通透，非常适合${name}进行光合作用。`,
				action: '此刻无需额外补光，享受自然光就好。'
			}
		}
	}

	// 水分建议
	let waterCard = {
		key: 'water',
		icon: 'drop',
		tone: 'sky',
		title: '水分与浇水节奏',
		badge: soilQ === 'not_installed' ? '探头待接入' : (soilQ === 'calibrating' ? '探头校准中' : '待感知'),
		summary: soilQ === 'not_installed'
			? '土壤湿度传感器尚未接入，目前由人工观察盆土干湿更稳妥。'
			: soilQ === 'calibrating'
				? `已检测到探头原始值${s.soilRaw != null ? '（ADC ' + s.soilRaw + '）' : ''}，完成干湿两点校准后即可换算湿度百分比。`
				: '当前土壤数据暂不可用或已过期，养成舱不会依据陈旧读数自动浇水。',
		action: soilQ === 'calibrating'
			? '校准前不按百分比自动触发浇水，可结合盆土手感观察干湿。'
			: '日常判断小技巧：轻触表土 2 厘米发干时再少量补水，宁干勿涝。'
	}
	if (soilQ === 'ok' && s.soilMoisturePct != null) {
		const pct = Math.round(s.soilMoisturePct)
		if (pct < state.SOIL_DRY_THRESHOLD_PCT) {
			waterCard = {
				key: 'water',
				icon: 'drop',
				tone: 'sky',
				title: '水分与浇水节奏',
				badge: `${pct}% · 偏干`,
				summary: `土壤湿度为 ${pct}%，已低于舒适线（${state.SOIL_DRY_THRESHOLD_PCT}%），${name}正在期待一次温柔补水。`,
				action: dev.coverConfirmedClosed
					? '舱盖状态正常，可以回到首页发起一次定量浇水（可选 5～60 秒）。'
					: '请先确认养成舱盖已合好，再发起浇水。'
			}
		} else if (pct >= state.SOIL_WET_THRESHOLD_PCT) {
			waterCard = {
				key: 'water',
				icon: 'drop',
				tone: 'mint',
				title: '水分与浇水节奏',
				badge: `${pct}% · 湿润`,
				summary: `土壤湿度 ${pct}% 非常充足，根系水分饱满，短期内不需要再浇水。`,
				action: '避免频繁叠加浇水，给盆土一点透气呼吸的时间。'
			}
		} else {
			waterCard = {
				key: 'water',
				icon: 'drop',
				tone: 'mint',
				title: '水分与浇水节奏',
				badge: `${pct}% · 舒适`,
				summary: `土壤湿度保持在 ${pct}% 的理想区间，不干不涝，根系很舒服。`,
				action: '继续保持当前节奏即可，通常每 2–3 天留意一次盆土变化。'
			}
		}
	}

	// 安全与环境建议
	let guardCard = {
		key: 'guard',
		icon: 'shield',
		tone: dev.coverConfirmedClosed && dev.safetyMode === 'NORMAL' ? 'mint' : 'peach',
		title: '养成舱安全守护',
		badge: dev.coverConfirmedClosed ? '守护正常' : (dev.coverState === 'OPEN' ? '开盖保护中' : '等待确认'),
		summary: dev.coverConfirmedClosed
			? '舱盖已确认闭合，本地安全保护时刻在线（限时浇水 + 冷却间隔 + 开盖停泵）。'
			: dev.coverState === 'OPEN'
				? '检测到舱盖处于打开状态，为避免打湿桌面或误喷，水泵已被本地安全锁暂停。'
				: '尚未收到稳定的合盖确认信号，系统按保守安全原则暂时禁用浇水按钮。',
		action: isReal
			? '提示：安全裁决永远在执行板本地完成，AI 只给建议，不越权控泵。'
			: '小贴士：合盖稳定后，所有自动保护会自动恢复就绪。'
	}

	return {
		whisper: buildDailyWhisper(sensor, name, isReal),
		cards: [lightCard, waterCard, guardCard],
		sourceNote: isReal
			? '已结合实时传感器读数生成 · 本地规则顾问'
			: '基于当前演示快照生成 · 本地规则顾问'
	}
}

export const QUICK_QUESTIONS = [
	'最近一周养得怎么样？',
	'现在适合浇水吗？',
	'为什么刚才没有启动水泵？',
	'平时应该怎么调整养护节奏？'
]

/**
 * 将 AI 回复安全解析为段落/列表/加粗片段（不依赖 HTML/v-html，兼容流式与小程序渲染）
 * 返回 [{ kind: 'p' | 'li', marker: string, runs: [{ text: string, bold: boolean }] }]
 */
export function parseRichBlocks(text) {
	const raw = String(text || '').replace(/\r\n?/g, '\n')
	if (!raw) return []

	function parseInlineRuns(line) {
		const runs = []
		const re = /\*\*(.+?)\*\*/g
		let lastIndex = 0
		let match
		while ((match = re.exec(line)) !== null) {
			if (match.index > lastIndex) {
				runs.push({ text: line.slice(lastIndex, match.index), bold: false })
			}
			runs.push({ text: match[1], bold: true })
			lastIndex = re.lastIndex
		}
		if (lastIndex < line.length) {
			runs.push({ text: line.slice(lastIndex), bold: false })
		}
		if (!runs.length) runs.push({ text: line, bold: false })
		return runs
	}

	const blocks = []
	const lines = raw.split('\n')
	for (const line of lines) {
		const trimmed = line.trim()
		if (!trimmed) continue
		const bullet = trimmed.match(/^(?:[-*•])\s+(.*)$/)
		if (bullet) {
			blocks.push({ kind: 'li', marker: '•', runs: parseInlineRuns(bullet[1]) })
			continue
		}
		const ordered = trimmed.match(/^(\d+[.)、])\s*(.*)$/)
		if (ordered) {
			blocks.push({ kind: 'li', marker: ordered[1], runs: parseInlineRuns(ordered[2]) })
			continue
		}
		blocks.push({ kind: 'p', marker: '', runs: parseInlineRuns(trimmed) })
	}
	return blocks
}

export function answerQuestion(question, sensor, plantName, isReal) {
	const q = String(question || '').trim()
	const name = plantName || '沐芽'
	const dev = state.deriveDeviceState(sensor)
	const btn = state.deriveWaterButton(sensor, state.derivePlantState(sensor, '', { isRealMode: isReal }), { isRealMode: isReal })
	const s = sensor || {}
	const effectiveLux = s.lux != null ? s.lux : s.feedbackLux

	if (/一周|历史|趋势|评分|记录|怎么样/.test(q)) {
		return isReal
			? `当前为本地规则离线回复，暂未拉取到完整云端多日历史汇总。可前往「记录」页查看已保存的实测趋势与操作事件；连上后端大模型后，我会直接结合近 7～14 天数据为你分析。`
			: `演示模式下你可以在「记录」页查看 7 天与 30 天的光照、水分和守护得分趋势。接入实机后，我会自动读取真实历史样本进行对比分析。`
	}

	if (/光|晒|太阳|补光|暗/.test(q)) {
		if (effectiveLux != null) {
			const rounded = Math.round(effectiveLux)
			return rounded < state.LUX_LOW_THRESHOLD
				? `我刚看了下环境读数，目前照度约 ${rounded} lx，对${name}来说稍微柔和了些。可以回到首页点一下「补光」，每天维持 3–5 小时明亮散射光，叶子会更油亮哦。`
				: `现在照度约 ${rounded} lx，光线很棒！${name}已经晒得很舒服了，不需要额外开补光灯。`
		}
		return `目前还没拿到有效光照读数。绿萝最喜欢明亮但柔和的散射光（大约 1500–6000 lx），放在书桌或窗边一米处最合适。`
	}

	if (/水|浇|渴|干|湿/.test(q)) {
		if (state.getQuality(s, 'soil') === 'calibrating' && s.soilRaw != null) {
			return `目前湿度探头已检测到原始值 ADC ${s.soilRaw}，但还在校准阶段，没有可靠湿度百分比。你可以先检查盆土表层干湿，或确认控制板 B 本地条件正常后再考虑定量补水。`
		}
		if (!btn.enabled) {
			return `现在还不太适合浇水哦，原因是「${btn.reason}」。安全规则由养成舱本地守护，等条件满足后再给${name}补水更安心。`
		}
		const pct = s.soilMoisturePct != null ? `（当前湿度约 ${Math.round(s.soilMoisturePct)}%）` : ''
		return `现在条件一切正常${pct}！如果摸着表土偏干，可以回首页给${name}浇一次定量水，建议从 5 秒开始，根据实际出水量调整。`
	}

	if (/盖|保护|安全|维护|锁|开盖|水泵|失败/.test(q)) {
		const coverDesc = dev.coverState === 'OPEN'
			? '当前检测到舱盖处于打开状态'
			: dev.coverState === 'UNKNOWN'
				? '当前还没收到明确合盖确认（由 C 板姿态与安全状态联合评估）'
				: '当前舱盖处于安全闭合状态'
		return `${coverDesc}。当处于冷却间隔、倾倒保护、维护锁定或开盖状态时，控制板 B 会在硬件本地拒绝启动水泵，以保护植物和桌面安全。`
	}

	if (/绿萝|怎么养|习性|贴士|养护|节奏/.test(q)) {
		return `照顾${name}记住 3 个关键节奏就够了：\n1. **光照**：喜明亮散射光，避免正午强光直射；\n2. **浇水**：见干见湿、宁干勿涝，避开连续重复点浇触发冷却锁定；\n3. **守护**：保持直立放置与传感器在线，我会持续结合环境帮你提醒。`
	}

	return `${buildDailyWhisper(sensor, name, isReal)}（当前处于本地规则降级回复，若后端大模型服务在线会自动使用上下文与流式解答。）`
}
