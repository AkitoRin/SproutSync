<template>
	<view class="page">
		<view class="header">
			<view class="eyebrow">DEBUG PANEL · 调试模式</view>
			<view class="title">功能测试台</view>
			<view class="sub">演示预设保存在本机</view>
		</view>

		<!-- #ifdef H5 -->
		<view class="section-title">实机联调</view>
		<view class="result card">
			<view v-if="realError" class="reason">{{ realError }}</view>
			<template v-if="realReadings">
				<view class="result-row">
					<text>后端 MQTT</text>
					<text>{{ realReadings.ready ? '已连接并订阅' : '未就绪' }}</text>
				</view>
				<view class="result-row">
					<text>B · 反馈光照</text>
					<text class="mono">{{ reading(realReadings.b?.feedbackLux, ' lx') }}</text>
				</view>
				<view class="reason">{{ receivedLabel(realReadings.b) }}</view>
				<view class="result-row">
					<text>C · 俯仰 / 横滚</text>
					<text class="mono">{{ reading(realReadings.c?.pitchDeg, '°') }} / {{ reading(realReadings.c?.rollDeg, '°') }}</text>
				</view>
				<view class="reason">{{ receivedLabel(realReadings.c) }}</view>
				<view class="result-row">
					<text>C · 盖状态</text>
					<text class="mono">{{ realReadings.cover }}{{ realReadings.staleCover ? '（已过期）' : '' }}</text>
				</view>
			</template>
			<button class="btn btn--ghost cycle-btn" :disabled="realLoading" @click="refreshRealReadings">
				{{ realLoading ? '正在读取' : '刷新实机数据' }}
			</button>
		</view>
		<!-- #endif -->

		<!-- 状态切换 -->
		<view class="section-title">切换盆栽状态</view>
		<view class="state-grid">
			<view
				v-for="item in states"
				:key="item.key"
				class="state-card"
				:class="{ active: current === item.key }"
				hover-class="state-hover"
				@click="onSelectState(item.key)"
			>
				<text class="state-icon">{{ stateIcon(item.key) }}</text>
				<text class="state-name">{{ item.label }}</text>
			</view>
		</view>

		<!-- 派生结果 -->
		<view class="section-title">派生结果</view>
		<view class="result card">
			<view class="result-row"><text>当前状态</text><text class="mono strong">{{ derivedLabel }}</text></view>
			<view class="result-row">
				<text>浇水按钮</text>
				<text class="mono" :class="waterBtn.enabled ? 'ok' : 'off'">{{ waterBtn.enabled ? '可用' : '禁用' }}</text>
			</view>
			<view v-if="!waterBtn.enabled" class="reason">{{ waterBtn.reason }}</view>
			<view class="result-row"><text>浇水状态机</text><text class="mono">{{ fsmLabel }}</text></view>
		</view>

		<!-- 传感器值 -->
		<view class="section-title">模拟传感器</view>
		<view class="sensor card">
			<view v-for="row in sensorRows" :key="row.label" class="sensor-row">
				<text class="sensor-label">{{ row.label }}</text>
				<text class="mono sensor-value">{{ row.value }}</text>
				<text class="mono sensor-q">{{ row.qualityText }}</text>
			</view>
		</view>
		<view class="btn btn--ghost cycle-btn" @click="onCycleSoil">轮换土壤状态（测按钮禁用）</view>
		<view class="btn btn--ghost cycle-btn" @click="onCycleStage">轮换成长阶段（发芽/成长/成熟）</view>
		<view class="btn btn--ghost cycle-btn" @click="onCycleWeather">轮换天气（晴/多云/雨/夜）</view>
		<view class="btn btn--ghost cycle-btn" @click="onTriggerTilt">让盆栽倾倒（看动画+提示）</view>
		<view class="btn btn--ghost cycle-btn" @click="onToggleMotion">{{ reduceMotion ? '开启动画' : '关闭动画（无障碍）' }}</view>
		<view class="debug-footnote">倾倒仅为前端演示动作，不代表硬件真的检测到倾倒。</view>

		<!-- 覆盖数据 -->
		<view class="section-title">当前覆盖数据（JSON）</view>
		<view class="json card"><text class="mono">{{ presetJson }}</text></view>

		<view class="actions">
			<view class="btn btn--ghost" @click="onReset">重置</view>
			<view class="btn btn--primary" @click="goHome">返回首页</view>
		</view>
	</view>
