<template>
	<view class="dewy-canvas tab-page-pad" :class="{ 'reduce-motion': reduceMotion }">
		<!-- 极克制暖调画廊晨光微晕 -->
		<view class="ambient-orb ambient-orb--sun orb-1"></view>
		<view class="ambient-orb ambient-orb--peach orb-2"></view>

		<!-- 沉浸式顶部安全栏 -->
		<top-bar>
			<view class="nav-brand">
				<text class="nav-greeting">{{ greeting }}</text>
				<view class="nav-name-row">
					<text class="nav-name">{{ plant.name }}</text>
					<text class="nav-stage">{{ stageLabel }}期</text>
				</view>
			</view>
			<view class="nav-right" @click="onStatusPillTap">
				<status-pill
					:state="presentation"
					:is-real="isRealMode"
					:source-label="sourceBadgeText"
				/>
			</view>
		</top-bar>

		<view class="content">
			<view class="sub-strip">
				<text class="sub-text">{{ plant.species }} · {{ daysText }}</text>
				<view v-if="isRealMode" class="sync-pill" @click="refreshLiveData(true)">
					<ui-icon name="refresh" :size="22" color="#256f4a" />
					<text class="sync-text">{{ liveLoading ? '同步中…' : liveTimeText }}</text>
				</view>
			</view>

			<!-- 开盖 / 安全保护提示条 -->
			<view v-if="guardBannerText" class="guard-ribbon glass-card">
				<view class="guard-icon">
					<ui-icon name="shield" :size="30" color="#c85a32" />
				</view>
				<text class="guard-text">{{ guardBannerText }}</text>
			</view>

			<!-- 主角舞台：沐芽盆栽 + 可点击定位的天气角标 -->
			<view class="hero-stage">
				<view class="weather-slot" @click="openWeatherSheet">
					<weather-badge :type="weather.type" :label="weather.label" :temp="weather.temp" />
				</view>

				<plant-pet
					:state-key="stateKey"
					:stage="stage"
					:bubble-text="bubbleText"
					:anim="anim"
					:tilt="tilted"
					:light-on="effectiveLightOn"
					:reduce-motion="reduceMotion"
					@pettap="onPetTap"
					@straighten="onStraighten"
					@longpress="onPetLongPress"
				/>

				<view
					v-if="tilted"
					class="straighten-btn glass-card"
					hover-class="btn-press"
					@click="onStraighten"
				>
					<ui-icon name="refresh" :size="24" color="#171918" />
					<text>扶{{ plant.name }}起来</text>
				</view>
			</view>

			<!-- 2x2 画廊级环境状态卡片 -->
			<view class="metrics-grid">
				<view class="metric-tile glass-card">
					<view class="metric-head">
						<view class="metric-ico metric-ico--amber">
							<ui-icon name="sun" :size="28" color="#d97706" />
						</view>
						<text class="metric-name">阳光</text>
						<text class="metric-tag" :class="'tag-' + luxTone">{{ luxStatusText }}</text>
					</view>
					<view class="metric-val num-tabular">{{ luxDisplay }}</view>
					<view class="metric-sub">{{ luxSubText }}</view>
				</view>

				<view class="metric-tile glass-card">
					<view class="metric-head">
						<view class="metric-ico metric-ico--cobalt">
							<ui-icon name="drop" :size="28" color="#0a66d6" />
						</view>
						<text class="metric-name">水分</text>
						<text class="metric-tag" :class="'tag-' + soilTone">{{ soilStatusText }}</text>
					</view>
					<view class="metric-val num-tabular">{{ soilDisplay }}</view>
					<view class="soil-bar">
						<view class="soil-fill" :style="{ width: soilBarPct + '%' }"></view>
					</view>
				</view>

				<view class="metric-tile glass-card">
					<view class="metric-head">
						<view class="metric-ico metric-ico--pine">
							<ui-icon name="thermometer" :size="28" color="#256f4a" />
						</view>
						<text class="metric-name">微气候</text>
						<text class="metric-tag" :class="'tag-' + airTone">{{ airStatusText }}</text>
					</view>
					<view class="metric-val num-tabular">{{ airDisplay }}</view>
					<view class="metric-sub">{{ airSubText }}</view>
				</view>

				<view class="metric-tile glass-card">
					<view class="metric-head">
						<view class="metric-ico" :class="coverTone === 'jade' ? 'metric-ico--pine' : 'metric-ico--clay'">
							<ui-icon name="shield" :size="28" :color="coverTone === 'jade' ? '#256f4a' : '#c85a32'" />
						</view>
						<text class="metric-name">养成舱</text>
						<text class="metric-tag" :class="'tag-' + coverTone">{{ coverBadgeText }}</text>
					</view>
					<view class="metric-val">{{ coverDisplay }}</view>
					<view class="metric-sub num-tabular">{{ coverSubText }}</view>
				</view>
			</view>

			<!-- AI 今日养护建议（图二同款极简清透排布，点按直达顾问页） -->
			<view class="advisor-card glass-card" hover-class="btn-press" @click="goAdvisor">
				<view class="advisor-head">
					<ui-icon name="sparkle-solid" :size="30" color="#6b7a8c" />
					<text class="advisor-title">AI 今日养护建议</text>
					<view v-if="!aiDegraded" class="advisor-live-dot"></view>
					<view class="advisor-arrow">
						<ui-icon name="chevron" :size="24" color="#9ba3aa" />
					</view>
				</view>
				<text class="advisor-text">{{ dailyWhisper }}</text>
			</view>

			<!-- 双核养护操作区 -->
			<view class="action-dock">
				<view class="action-main">
					<water-button
						:enabled="waterBtn.enabled"
						:reason="waterBtn.reason"
						:busy="waterPhase === 'WAITING' || waterPhase === 'DONE'"
						:plant-name="plant.name"
						@water="onWater"
					/>
				</view>
				<view
					class="light-toggle glass-card"
					:class="{ 'is-on': effectiveLightOn }"
					hover-class="btn-press"
					@click="onToggleLight"
				>
					<ui-icon
						name="lamp"
						:size="34"
						:color="effectiveLightOn ? '#a35404' : '#171918'"
						:stroke-width="2"
					/>
					<text class="light-label">{{ effectiveLightOn ? '补光中' : '补光' }}</text>
				</view>
			</view>
			<view v-if="!waterBtn.enabled && waterBtn.reason" class="action-hint">
				{{ waterBtn.reason }}
			</view>
		</view>

		<!-- 苹果液态透明流光玻璃居中 3 栏 Dock -->
		<floating-dock
			active="home"
			:plant-name="plant.name"
			:animate-key="dockPulse"
			:reduce-motion="reduceMotion"
		/>

		<!-- 实时天气与位置授权抽屉 -->
		<view v-if="showWeatherSheet" class="sheet-mask" @click="closeWeatherSheet">
			<view class="sheet-panel glass-card glass-card--strong" @click.stop>
				<view class="sheet-handle"></view>
				<view class="weather-sheet-head">
					<view>
						<view class="weather-city">{{ weather.city || '重庆' }} · {{ weather.label }}</view>
						<view class="weather-source">
							{{ weather.isLive ? '和风天气实时实况' : '示例天气（待后端接入和风 Key 后自动变实况）' }}
						</view>
					</view>
					<text class="weather-big-temp num-tabular">{{ weather.temp }}°C</text>
				</view>

				<view class="loc-btn btn btn--primary" hover-class="btn-press" @click="onLocateWeather">
					<ui-icon name="wifi" :size="28" color="#ffffff" />
					<text>{{ locating ? '正在获取定位与实况…' : '定位获取当前位置天气' }}</text>
				</view>

				<view class="city-label">或手动切换城市</view>
				<view class="city-chips">
					<view
						v-for="c in cityPresets"
						:key="c.name"
						class="city-chip"
						:class="{ active: weather.city === c.name }"
						@click="onSelectCity(c)"
					>{{ c.name }}</view>
				</view>
			</view>
		</view>

		<!-- 底部上拉浇水确认抽屉 -->
		<view v-if="waterPhase === 'CONFIRMING'" class="sheet-mask" @click="onWaterCancel">
			<view class="sheet-panel glass-card glass-card--strong" @click.stop="onDialogTap">
				<view class="sheet-handle"></view>
				<view class="sheet-orb">
					<ui-icon name="drop" :size="50" color="#0a66d6" :stroke-width="2" />
				</view>
				<view class="sheet-title">给{{ plant.name }}浇一次水吗？</view>
				<view class="sheet-desc">
					{{ isRealMode
						? '当前后端处于只读观察阶段，本次仅作前端演示动效，不驱动实体水泵。'
						: '单次限时定量浇水（3 秒上限），喝完后进入冷却守护。' }}
				</view>
				<view class="sheet-actions">
					<view class="btn btn--ghost" hover-class="btn-press" @click="onWaterCancel">先等等</view>
					<view class="btn btn--primary" hover-class="btn-press" @click="onWaterConfirm">好呀，浇水</view>
				</view>
			</view>
		</view>
	</view>
