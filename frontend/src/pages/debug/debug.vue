<template>
	<view class="dewy-canvas lab-page" :class="{ 'reduce-motion': reduceMotion }">
		<view class="content">
			<view class="lab-banner glass-card">
				<view class="lab-banner-ico">
					<ui-icon name="cpu" :size="34" color="#1f9d62" />
				</view>
				<view class="lab-banner-body">
					<text class="lab-banner-title">设备状态与场景实验室</text>
					<text class="lab-banner-sub">仅面向开发者、硬件联调与现场演示，普通养护无需操作。</text>
				</view>
			</view>

			<!-- 一、数据源与后端连线（H5 + 微信小程序双端通用） -->
			<view class="section-title">实机连线配置（全端通用）</view>
			<view class="panel glass-card">
				<view class="mode-row">
					<text class="row-label">首页数据源模式</text>
					<view class="mode-seg">
						<view
							class="mode-btn"
							:class="{ active: dataMode === 'demo' }"
							@click="setDataMode('demo')"
						>演示预览</view>
						<view
							class="mode-btn"
							:class="{ active: dataMode === 'real' }"
							@click="setDataMode('real')"
						>实时连线</view>
					</view>
				</view>

				<view class="preset-row">
					<view
						v-for="p in backendPresets"
						:key="p.key"
						class="preset-chip"
						:class="{ active: baseUrl === p.url }"
						@click="selectPresetUrl(p.url)"
					>{{ p.label }}</view>
				</view>

				<view class="url-row">
					<input
						v-model="baseUrl"
						class="url-input mono"
						placeholder="http://127.0.0.1:3000"
						@blur="saveUrl"
					/>
					<view class="url-save" hover-class="btn-press" @click="saveAndRefresh">连接</view>
				</view>

				<view class="auto-row">
					<text class="row-label">自动轮询刷新（每 3 秒）</text>
					<view class="ios-switch" :class="{ 'is-on': autoRefresh }" @click="toggleAutoRefresh">
						<view class="ios-switch-thumb"></view>
					</view>
				</view>

				<view v-if="realError" class="err-box">{{ realError }}</view>

				<template v-if="liveOverview">
					<view class="status-line">
						<text class="row-label">后端 MQTT 状态</text>
						<text class="status-chip" :class="liveOverview.ready ? 'ok' : 'warn'">
							{{ liveOverview.ready ? '已连接并订阅' : '未就绪' }}
						</text>
					</view>

					<!-- 三板实时读数卡片 -->
					<view class="nodes-grid">
						<view class="node-box">
							<view class="node-head">
								<text class="node-id">节点 A</text>
								<text class="node-role">环境采集</text>
							</view>
							<text class="node-val num-tabular">{{ formatVal(liveOverview.nodes.A.latest?.lux, ' lx') }}</text>
							<text class="node-meta">{{ sampleMeta(liveOverview.nodes.A.latest) }}</text>
						</view>

						<view class="node-box">
							<view class="node-head">
								<text class="node-id">节点 B</text>
								<text class="node-role">执行安全</text>
							</view>
							<text class="node-val num-tabular">{{ formatVal(liveOverview.nodes.B.latest?.feedbackLux, ' lx') }}</text>
							<text class="node-meta">{{ sampleMeta(liveOverview.nodes.B.latest) }}</text>
						</view>

						<view class="node-box node-box--full">
							<view class="node-head">
								<text class="node-id">节点 C</text>
								<text class="node-role">舱盖保护</text>
								<text class="cover-pill">{{ coverSummary }}</text>
							</view>
							<text class="node-val num-tabular">
								俯仰 {{ formatVal(liveOverview.nodes.C.latest?.pitchDeg, '°') }} · 横滚 {{ formatVal(liveOverview.nodes.C.latest?.rollDeg, '°') }}
							</text>
							<text class="node-meta">{{ sampleMeta(liveOverview.nodes.C.latest) }}</text>
						</view>
					</view>
				</template>

				<view class="btn btn--ghost refresh-btn" hover-class="btn-press" @click="refreshLive(true)">
					<ui-icon name="refresh" :size="26" color="#147347" />
					<text>{{ realLoading ? '正在读取实机数据…' : '立即刷新实机数据' }}</text>
				</view>
			</view>

			<!-- 二、演示场景演练台（仅演示预览模式生效） -->
			<view class="section-title">演示场景演练台</view>
			<view class="panel glass-card">
				<view class="sub-label">切换植物演示情绪</view>
				<view class="state-pills">
					<view
						v-for="item in states"
						:key="item.key"
						class="state-pill"
						:class="{ active: current === item.key }"
						hover-class="btn-press"
						@click="onSelectState(item.key)"
					>
						<ui-icon :name="item.icon" :size="26" :color="current === item.key ? '#ffffff' : '#3c5447'" />
						<text>{{ item.label }}</text>
					</view>
				</view>

				<view class="derive-box">
					<view class="derive-row">
						<text class="row-label">派生情绪</text>
						<text class="derive-val">{{ derivedLabel }}</text>
					</view>
					<view class="derive-row">
						<text class="row-label">浇水按钮裁决</text>
						<text class="derive-val" :class="waterBtn.enabled ? 'ok' : 'off'">
							{{ waterBtn.enabled ? '允许发起' : '安全拦截' }}
						</text>
					</view>
					<view v-if="!waterBtn.enabled" class="derive-reason">{{ waterBtn.reason }}</view>
				</view>

				<view class="sim-actions">
					<view class="sim-chip" hover-class="btn-press" @click="onCycleSoil">轮换土壤状态</view>
					<view class="sim-chip" hover-class="btn-press" @click="onCycleStage">轮换成长阶段</view>
					<view class="sim-chip" hover-class="btn-press" @click="onCycleWeather">轮换天气</view>
					<view class="sim-chip" hover-class="btn-press" @click="onTriggerTilt">演示盆栽倾倒</view>
				</view>
			</view>

			<!-- 覆盖数据检查 -->
			<view class="section-title">当前演示覆盖快照</view>
			<view class="json-card glass-card">
				<text class="mono json-text">{{ presetJson }}</text>
			</view>

			<view class="bottom-actions">
				<view class="btn btn--ghost" hover-class="btn-press" @click="onReset">重置演示</view>
				<view class="btn btn--primary" hover-class="btn-press" @click="goHome">返回首页</view>
			</view>
		</view>
	</view>