</template>

<script>
/**
 * 调试页：仅供演示者测试功能，普通用户不主动进入。
 * 能切 5 态 / 模拟传感器 / 看状态机阶段 / 看传感器原始值。
 * 所有状态写本地 storage，返回首页后首页 onShow 读取并重派生。
 */
import * as mock from '@/utils/mock.js'
import * as state from '@/utils/state.js'
import * as format from '@/utils/format.js'
import * as motion from '@/utils/motion.js'
import * as weather from '@/utils/weather.js'

const STORAGE_KEY = 'sproutsync_debug_override'

/** 每个演示态对应的传感器覆盖（字段名与 02 文档契约一致）
 * 情绪不再靠 luxStatus/soilStatus 这类抽象标记，而由 quality + 实际数值派生
 */
const PRESETS = {
	happy: {
		quality: { lux: 'ok', soil: 'ok' }, soilMoisturePct: 45, lux: 6120,
		coverState: 'CLOSED', safetyMode: 'NORMAL', pumpMode: 'IDLE', manualState: ''
	},
	thirsty: {
		quality: { lux: 'ok', soil: 'ok' }, soilMoisturePct: 18, lux: 6120,
		coverState: 'CLOSED', safetyMode: 'NORMAL', pumpMode: 'IDLE', manualState: ''
	},
	lowLight: {
		quality: { lux: 'ok', soil: 'ok' }, soilMoisturePct: 45, lux: 320,
		coverState: 'CLOSED', safetyMode: 'NORMAL', pumpMode: 'IDLE', manualState: ''
	},
	sleeping: {
		quality: { lux: 'ok', soil: 'ok' }, soilMoisturePct: 45, lux: 6120,
		coverState: 'CLOSED', safetyMode: 'NORMAL', pumpMode: 'IDLE', manualState: 'sleeping'
	},
	maint: {
		quality: { lux: 'ok', soil: 'ok' }, soilMoisturePct: 45, lux: 6120,
		coverState: 'OPEN', safetyMode: 'NORMAL', pumpMode: 'IDLE', manualState: ''
	}
}

const STATE_LIST = [
	{ key: 'happy', label: '开心' },
	{ key: 'thirsty', label: '口渴' },
	{ key: 'lowLight', label: '缺光' },
	{ key: 'sleeping', label: '休眠' },
	{ key: 'maint', label: '维护中' }
]

const STATE_ICONS = { happy: '☀', thirsty: '💧', lowLight: '◐', sleeping: '☾', maint: '✳' }