</template>

<script>
import * as mock from '@/utils/mock.js'
import * as state from '@/utils/state.js'
import * as format from '@/utils/format.js'
import * as motion from '@/utils/motion.js'
import * as weather from '@/utils/weather.js'
import * as profile from '@/utils/profile.js'
import * as haptics from '@/utils/haptics.js'
import * as advisor from '@/utils/advisor.js'
import { fetchLiveOverview } from '@/api/live.js'
import {
	CITY_PRESETS,
	saveLocation,
	requestUserLocation,
	fetchWeatherService,
	fetchAiAdviceService
} from '@/api/services.js'

import TopBar from '@/components/top-bar/top-bar.vue'
import FloatingDock from '@/components/floating-dock/floating-dock.vue'
import UiIcon from '@/components/ui-icon/ui-icon.vue'
import StatusPill from '@/components/status-pill/status-pill.vue'
import WeatherBadge from '@/components/weather-badge/weather-badge.vue'
import PlantPet from '@/components/plant-pet/plant-pet.vue'
import WaterButton from '@/components/water-button/water-button.vue'

export default {
	name: 'index-page',
	components: {
		TopBar,
		FloatingDock,
		UiIcon,
		StatusPill,
		WeatherBadge,
		PlantPet,
		WaterButton
	},
	data() {
		return {
			plant: profile.DEFAULT_PROFILE,
			sensor: {},
			stateKey: 'happy',
			presentation: {},
			bubbleText: '',
			anim: 'none',
			daysText: '',
			waterPhase: state.WATER_FSM.IDLE,
			waterBtn: { enabled: true, reasonCode: null, reason: '' },
			manualState: '',
			sensorOverride: {},
			reduceMotion: false,
			tilted: false,
			localLightPreview: false,
			weather: { type: 'sunny', label: '晴', temp: 22, city: '重庆', isLive: false },
			showWeatherSheet: false,
			locating: false,
			cityPresets: CITY_PRESETS,
			stage: 'grow',
			stageLabel: '成长',
			dataMode: 'demo',
			liveOverview: null,
			liveLoading: false,
			liveError: '',
			aiWhisperRemote: '',
			aiDegraded: true,
			dockPulse: 0
		}
	},
	computed: {
		greeting() {
			const h = new Date().getHours()
			if (h < 11) return '早安，照顾好今天的绿意'
			if (h < 14) return '午安，看看阳光够不够'
			if (h < 19) return '下午好，陪它一起舒展'
			return '晚上好，安静陪伴的时刻'
		},
		isRealMode() {
			return this.dataMode === 'real'
		},
		sourceBadgeText() {
			if (!this.isRealMode) return '演示'
			if (this.liveError) return '离线'
			return this.liveOverview && this.liveOverview.ready ? '实时' : '连接中'
		},
		liveTimeText() {
			if (this.liveError) return '未连上后端'
			const ts = this.sensor && this.sensor.lastUpdatedAt
			if (!ts) return '等待设备上报'
			const d = new Date(ts)
			const pad = (n) => (n < 10 ? '0' + n : '' + n)
			return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())} 更新`
		},
		effectiveLightOn() {
			return !!(this.sensor.lightOn || this.localLightPreview)
		},
		dailyWhisper() {
			if (this.aiWhisperRemote && !this.localLightPreview) return this.aiWhisperRemote
			return advisor.buildDailyWhisper(
				Object.assign({}, this.sensor, { lightOn: this.effectiveLightOn }),
				this.plant.name,
				this.isRealMode && !this.liveError
			)
		},
		guardBannerText() {
			const dev = state.deriveDeviceState(this.sensor)
			if (dev.coverState === 'OPEN') return '舱盖正打开，已贴心锁定水泵，放心整理植物吧'
			if (dev.coverState === 'UNKNOWN') {
				return this.isRealMode
					? '舱盖状态待确认，安全保护已自动暂停浇水'
					: '舱盖状态未知，保守安全保护生效中'
			}
			if (dev.safetyMode === 'FAULT') return '养成舱进入故障保护，已暂停执行器动作'
			return ''
		},
		effectiveLux() {
			if (this.sensor.lux != null) return this.sensor.lux
			if (this.sensor.feedbackLux != null) return this.sensor.feedbackLux
			return null
		},
		luxDisplay() {
			if (this.effectiveLux == null) return '—'
			return Math.round(this.effectiveLux) + ' lx'
		},
		luxTone() {
			if (this.effectiveLux == null) return 'muted'
			return this.effectiveLux < state.LUX_LOW_THRESHOLD ? 'amber' : 'jade'
		},
		luxStatusText() {
			if (this.effectiveLux == null) return '待感知'
			return this.effectiveLux < state.LUX_LOW_THRESHOLD ? '偏柔和' : '明亮'
		},
		luxSubText() {
			if (this.sensor.lux == null && this.sensor.feedbackLux != null) return '来自补光区参考光照'
			if (this.effectiveLightOn) return '柔和补光已开启'
			return this.effectiveLux == null ? '等待光照节点上报' : '适宜散射光区间'
		},
		soilQuality() { return state.getQuality(this.sensor, 'soil') },
		soilDisplay() {
			if (this.soilQuality !== 'ok' || this.sensor.soilMoisturePct == null) return '—'
			return Math.round(this.sensor.soilMoisturePct) + '%'
		},
		soilTone() {
			if (this.soilQuality !== 'ok') return 'amber'
			if (this.sensor.soilMoisturePct < state.SOIL_DRY_THRESHOLD_PCT) return 'sky'
			return 'jade'
		},
		soilStatusText() {
			if (this.soilQuality === 'not_installed') return '待接入'
			if (this.soilQuality !== 'ok') return format.qualityLabel(this.soilQuality)
			if (this.sensor.soilMoisturePct < state.SOIL_DRY_THRESHOLD_PCT) return '偏干'
			if (this.sensor.soilMoisturePct >= state.SOIL_WET_THRESHOLD_PCT) return '饱满'
			return '舒适'
		},
		soilBarPct() {
			if (this.soilQuality !== 'ok' || this.sensor.soilMoisturePct == null) return 0
			return Math.max(4, Math.min(100, Math.round(this.sensor.soilMoisturePct)))
		},
		airQuality() { return state.getQuality(this.sensor, 'air') },
		airDisplay() {
			if (this.airQuality !== 'ok' || this.sensor.temperatureC == null) return '—'
			return `${this.sensor.temperatureC}°C`
		},
		airTone() { return this.airQuality === 'ok' ? 'jade' : 'amber' },
		airStatusText() {
			return this.airQuality === 'ok' ? '舒适' : (this.airQuality === 'not_installed' ? '待接入' : format.qualityLabel(this.airQuality))
		},
		airSubText() {
			if (this.airQuality === 'ok' && this.sensor.humidityPct != null) {
				return `空气湿度 ${this.sensor.humidityPct}%`
			}
			return '温湿度探头待接入'
		},
		coverTone() { return this.sensor.coverState === 'CLOSED' ? 'jade' : 'peach' },
		coverBadgeText() {
			if (this.sensor.coverState === 'CLOSED') return '已守护'
			if (this.sensor.coverState === 'OPEN') return '开盖中'
			return '待确认'
		},
		coverDisplay() {
			if (this.sensor.coverState === 'CLOSED') return '舱盖合好'
			if (this.sensor.coverState === 'OPEN') return '开盖照料'
			return '状态待确认'
		},
		coverSubText() {
			if (this.sensor.pitchDeg != null) {
				const r = this.sensor.rollDeg != null ? ` / ${Number(this.sensor.rollDeg).toFixed(1)}°` : ''
				return `倾角 ${Number(this.sensor.pitchDeg).toFixed(1)}°${r}`
			}
			return '本地安全保护时刻在线'
		}
	},
	onLoad() {
		this._timers = []
		this._pollTimer = null
		this._lastPetLineAt = 0
		this.hideNativeTab()
		this.syncAll()
	},
	onShow() {
		this.hideNativeTab()
		this.dockPulse += 1
		this.syncAll()
		this.startAutoRefreshIfNeeded()

		if (uni.getStorageSync('sproutsync_tilt')) {
			this.playTilt()
			uni.showModal({
				title: `${this.plant.name}歪倒啦`,
				content: '哎呀，我不小心歪倒了～ 快把我扶起来吧！',
				confirmText: '扶起来',
				cancelText: '先看看',
				success: (res) => {
					if (res.confirm) this.onStraighten()
				}
			})
		}
	},
	onHide() { this.stopAutoRefresh() },
	onUnload() {
		this.stopAutoRefresh()
		if (this._timers) {
			this._timers.forEach(clearTimeout)
			this._timers = []
		}
	},
	methods: {
		hideNativeTab() {
			const app = typeof getApp === 'function' ? getApp() : null
			if (app && app.globalData && app.globalData._tabHidden) return
			if (typeof uni.hideTabBar === 'function') {
				uni.hideTabBar({
					animation: false,
					success: () => {
						if (app && app.globalData) app.globalData._tabHidden = true
					},
					fail: () => {}
				})
			}
		},
		syncAll() {
			this.plant = profile.getProfile()
			const prefs = profile.getConnectionPrefs()
			this.dataMode = prefs.dataMode || 'demo'
			const override = uni.getStorageSync('sproutsync_debug_override') || {}
			this.sensorOverride = override
			this.manualState = override.manualState || ''
			motion.sync(this)
			this.loadWeather()
			this.syncStage()
			this.applySnapshot()
			this.tryLoadRemoteAdvice()
			if (this.isRealMode) {
				this.refreshLiveData(false)
			}
		},
		startAutoRefreshIfNeeded() {
			this.stopAutoRefresh()
			const prefs = profile.getConnectionPrefs()
			if (this.isRealMode && prefs.autoRefresh !== false) {
				this._pollTimer = setInterval(() => {
					this.refreshLiveData(false)
				}, 4000)
			}
		},
		stopAutoRefresh() {
			if (this._pollTimer) {
				clearInterval(this._pollTimer)
				this._pollTimer = null
			}
		},
		async tryLoadRemoteAdvice() {
			const res = await fetchAiAdviceService({
				sensor: this.sensor,
				plant: this.plant,
				weather: this.weather,
				isReal: this.isRealMode && !this.liveError
			})
			this.aiDegraded = !!res.degraded
			this.aiWhisperRemote = res.degraded ? '' : res.whisper
		},
		async refreshLiveData(showFeedback) {
			if (this.liveLoading) return
			this.liveLoading = true
			try {
				const overview = await fetchLiveOverview({ source: 'REAL', limit: 8 })
				this.liveOverview = overview
				this.liveError = ''
				this.applySnapshot()
				if (showFeedback) {
					haptics.tapLight()
					uni.showToast({ title: '已同步最新状态', icon: 'none', duration: 1200 })
				}
			} catch (e) {
				this.liveError = (e && e.message) || '后端暂未连接'
				if (showFeedback) {
					uni.showToast({ title: '暂未连上后端服务', icon: 'none', duration: 1600 })
				}
			} finally {
				this.liveLoading = false
			}
		},
		syncStage() {
			const override = uni.getStorageSync('sproutsync_stage')
			const days = (this.plant && this.plant.daysTogether) || 0
			const stage = override || state.deriveStage(days)
			this.stage = stage
			this.stageLabel = state.STAGE_LABELS[stage] || ''
		},
		loadWeather(locOverride) {
			weather.fetchWeather(locOverride).then((w) => {
				this.weather = w
			}).catch(() => {})
		},
		openWeatherSheet() {
			haptics.tapLight()
			this.showWeatherSheet = true
		},
		closeWeatherSheet() {
			this.showWeatherSheet = false
		},
		async onLocateWeather() {
			if (this.locating) return
			this.locating = true
			try {
				const loc = await requestUserLocation()
				const w = await fetchWeatherService(loc)
				this.weather = w
				uni.showToast({
					title: w.isLive ? `已更新 ${w.city} 实况天气` : '定位成功（待后端接入和风实况）',
					icon: 'none'
				})
				this.showWeatherSheet = false
			} catch (e) {
				uni.showToast({ title: (e && e.message) || '定位失败，请手动选城市', icon: 'none', duration: 2000 })
			} finally {
				this.locating = false
			}
		},
		async onSelectCity(c) {
			haptics.tapLight()
			const loc = saveLocation({ mode: 'city', city: c.name, lat: c.lat, lon: c.lon })
			const w = await fetchWeatherService(loc)
			this.weather = w
			this.showWeatherSheet = false
			uni.showToast({ title: `已切换至 ${c.name}`, icon: 'none' })
		},
		playTilt() {
			this.tilted = false
			this.bubbleText = '哎呀！我不小心歪倒了～'
			this.$nextTick(() => {
				this.later(() => { this.tilted = true }, 30)
			})
		},
		onStraighten() {
			haptics.tapMedium()
			uni.removeStorageSync('sproutsync_tilt')
			this.tilted = false
			this.bubbleText = '谢谢你扶我起来～ 又精神满满啦！'
		},
		later(fn, ms) {
			const id = setTimeout(fn, ms)
			this._timers.push(id)
			return id
		},
		applySnapshot() {
			let sensor
			if (this.isRealMode && this.liveOverview && this.liveOverview.sensor) {
				sensor = Object.assign({}, this.liveOverview.sensor)
			} else {
				const override = this.sensorOverride || {}
				const sensorOnly = {}
				Object.keys(override).forEach((k) => {
					if (k !== 'manualState') sensorOnly[k] = override[k]
				})
				sensor = mock.getSnapshot(sensorOnly).sensor
			}

			const stateKey = state.derivePlantState(sensor, this.isRealMode ? '' : this.manualState)
			const btn = state.deriveWaterButton(sensor, stateKey)
			const pres = state.getPresentation(stateKey)

			this.sensor = sensor
			this.stateKey = stateKey
			this.presentation = pres
			if (this.anim === 'none' && !this.tilted) {
				this.bubbleText = pres.bubble
			}
			this.waterBtn = btn
			this.daysText = format.daysText(this.plant.daysTogether)
			uni.setStorageSync('sproutsync_active_snapshot', {
				sensor,
				weather: this.weather,
				isReal: this.isRealMode && !this.liveError,
				updatedAt: Date.now()
			})
		},
		onStatusPillTap() {
			haptics.tapLight()
			if (this.isRealMode) {
				this.refreshLiveData(true)
			} else {
				uni.showToast({
					title: '当前为演示预览，可在「我的 → 实验室」切换实时连线',
					icon: 'none',
					duration: 2000
				})
			}
		},
		onPetTap() {
			if (this.tilted) { this.onStraighten(); return }
			if (this.waterPhase === state.WATER_FSM.WAITING) return
			haptics.tapLight()
			const now = Date.now()
			let line = mock.PET_LINES[Math.floor(Math.random() * mock.PET_LINES.length)]
			if (now - this._lastPetLineAt < 500 && line === this.bubbleText) {
				line = mock.PET_LINES[(mock.PET_LINES.indexOf(line) + 1) % mock.PET_LINES.length]
			}
			this._lastPetLineAt = now
			this.anim = 'pat'
			this.bubbleText = line
			this.later(() => { this.anim = 'none' }, 640)
		},
		onPetLongPress() {
			haptics.tapMedium()
			uni.navigateTo({ url: '/pages/debug/debug' })
		},
		onToggleLight() {
			haptics.tapMedium()
			this.localLightPreview = !this.localLightPreview
			this.bubbleText = this.localLightPreview
				? '暖暖的柔光洒下来了，好舒服～'
				: '关掉补光，休息一下眼睛～'
			uni.showToast({
				title: this.localLightPreview ? '柔和补光已开启（界面演示）' : '已关闭柔和补光',
				icon: 'none',
				duration: 1500
			})
		},
		onWater() {
			if (!state.canTransition(this.waterPhase, state.WATER_FSM.CONFIRMING)) return
			if (!this.waterBtn.enabled) {
				uni.showToast({ title: this.waterBtn.reason, icon: 'none' })
				return
			}
			this.waterPhase = state.WATER_FSM.CONFIRMING
		},
		onWaterCancel() {
			if (!state.canTransition(this.waterPhase, state.WATER_FSM.IDLE)) return
			haptics.tapLight()
			this.waterPhase = state.WATER_FSM.IDLE
			this.bubbleText = '好呀，那等会儿再喝～'
		},
		onDialogTap() {},
		onWaterConfirm() {
			if (!state.canTransition(this.waterPhase, state.WATER_FSM.WAITING)) return
			haptics.tapMedium()
			this.waterPhase = state.WATER_FSM.WAITING
			this.anim = 'water'
			this.bubbleText = '咕噜咕噜… 好清甜的水！'

			this.later(() => {
				if (!this.isRealMode) {
					this.sensorOverride = Object.assign({}, this.sensorOverride, {
						soilMoisturePct: 76,
						pumpMode: 'COOLDOWN'
					})
				}
				this.waterPhase = state.WATER_FSM.DONE
				this.anim = 'none'
				this.applySnapshot()
				this.bubbleText = '喝饱啦，谢谢你照顾我～'
				uni.showToast({ title: '喝饱啦（演示）', icon: 'success', duration: 1300 })
				this.later(() => {
					if (this.waterPhase === state.WATER_FSM.DONE) {
						this.waterPhase = state.WATER_FSM.IDLE
					}
				}, state.WATER_DONE_MS)
			}, state.WATER_WAIT_MS)
		},
		goAdvisor() {
			haptics.tapLight()
			uni.navigateTo({ url: '/pages/advisor/advisor' })
		}
	}
}
</script>

<style scoped>
.orb-1 { width: 420rpx; height: 420rpx; top: -120rpx; right: -140rpx; }
.orb-2 { width: 360rpx; height: 360rpx; bottom: 260rpx; left: -160rpx; }

.nav-brand { display: flex; flex-direction: column; }
.nav-greeting { font-size: 20rpx; color: var(--muted); letter-spacing: 0.5rpx; }
.nav-name-row { display: flex; align-items: center; gap: 12rpx; margin-top: 2rpx; }
.nav-name { font-size: 40rpx; font-weight: 700; color: var(--ink); line-height: 1.15; }
.nav-stage {
	font-size: 20rpx;
	font-weight: 600;
	color: var(--pine-deep);
	background: var(--pine-soft);
	padding: 3rpx 14rpx;
	border-radius: 999rpx;
}

.content {
	position: relative;
	z-index: 4;
	padding: 12rpx 30rpx 0;
	box-sizing: border-box;
}

.sub-strip {
	display: flex;
	align-items: center;
	justify-content: space-between;
	margin-bottom: 12rpx;
}
.sub-text { font-size: 24rpx; color: var(--muted); }
.sync-pill {
	display: inline-flex;
	align-items: center;
	gap: 6rpx;
	padding: 6rpx 16rpx;
	border-radius: 999rpx;
	background: #ffffff;
	border: 1rpx solid var(--line);
}
.sync-text { font-size: 20rpx; color: var(--ink-2); font-variant-numeric: tabular-nums; }

.guard-ribbon {
	display: flex;
	align-items: center;
	gap: 14rpx;
	padding: 18rpx 22rpx;
	margin-bottom: 12rpx;
	background: var(--clay-soft);
	border-color: rgba(200, 90, 50, 0.24);
}
.guard-icon { display: flex; align-items: center; justify-content: center; flex-shrink: 0; }
.guard-text { font-size: 23rpx; color: var(--clay-deep); font-weight: 500; line-height: 1.45; }

.hero-stage { position: relative; padding: 6rpx 0 12rpx; }
.weather-slot { position: absolute; top: 8rpx; right: 0; z-index: 18; }
.straighten-btn {
	width: max-content;
	margin: 10rpx auto 0;
	padding: 12rpx 28rpx;
	border-radius: 999rpx;
	display: flex;
	align-items: center;
	gap: 8rpx;
	font-size: 24rpx;
	font-weight: 600;
	color: var(--ink);
}

.metrics-grid {
	display: grid;
	grid-template-columns: repeat(2, 1fr);
	gap: 16rpx;
	margin-top: 12rpx;
}
.metric-tile {
	padding: 22rpx 24rpx;
	box-sizing: border-box;
	display: flex;
	flex-direction: column;
	justify-content: space-between;
	min-height: 160rpx;
}
.metric-head { display: flex; align-items: center; gap: 10rpx; }
.metric-ico {
	width: 44rpx;
	height: 44rpx;
	border-radius: 14rpx;
	display: flex;
	align-items: center;
	justify-content: center;
	flex-shrink: 0;
}
.metric-ico--amber { background: var(--amber-soft); }
.metric-ico--cobalt { background: var(--cobalt-soft); }
.metric-ico--pine { background: var(--pine-soft); }
.metric-ico--clay { background: var(--clay-soft); }

.metric-name { font-size: 24rpx; font-weight: 600; color: var(--ink-2); flex: 1; }
.metric-tag {
	font-size: 18rpx;
	font-weight: 600;
	padding: 3rpx 12rpx;
	border-radius: 999rpx;
}
.tag-jade { color: var(--pine-deep); background: var(--pine-soft); }
.tag-amber { color: var(--amber-deep); background: var(--amber-soft); }
.tag-sky { color: var(--cobalt-deep); background: var(--cobalt-soft); }
.tag-peach { color: var(--clay-deep); background: var(--clay-soft); }
.tag-muted { color: var(--muted); background: #f0efe9; }

.metric-val {
	font-size: 36rpx;
	font-weight: 700;
	color: var(--ink);
	margin-top: 14rpx;
	line-height: 1.2;
}
.metric-sub {
	font-size: 20rpx;
	color: var(--muted);
	margin-top: 8rpx;
	white-space: nowrap;
	overflow: hidden;
	text-overflow: ellipsis;
}

.soil-bar {
	width: 100%;
	height: 10rpx;
	border-radius: 999rpx;
	background: #ebf3fe;
	margin-top: 14rpx;
	overflow: hidden;
}
.soil-fill {
	height: 100%;
	border-radius: 999rpx;
	background: linear-gradient(90deg, #3b8ef2, #0a66d6);
	transition: width 400ms ease;
}

.advisor-card {
	display: flex;
	flex-direction: column;
	gap: 10rpx;
	padding: 24rpx 28rpx;
	margin-top: 16rpx;
	background: rgba(255, 255, 255, 0.88);
	backdrop-filter: blur(20px) saturate(160%);
	-webkit-backdrop-filter: blur(20px) saturate(160%);
	border-color: rgba(255, 255, 255, 0.94);
}
.advisor-head {
	display: flex;
	align-items: center;
	gap: 10rpx;
}
.advisor-title {
	font-size: 27rpx;
	font-weight: 700;
	color: var(--ink);
}
.advisor-live-dot {
	width: 10rpx;
	height: 10rpx;
	border-radius: 50%;
	background: var(--cobalt);
}
.advisor-arrow {
	margin-left: auto;
	display: flex;
	align-items: center;
}
.advisor-text {
	font-size: 24rpx;
	color: var(--ink-2);
	line-height: 1.55;
	display: block;
}

.action-dock {
	display: flex;
	align-items: center;
	gap: 16rpx;
	margin-top: 20rpx;
}
.action-main { flex: 1; }
.light-toggle {
	width: 176rpx;
	height: 98rpx;
	border-radius: 999rpx;
	display: flex;
	align-items: center;
	justify-content: center;
	gap: 8rpx;
	flex-shrink: 0;
	background: #ffffff;
	transition: transform 200ms cubic-bezier(0.34, 1.56, 0.64, 1), background 220ms ease;
}
.light-toggle.is-on {
	background: var(--amber-soft);
	border-color: rgba(217, 119, 6, 0.35);
	box-shadow: 0 10rpx 22rpx rgba(217, 119, 6, 0.16);
}
.light-label { font-size: 26rpx; font-weight: 600; color: var(--ink); }
.light-toggle.is-on .light-label { color: var(--amber-deep); }
.action-hint { text-align: center; font-size: 22rpx; color: var(--muted); margin-top: 12rpx; }

/* 底部抽屉通用 */
.sheet-mask {
	position: fixed;
	top: 0;
	right: 0;
	bottom: 0;
	left: 0;
	z-index: 120;
	background: rgba(23, 25, 24, 0.32);
	backdrop-filter: blur(8px);
	-webkit-backdrop-filter: blur(8px);
	display: flex;
	align-items: flex-end;
	justify-content: center;
	padding: 24rpx;
	padding-bottom: calc(28rpx + env(safe-area-inset-bottom));
	box-sizing: border-box;
}
.sheet-panel {
	width: 100%;
	max-width: 680rpx;
	border-radius: 40rpx;
	padding: 20rpx 34rpx 34rpx;
	box-sizing: border-box;
	text-align: center;
	animation: sheet-up 260ms cubic-bezier(0.22, 1, 0.36, 1) forwards;
}
@keyframes sheet-up {
	0% { transform: translateY(70rpx); opacity: 0.4; }
	100% { transform: translateY(0); opacity: 1; }
}
.sheet-handle {
	width: 72rpx;
	height: 8rpx;
	border-radius: 999rpx;
	background: rgba(23, 25, 24, 0.14);
	margin: 0 auto 24rpx;
}
.sheet-orb {
	width: 100rpx;
	height: 100rpx;
	border-radius: 50%;
	margin: 0 auto;
	background: var(--cobalt-soft);
	display: flex;
	align-items: center;
	justify-content: center;
}
.sheet-title { font-size: 34rpx; font-weight: 700; color: var(--ink); margin-top: 20rpx; }
.sheet-desc { font-size: 24rpx; color: var(--muted); margin-top: 12rpx; line-height: 1.55; }
.sheet-actions { display: flex; gap: 18rpx; margin-top: 32rpx; }
.sheet-actions .btn { flex: 1; padding: 24rpx; }

/* 天气定位抽屉 */
.weather-sheet-head {
	display: flex;
	align-items: center;
	justify-content: space-between;
	text-align: left;
	margin-bottom: 24rpx;
}
.weather-city { font-size: 34rpx; font-weight: 700; color: var(--ink); }
.weather-source { font-size: 21rpx; color: var(--muted); margin-top: 6rpx; }
.weather-big-temp { font-size: 48rpx; font-weight: 700; color: var(--ink); }
.loc-btn { margin-bottom: 24rpx; padding: 22rpx; font-size: 26rpx; }
.city-label { font-size: 22rpx; color: var(--muted); text-align: left; margin-bottom: 12rpx; }
.city-chips { display: flex; flex-wrap: wrap; gap: 12rpx; }
.city-chip {
	padding: 12rpx 24rpx;
	border-radius: 999rpx;
	background: #f2f1ec;
	font-size: 24rpx;
	font-weight: 600;
	color: var(--ink-2);
}
.city-chip.active {
	background: var(--ink);
	color: #ffffff;
}
</style>