</template>

<script>
import * as mock from '@/utils/mock.js'
import * as state from '@/utils/state.js'
import * as motion from '@/utils/motion.js'
import * as weather from '@/utils/weather.js'
import * as profile from '@/utils/profile.js'
import * as haptics from '@/utils/haptics.js'
import { fetchLiveOverview } from '@/api/live.js'

import UiIcon from '@/components/ui-icon/ui-icon.vue'

const STORAGE_KEY = 'sproutsync_debug_override'

const PRESETS = {
	happy: {
		quality: { lux: 'ok', soil: 'ok' }, soilMoisturePct: 48, lux: 3280,
		coverState: 'CLOSED', safetyMode: 'NORMAL', pumpMode: 'IDLE', manualState: ''
	},
	thirsty: {
		quality: { lux: 'ok', soil: 'ok' }, soilMoisturePct: 18, lux: 3280,
		coverState: 'CLOSED', safetyMode: 'NORMAL', pumpMode: 'IDLE', manualState: ''
	},
	lowLight: {
		quality: { lux: 'ok', soil: 'ok' }, soilMoisturePct: 48, lux: 320,
		coverState: 'CLOSED', safetyMode: 'NORMAL', pumpMode: 'IDLE', manualState: ''
	},
	sleeping: {
		quality: { lux: 'ok', soil: 'ok' }, soilMoisturePct: 48, lux: 3280,
		coverState: 'CLOSED', safetyMode: 'NORMAL', pumpMode: 'IDLE', manualState: 'sleeping'
	},
	maint: {
		quality: { lux: 'ok', soil: 'ok' }, soilMoisturePct: 48, lux: 3280,
		coverState: 'OPEN', safetyMode: 'NORMAL', pumpMode: 'IDLE', manualState: ''
	}
}

const STATE_LIST = [
	{ key: 'happy', label: '舒畅', icon: 'sun' },
	{ key: 'thirsty', label: '口渴', icon: 'drop' },
	{ key: 'lowLight', label: '偏暗', icon: 'lamp' },
	{ key: 'sleeping', label: '休眠', icon: 'moon' },
	{ key: 'maint', label: '保护', icon: 'shield' }
]