export default {
	name: 'debug-page',
	data() {
		return {
			states: STATE_LIST,
			current: 'happy',
			derived: 'happy',
			derivedLabel: '开心',
			waterBtn: {},
			sensorRows: [],
			fsmPhase: 'IDLE',
			fsmLabel: '待命',
			presetJson: '',
			realReadings: null,
			realLoading: false,
			realError: '',
			reduceMotion: false
		}
	},
	onLoad() {
		const saved = uni.getStorageSync(STORAGE_KEY)
		this.apply(saved && saved.stateKey ? saved : { stateKey: 'happy', override: PRESETS.happy })
	},
	onShow() {
		motion.sync(this)
		// #ifdef H5
		this.refreshRealReadings()
		// #endif
	},
	onUnload() {
		if (this._timers) {
			this._timers.forEach(clearTimeout)
			this._timers = []
		}
	},
	methods: {
		// #ifdef H5
		async refreshRealReadings() {
			if (this.realLoading) return
			this.realLoading = true
			this.realError = ''
			const read = async (path) => {
				const response = await fetch('/api' + path, { cache: 'no-store', signal: AbortSignal.timeout(5000) })
				if (!response.ok) throw new Error('联调接口访问失败')
				return response.json()
			}
			try {
				const [health, b, c, current] = await Promise.all([
					read('/health'),
					read('/devices/B/telemetry?source=REAL&limit=1'),
					read('/devices/C/telemetry?source=REAL&limit=1'),
					read('/devices/C/state?source=REAL')
				])
				const coverState = current?.payloadJson ? JSON.parse(current.payloadJson).data?.coverState : null
				this.realReadings = {
					ready: health.mqttConnected && health.subscriptionsReady,
					b: b[0],
					c: c[0],
					cover: coverState ?? '暂无状态',
					staleCover: !!coverState && !current.observedFresh
				}
			} catch {
				this.realReadings = null
				this.realError = '读取失败，请确认本机后端已启动后重试'
			} finally {
				this.realLoading = false
			}
		},
		reading(value, unit) {
			return Number.isFinite(value) ? value.toFixed(2) + unit : '—'
		},
		receivedLabel(sample) {
			if (!sample) return '暂无真实上报'
			return 'REAL · seq ' + sample.seq + ' · ' + new Date(sample.receivedAt).toLocaleString()
		},
		// #endif
		stateIcon(key) {
			return STATE_ICONS[key] || '☀'
		},

		/** 切换动画开关（无障碍） */
		onToggleMotion() {
			const next = !motion.get()
			motion.set(next)
			this.reduceMotion = next
			uni.showToast({ title: next ? '动画已关闭' : '动画已开启', icon: 'none' })
		},

		/** 轮换成长阶段：发芽 → 成长 → 成熟 */
		onCycleStage() {
			const cur = uni.getStorageSync('sproutsync_stage') || state.deriveStage(12)
			const next = state.nextStage(cur)
			uni.setStorageSync('sproutsync_stage', next)
			uni.showToast({ title: '阶段：' + (state.STAGE_LABELS[next] || next), icon: 'none' })
		},

		/** 轮换天气：晴 → 多云 → 雨 → 夜 */
		onCycleWeather() {
			const order = ['sunny', 'cloudy', 'rainy', 'night']
			const cur = uni.getStorageSync('sproutsync_weather') || 'sunny'
			const next = order[(order.indexOf(cur) + 1) % order.length]
			const w = weather.setMockWeather(next)
			uni.setStorageSync('sproutsync_weather', next)
			uni.showToast({ title: '天气：' + w.label, icon: 'none' })
		},

		/** 模拟盆栽倾倒：写标记后跳首页，由首页播放动画并弹提示
		 * 这是前端演示动作，不代表硬件真的检测到倾倒。
		 */
		onTriggerTilt() {
			uni.removeStorageSync('sproutsync_tilt')
			uni.setStorageSync('sproutsync_tilt', true)
			uni.showToast({ title: '让小绿歪一下…', icon: 'none' })
			if (!this._timers) this._timers = []
			this._timers.push(setTimeout(() => {
				uni.switchTab({ url: '/pages/index/index' })
			}, 400))
		},

		/** 应用某个预设：写 storage + 刷新面板 */
		apply(payload) {
			const preset = PRESETS[payload.stateKey] || PRESETS.happy
			const override = Object.assign({}, preset, payload.override || {})
			uni.setStorageSync(STORAGE_KEY, override)

			const data = mock.getSnapshot(override)
			const derived = state.derivePlantState(data.sensor, override.manualState)
			// 参数顺序：先传感器快照，再情绪
			const btn = state.deriveWaterButton(data.sensor, derived)
			const q = data.sensor.quality || {}
			const sensorRows = [
				{ label: '光照', value: format.num(data.sensor.lux) + ' lx', status: q.lux },
				{ label: '土壤', value: format.num(data.sensor.soilMoisturePct) + ' %', status: q.soil },
				{ label: '舱盖', value: data.sensor.coverState, status: '—' },
				{ label: '安全态', value: data.sensor.safetyMode, status: '—' },
				{ label: '泵状态', value: data.sensor.pumpMode, status: '—' },
				{ label: '温度', value: '—', status: 'not_installed' },
				{ label: '湿度', value: '—', status: 'not_installed' }
			].map((r) => Object.assign({}, r, { qualityText: format.qualityLabel(r.status) }))

			this.current = payload.stateKey
			this.derived = derived
			this.derivedLabel = state.getPresentation(derived).label
			this.waterBtn = btn
			this.sensorRows = sensorRows
			this.fsmLabel = format.fsmLabel(this.fsmPhase)
			this.presetJson = JSON.stringify(override, null, 2)
		},

		/** 点状态卡片切换 */
		onSelectState(key) {
			this.apply({ stateKey: key })
			const hit = STATE_LIST.find((s) => s.key === key) || {}
			uni.showToast({ title: '已切换到：' + hit.label, icon: 'none' })
		},

		/** 轮换土壤湿度：正常 45% → 干燥 15% → 过湿 80%
		 * 用真实数值驱动质量与状态派生，不再使用抽象的 soilStatus 标记
		 */
		onCycleSoil() {
			const STEPS = [45, 15, 80]
			const cur = uni.getStorageSync(STORAGE_KEY) || PRESETS.happy
			const curPct = cur.soilMoisturePct == null ? 45 : cur.soilMoisturePct

			// 先归类到最接近的一档，再取下一档
			let idx = 0
			if (curPct < 30) idx = 1
			else if (curPct >= 70) idx = 2
			const nextPct = STEPS[(idx + 1) % STEPS.length]

			const override = Object.assign({}, cur, { soilMoisturePct: nextPct })
			const stateKey = this.current
			if (stateKey !== 'sleeping') {
				const preset = Object.assign({}, PRESETS[stateKey], {
					soilMoisturePct: nextPct,
					manualState: ''
				})
				override.coverState = preset.coverState
				override.lux = preset.lux
				override.quality = preset.quality
				override.safetyMode = preset.safetyMode
				override.pumpMode = preset.pumpMode
				override.manualState = preset.manualState
			}
			this.apply({ stateKey: stateKey, override: override })
		},

		/** 重置为默认 */
		onReset() {
			this.apply({ stateKey: 'happy', override: PRESETS.happy })
			uni.showToast({ title: '已重置', icon: 'success' })
		},

		/** 返回首页 */
		goHome() {
			uni.switchTab({ url: '/pages/index/index' })
		}
	}
}
</script>