export default {
	name: 'debug-page',
	components: { UiIcon },
	data() {
		return {
			backendPresets: profile.BACKEND_PRESETS,
			dataMode: 'demo',
			baseUrl: 'http://127.0.0.1:3000',
			autoRefresh: true,
			liveOverview: null,
			realLoading: false,
			realError: '',
			states: STATE_LIST,
			current: 'happy',
			derived: 'happy',
			derivedLabel: '心情舒畅',
			waterBtn: { enabled: true, reasonCode: null, reason: '' },
			presetJson: '',
			reduceMotion: false
		}
	},
	computed: {
		coverSummary() {
			const c = this.liveOverview && this.liveOverview.nodes && this.liveOverview.nodes.C
			if (!c || !c.rawCover) return '暂无状态'
			return c.rawCover + (c.staleCover ? '（已过期）' : '')
		}
	},
	onLoad() {
		this._timer = null
		const prefs = profile.getConnectionPrefs()
		this.dataMode = prefs.dataMode
		this.baseUrl = prefs.baseUrl
		this.autoRefresh = prefs.autoRefresh !== false
		const saved = uni.getStorageSync(STORAGE_KEY) || {}
		this.renderOverride(saved)
	},
	onShow() {
		motion.sync(this)
		this.refreshLive(false)
		this.restartTimer()
	},
	onHide() {
		this.stopTimer()
	},
	onUnload() {
		this.stopTimer()
	},
	methods: {
		restartTimer() {
			this.stopTimer()
			if (this.autoRefresh) {
				this._timer = setInterval(() => {
					this.refreshLive(false)
				}, 3000)
			}
		},
		stopTimer() {
			if (this._timer) {
				clearInterval(this._timer)
				this._timer = null
			}
		},
		setDataMode(mode) {
			haptics.tapLight()
			this.dataMode = mode
			profile.saveConnectionPrefs({ dataMode: mode })
			uni.showToast({
				title: mode === 'real' ? '已切至实时连线模式' : '已切至演示预览模式',
				icon: 'none'
			})
			if (mode === 'real') this.refreshLive(false)
		},
		selectPresetUrl(url) {
			haptics.tapLight()
			this.baseUrl = url
			profile.saveConnectionPrefs({ baseUrl: url })
			this.refreshLive(true)
		},
		saveUrl() {
			profile.saveConnectionPrefs({ baseUrl: this.baseUrl })
		},
		saveAndRefresh() {
			haptics.tapLight()
			this.saveUrl()
			this.refreshLive(true)
		},
		toggleAutoRefresh() {
			this.autoRefresh = !this.autoRefresh
			profile.saveConnectionPrefs({ autoRefresh: this.autoRefresh })
			haptics.tapLight()
			this.restartTimer()
		},
		async refreshLive(showFeedback) {
			if (this.realLoading) return
			this.realLoading = true
			this.realError = ''
			try {
				this.liveOverview = await fetchLiveOverview({
					source: 'REAL',
					limit: 5,
					baseUrl: this.baseUrl
				})
				if (showFeedback) {
					haptics.tapLight()
					uni.showToast({ title: '已获取最新实机数据', icon: 'none', duration: 1200 })
				}
			} catch (e) {
				this.realError = '连接失败：' + ((e && e.message) || '请确认后端服务已启动，微信小程序需在本地设置勾选「不校验合法域名」')
			} finally {
				this.realLoading = false
			}
		},
		formatVal(val, unit) {
			return Number.isFinite(val) ? Number(val).toFixed(2) + unit : '—'
		},
		sampleMeta(sample) {
			if (!sample) return '暂无 REAL 上报'
			const d = new Date(sample.receivedAt)
			const pad = (n) => (n < 10 ? '0' + n : '' + n)
			const time = isNaN(d.getTime()) ? '' : `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
			return `REAL · seq ${sample.seq} · ${time}`
		},
		renderOverride(override) {
			const sensorOnly = {}
			Object.keys(override).forEach((k) => {
				if (k !== 'manualState') sensorOnly[k] = override[k]
			})
			const snap = mock.getSnapshot(sensorOnly)
			const derived = state.derivePlantState(snap.sensor, override.manualState || '')
			const btn = state.deriveWaterButton(snap.sensor, derived)
			const pres = state.getPresentation(derived)

			this.current = derived
			this.derived = derived
			this.derivedLabel = pres.label
			this.waterBtn = btn
			this.presetJson = JSON.stringify(override, null, 2)
		},
		onSelectState(key) {
			haptics.tapLight()
			const preset = Object.assign({}, PRESETS[key] || PRESETS.happy)
			uni.setStorageSync(STORAGE_KEY, preset)
			this.renderOverride(preset)
			if (this.dataMode === 'real') {
				this.setDataMode('demo')
			}
		},
		onCycleSoil() {
			haptics.tapLight()
			const saved = uni.getStorageSync(STORAGE_KEY) || {}
			const curQ = (saved.quality && saved.quality.soil) || 'ok'
			const order = ['ok', 'stale', 'not_installed']
			const nextQ = order[(order.indexOf(curQ) + 1) % order.length]
			const next = Object.assign({}, saved, {
				quality: Object.assign({ lux: 'ok', soil: 'ok' }, saved.quality || {}, { soil: nextQ }),
				soilMoisturePct: nextQ === 'ok' ? 48 : null
			})
			uni.setStorageSync(STORAGE_KEY, next)
			this.renderOverride(next)
			uni.showToast({ title: '土壤状态：' + nextQ, icon: 'none' })
		},
		onCycleStage() {
			haptics.tapLight()
			const cur = uni.getStorageSync('sproutsync_stage') || 'grow'
			const next = state.nextStage(cur)
			uni.setStorageSync('sproutsync_stage', next)
			uni.showToast({ title: '成长阶段：' + state.STAGE_LABELS[next] + '期', icon: 'none' })
		},
		onCycleWeather() {
			haptics.tapLight()
			const order = ['sunny', 'cloudy', 'rainy', 'night']
			const cur = uni.getStorageSync('sproutsync_weather') || 'sunny'
			const next = order[(order.indexOf(cur) + 1) % order.length]
			uni.setStorageSync('sproutsync_weather', next)
			const w = weather.setMockWeather(next)
			uni.showToast({ title: '天气：' + w.label, icon: 'none' })
		},
		onTriggerTilt() {
			haptics.tapMedium()
			uni.setStorageSync('sproutsync_tilt', true)
			this.setDataMode('demo')
			uni.switchTab({ url: '/pages/index/index' })
		},
		onReset() {
			haptics.tapLight()
			uni.removeStorageSync(STORAGE_KEY)
			uni.removeStorageSync('sproutsync_stage')
			uni.removeStorageSync('sproutsync_weather')
			uni.removeStorageSync('sproutsync_tilt')
			weather.setMockWeather('sunny')
			this.renderOverride({})
			uni.showToast({ title: '已重置演示数据', icon: 'none' })
		},
		goHome() {
			haptics.tapLight()
			uni.switchTab({ url: '/pages/index/index' })
		}
	}
}
</script>

<style scoped>
.lab-page {
	padding-bottom: calc(60rpx + env(safe-area-inset-bottom));
}
.content {
	position: relative;
	z-index: 4;
	padding: 24rpx 30rpx 0;
}

.lab-banner {
	display: flex;
	align-items: center;
	gap: 18rpx;
	padding: 24rpx;
}
.lab-banner-ico {
	width: 68rpx;
	height: 68rpx;
	border-radius: 20rpx;
	background: var(--jade-soft);
	display: flex;
	align-items: center;
	justify-content: center;
	flex-shrink: 0;
}
.lab-banner-body { flex: 1; }
.lab-banner-title { font-size: 28rpx; font-weight: 700; color: var(--ink); display: block; }
.lab-banner-sub { font-size: 22rpx; color: var(--muted); margin-top: 4rpx; display: block; line-height: 1.45; }

.section-title {
	font-size: 25rpx;
	font-weight: 700;
	color: var(--ink-2);
	margin: 30rpx 4rpx 14rpx;
}

.panel {
	padding: 24rpx;
}

.mode-row,
.auto-row,
.status-line {
	display: flex;
	align-items: center;
	justify-content: space-between;
	padding: 12rpx 0;
}
.row-label { font-size: 25rpx; color: var(--ink-2); font-weight: 500; }

.mode-seg {
	display: flex;
	padding: 4rpx;
	border-radius: 999rpx;
	background: rgba(24, 62, 42, 0.08);
}
.mode-btn {
	padding: 10rpx 22rpx;
	border-radius: 999rpx;
	font-size: 22rpx;
	font-weight: 600;
	color: var(--muted);
}
.mode-btn.active {
	background: #ffffff;
	color: var(--jade-deep);
	box-shadow: 0 4rpx 10rpx rgba(21, 56, 37, 0.08);
}

.preset-row {
	display: flex;
	gap: 12rpx;
	margin-top: 14rpx;
}
.preset-chip {
	font-size: 21rpx;
	font-weight: 600;
	color: var(--muted);
	padding: 8rpx 18rpx;
	border-radius: 999rpx;
	background: rgba(24, 62, 42, 0.06);
}
.preset-chip.active {
	color: var(--jade-deep);
	background: var(--jade-soft);
}

.url-row {
	display: flex;
	align-items: center;
	gap: 12rpx;
	margin: 14rpx 0 10rpx;
}
.url-input {
	flex: 1;
	height: 74rpx;
	padding: 0 20rpx;
	border-radius: 18rpx;
	background: rgba(242, 248, 244, 0.92);
	border: 1rpx solid var(--line);
	font-size: 23rpx;
	color: var(--ink);
}
.url-save {
	height: 74rpx;
	padding: 0 28rpx;
	border-radius: 18rpx;
	background: var(--jade);
	color: #ffffff;
	font-size: 24rpx;
	font-weight: 600;
	display: flex;
	align-items: center;
}

.err-box {
	margin-top: 12rpx;
	padding: 16rpx 18rpx;
	border-radius: 16rpx;
	background: var(--peach-soft);
	color: var(--peach-deep);
	font-size: 22rpx;
	line-height: 1.5;
}

.status-chip {
	font-size: 20rpx;
	font-weight: 600;
	padding: 4rpx 14rpx;
	border-radius: 999rpx;
}
.status-chip.ok { color: var(--jade-deep); background: var(--jade-soft); }
.status-chip.warn { color: var(--amber-deep); background: var(--amber-soft); }

.nodes-grid {
	display: grid;
	grid-template-columns: repeat(2, 1fr);
	gap: 14rpx;
	margin-top: 12rpx;
}
.node-box {
	padding: 18rpx 20rpx;
	border-radius: 20rpx;
	background: rgba(245, 250, 247, 0.92);
	border: 1rpx solid var(--line);
	display: flex;
	flex-direction: column;
	gap: 6rpx;
}
.node-box--full { grid-column: span 2; }
.node-head { display: flex; align-items: center; gap: 8rpx; }
.node-id { font-size: 23rpx; font-weight: 700; color: var(--ink); }
.node-role { font-size: 19rpx; color: var(--muted); }
.cover-pill {
	margin-left: auto;
	font-size: 19rpx;
	font-weight: 600;
	color: var(--amber-deep);
	background: var(--amber-soft);
	padding: 2rpx 12rpx;
	border-radius: 999rpx;
}
.node-val { font-size: 28rpx; font-weight: 700; color: var(--jade-deep); margin-top: 4rpx; }
.node-meta { font-size: 19rpx; color: var(--muted); }

.refresh-btn {
	margin-top: 20rpx;
	padding: 20rpx;
	font-size: 25rpx;
}

/* 演示台 */
.sub-label { font-size: 23rpx; color: var(--muted); margin-bottom: 14rpx; }
.state-pills {
	display: flex;
	flex-wrap: wrap;
	gap: 12rpx;
}
.state-pill {
	display: inline-flex;
	align-items: center;
	gap: 8rpx;
	padding: 14rpx 22rpx;
	border-radius: 999rpx;
	background: rgba(242, 248, 244, 0.92);
	border: 1rpx solid var(--line);
	font-size: 24rpx;
	font-weight: 600;
	color: var(--ink-2);
}
.state-pill.active {
	background: linear-gradient(135deg, var(--jade-bright), var(--jade));
	border-color: transparent;
	color: #ffffff;
}

.derive-box {
	margin-top: 22rpx;
	padding: 16rpx 20rpx;
	border-radius: 18rpx;
	background: rgba(242, 248, 244, 0.9);
}
.derive-row {
	display: flex;
	justify-content: space-between;
	padding: 8rpx 0;
}
.derive-val { font-size: 24rpx; font-weight: 700; color: var(--ink); }
.derive-val.ok { color: var(--jade-deep); }
.derive-val.off { color: var(--peach-deep); }
.derive-reason { font-size: 21rpx; color: var(--muted); padding-top: 6rpx; }

.sim-actions {
	display: grid;
	grid-template-columns: repeat(2, 1fr);
	gap: 12rpx;
	margin-top: 20rpx;
}
.sim-chip {
	text-align: center;
	padding: 18rpx 12rpx;
	border-radius: 18rpx;
	background: rgba(255, 255, 255, 0.88);
	border: 1rpx solid var(--line);
	font-size: 23rpx;
	font-weight: 600;
	color: var(--ink);
}

.json-card { padding: 22rpx; }
.json-text { font-size: 21rpx; color: var(--ink-2); white-space: pre-wrap; word-break: break-all; }

.bottom-actions {
	display: flex;
	gap: 16rpx;
	margin-top: 28rpx;
}
.bottom-actions .btn { flex: 1; padding: 22rpx; }
</style>