<style scoped>
.page {
	min-height: 100vh;
	padding: 32rpx 28rpx 80rpx;
	background: var(--mint-50);
	box-sizing: border-box;
}
.header { margin-bottom: 24rpx; }
.title { font-size: 40rpx; font-weight: 600; margin-top: 10rpx; }
.sub { font-size: 22rpx; color: var(--muted); margin-top: 6rpx; }
.section-title {
	font-size: 24rpx;
	color: var(--muted);
	margin: 32rpx 0 14rpx 4rpx;
	letter-spacing: 2rpx;
}

.state-grid { display: flex; flex-wrap: wrap; gap: 14rpx; }
.state-card {
	width: calc(33.33% - 10rpx);
	background: var(--glass);
	border: 1rpx solid var(--glass-line);
	border-radius: 20rpx;
	padding: 22rpx 12rpx;
	display: flex;
	flex-direction: column;
	align-items: center;
	box-shadow: var(--shadow-sm);
}
.state-card.active { background: var(--mint-100); border-color: var(--mint); }
.state-hover { opacity: 0.7; }
.state-icon { font-size: 36rpx; }
.state-name { font-size: 24rpx; margin-top: 8rpx; }

.result { padding: 24rpx; }
.result-row {
	display: flex;
	justify-content: space-between;
	font-size: 26rpx;
	padding: 12rpx 0;
	border-bottom: 1rpx solid var(--line);
}
.result-row:last-child { border-bottom: none; }
.strong { font-weight: 500; color: var(--mint-deep); }
.ok { color: var(--mint-deep); }
.off { color: #c97a55; }
.reason { font-size: 20rpx; color: var(--muted); margin-top: 8rpx; }

.sensor { padding: 16rpx 24rpx; }
.sensor-row {
	display: flex;
	align-items: center;
	gap: 12rpx;
	padding: 14rpx 0;
	border-bottom: 1rpx solid var(--line);
}
.sensor-row:last-child { border-bottom: none; }
.sensor-label { font-size: 24rpx; color: var(--muted); flex: 1; }
.sensor-value { font-size: 24rpx; }
.sensor-q { font-size: 18rpx; color: var(--faint); }
.cycle-btn { margin-top: 16rpx; font-size: 24rpx; padding: 20rpx; }

.json {
	padding: 20rpx;
	font-size: 20rpx;
	color: var(--muted);
	white-space: pre-wrap;
	word-break: break-all;
}
.debug-footnote {
	font-size: 18rpx;
	color: var(--faint);
	margin-top: 16rpx;
	line-height: 1.6;
	text-align: center;
}
.actions { display: flex; gap: 16rpx; margin-top: 40rpx; }
.actions .btn { flex: 1; padding: 22rpx; font-size: 26rpx; }
</style>
