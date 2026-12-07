<template>
	<view class="page bg-flow" :class="{ 'reduce-motion': reduceMotion }">
		<!-- 背景光斑 -->
		<view class="glow glow-mint g1"></view>
		<view class="glow glow-sun g2"></view>
		<view class="glow glow-water g3"></view>

		<!-- 顶部 -->
		<view class="topbar">
			<view>
				<view class="eyebrow">SPROUTSYNC · 云养盆栽</view>
				<view class="name">小绿</view>
				<view class="sub">绿萝 · {{ stageLabel }}期 · {{ daysText }}</view>
			</view>
			<status-pill :state="presentation" quality="演示数据" />
		</view>

		<!-- 主角：盆栽 -->
		<view class="pet-area">
			<!-- 天气角标：盆栽右上角 -->
			<view class="weather-slot">
				<weather-badge :type="weather.type" :label="weather.label" />
			</view>
			<plant-pet
				:state-key="stateKey"
				:stage="stage"
				:bubble-text="bubbleText"
				:anim="anim"
				:tilt="tilted"
				:reduce-motion="reduceMotion"
				@pettap="onPetTap"
				@straighten="onStraighten"
				@longpress="onPetLongPress"
			/>
			<view
				v-if="tilted"
				class="straighten-btn"
				hover-class="straighten-hover"
				@click="onStraighten"
			>扶小绿起来 ↺</view>
		</view>

		<!-- 浇水 -->
		<view class="water-area">
			<water-button
				class="water-slot"
				:enabled="waterBtn.enabled"
				:reason="waterBtn.reason"
				:busy="waterPhase === 'WAITING' || waterPhase === 'DONE'"
				@water="onWater"
			/>
		</view>

		<!-- 次级入口 -->
		<view class="links">
			<view class="link" hover-class="link-hover" @click="goDetail">看看小绿今天做了什么 ›</view>
			<view class="link quiet" hover-class="link-hover" @click="goSettings">照料小贴士 ›</view>
		</view>

		<!-- 调试入口：角落低调小按钮 -->
		<view class="debug-entry" hover-class="debug-hover" :aria-label="'进入调试模式'" @click="goDebug">
			<view class="debug-dot"></view>
			<text>调试</text>
		</view>

		<!-- 确认弹窗 -->
		<view v-if="waterPhase === 'CONFIRMING'" class="mask" @click="onWaterCancel">
			<view class="dialog card" @click.stop="onDialogTap">
				<view class="dialog-emoji">💧</view>
				<view class="dialog-title">给小绿浇水吗？</view>
				<view class="dialog-desc">它会开心地晃晃叶子哦～</view>
				<view class="dialog-actions">
					<view class="btn btn--ghost" @click="onWaterCancel">再等等</view>
					<view class="btn btn--primary" @click="onWaterConfirm">好呀，浇水</view>
				</view>
			</view>
		</view>
	</view>
</template>

<script>
/**
 * 首页（呼吸绿岛风格）：盆栽主视觉 + 浇水状态机 + 调试入口
 * 全程本地 mock，无网络请求 / MQTT / 命令下发
 */
import * as mock from '@/utils/mock.js'
import * as state from '@/utils/state.js'
import * as format from '@/utils/format.js'
import * as motion from '@/utils/motion.js'
import * as weather from '@/utils/weather.js'

import StatusPill from '@/components/status-pill/status-pill.vue'
import WeatherBadge from '@/components/weather-badge/weather-badge.vue'
import PlantPet from '@/components/plant-pet/plant-pet.vue'
import WaterButton from '@/components/water-button/water-button.vue'

export default {
	name: 'index-page',
	components: { StatusPill, WeatherBadge, PlantPet, WaterButton },
	data() {
		return {
			plant: {},
			sensor: {},
			stateKey: 'happy',
			presentation: {},
			bubbleText: '',
			anim: 'none',
			daysText: '',
			// 浇水状态机（前端 UI 交互态）
			waterPhase: state.WATER_FSM.IDLE,
			waterBtn: { enabled: true, reasonCode: null, reason: '' },
			// 调试
			debugEnabled: false,
			manualState: '',
			sensorOverride: {},
			reduceMotion: false,
			tilted: false,
			weather: { type: 'sunny', label: '晴', temp: 22 },
			stage: 'grow',
			stageLabel: '成长'
		}
	},
	onLoad() {
		this._timers = []
		this._lastPetLineAt = 0
		this.applySnapshot()
		this.loadWeather()
	},
	onShow() {
		// 从调试页返回时，读取调试设置（轻量状态刷新）
		const override = uni.getStorageSync('sproutsync_debug_override') || {}
		this.sensorOverride = override
		this.manualState = override.manualState || ''
		this.applySnapshot()
		motion.sync(this)
		this.loadWeather()
		this.syncStage()

		// 调试页触发的倾倒演示：播放动画 + 弹提示
		if (uni.getStorageSync('sproutsync_tilt')) {
			this.playTilt()
			uni.showModal({
				title: '小绿歪倒了',
				content: '哎呀，我不小心歪倒了～ 快把我扶起来吧！',
				confirmText: '扶起来',
				cancelText: '再看看',
				success: (res) => {
					if (res.confirm) this.onStraighten()
				}
			})
		}
	},
	onUnload() {
		// 清理全部定时器
		if (this._timers) {
			this._timers.forEach(clearTimeout)
			this._timers = []
		}
	},
	methods: {
		/** 成长阶段：调试页可覆盖，否则按陪伴天数自动推导 */
		syncStage() {
			const override = uni.getStorageSync('sproutsync_stage')
			const days = (this.plant && this.plant.daysTogether) || 0
			const stage = override || state.deriveStage(days)
			this.stage = stage
			this.stageLabel = state.STAGE_LABELS[stage] || ''
		},

		/** 加载天气（当前 mock，默认晴；接真实 API 时只改 weather.js） */
		loadWeather() {
			const saved = uni.getStorageSync('sproutsync_weather')
			if (saved) weather.setMockWeather(saved)
			weather.fetchWeather().then((w) => {
				this.weather = w
			}).catch(() => {
				// 失败不打扰用户，保持默认晴
			})
		},

		/** 播放倾倒动画：先置 false 再隔一帧置 true，强制 class 变化以重播动画 */
		playTilt() {
			this.tilted = false
			this.bubbleText = '哎呀！我不小心歪倒了～'
			this.$nextTick(() => {
				this.later(() => {
					this.tilted = true
				}, 30)
			})
		},

		/** 扶起盆栽：清除倾倒标记，恢复动画 */
		onStraighten() {
			uni.removeStorageSync('sproutsync_tilt')
			this.tilted = false
			this.bubbleText = '谢谢你扶我起来～ 我又精神啦！'
		},

		later(fn, ms) {
			const id = setTimeout(fn, ms)
			this._timers.push(id)
			return id
		},

		/** 当前数据快照 + 派生状态 + 按钮 */
		applySnapshot() {
			const override = this.sensorOverride || {}
			const sensorOnly = {}
			Object.keys(override).forEach((k) => {
				if (k !== 'manualState') sensorOnly[k] = override[k]
			})
			const data = mock.getSnapshot(sensorOnly)
			const stateKey = state.derivePlantState(data.sensor, this.manualState)
			// 参数顺序：先传感器快照，再情绪（用于休眠判断）
			const btn = state.deriveWaterButton(data.sensor, stateKey)
			const pres = state.getPresentation(stateKey)

			this.plant = data.plant
			this.sensor = data.sensor
			this.stateKey = stateKey
			this.presentation = pres
			this.bubbleText = pres.bubble
			this.waterBtn = btn
			this.daysText = format.daysText(data.plant.daysTogether)
		},

		/** 摸摸头：随机台词（500ms 内不重复）+ 摆动动画 */
		onPetTap() {
			// 倾倒状态下点按等于扶起，不播摸头动画（双保险，组件层已分流）
			if (this.tilted) {
				this.onStraighten()
				return
			}
			if (this.waterPhase === state.WATER_FSM.WAITING) return
			const now = Date.now()
			let line = mock.PET_LINES[Math.floor(Math.random() * mock.PET_LINES.length)]
			if (now - this._lastPetLineAt < 500 && line === this.bubbleText) {
				line = mock.PET_LINES[(mock.PET_LINES.indexOf(line) + 1) % mock.PET_LINES.length]
			}
			this._lastPetLineAt = now
			this.anim = 'pat'
			this.bubbleText = line
			this.later(() => {
				this.anim = 'none'
			}, 400)
		},

		/** 长按盆栽 → 直接进调试页 */
		onPetLongPress() {
			this.goDebug()
		},

		/** 浇水按钮：IDLE → CONFIRMING */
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
			this.waterPhase = state.WATER_FSM.IDLE
			this.bubbleText = '好呀，那下次再喝～'
		},

		/** 阻止弹窗内容区点击冒泡到遮罩（避免误关） */
		onDialogTap() {},

		/** 确认：CONFIRMING → WAITING(2s) → DONE(1.5s) → IDLE
		 *  DONE 副作用：土壤湿度上升 + 泵进入冷却期，重派生状态与按钮 */
		onWaterConfirm() {
			if (!state.canTransition(this.waterPhase, state.WATER_FSM.WAITING)) return
			this.waterPhase = state.WATER_FSM.WAITING
			this.anim = 'water'
			this.bubbleText = '咕噜咕噜…'

			this.later(() => {
				// 模拟浇水写入前端状态（不发送任何真实命令）
				// 按契约：土壤湿度上升 + 泵进入冷却期，避免再次立即启动
				this.sensorOverride = Object.assign({}, this.sensorOverride, {
					soilMoisturePct: 78,
					pumpMode: 'COOLDOWN'
				})
				this.applySnapshot()
				this.waterPhase = state.WATER_FSM.DONE
				this.anim = 'none'
				this.bubbleText = '喝饱啦，谢谢你～'
				uni.showToast({ title: '喝饱啦（演示）', icon: 'success', duration: 1200 })
				this.later(() => {
					if (this.waterPhase === state.WATER_FSM.DONE) {
						this.waterPhase = state.WATER_FSM.IDLE
					}
				}, state.WATER_DONE_MS)
			}, state.WATER_WAIT_MS)
		},

		goDetail() {
			uni.switchTab({ url: '/pages/detail/detail' })
		},
		goSettings() {
			uni.switchTab({ url: '/pages/settings/settings' })
		},
		goDebug() {
			uni.switchTab({ url: '/pages/debug/debug' })
		}
	}
}
</script>

<style scoped>
.page {
	min-height: 100vh;
	padding: 36rpx 32rpx 80rpx;
	box-sizing: border-box;
	position: relative;
	overflow: hidden;
}
.glow { position: absolute; border-radius: 50%; pointer-events: none; }
.g1 { width: 300rpx; height: 300rpx; top: -60rpx; left: -80rpx; }
.g2 { width: 340rpx; height: 340rpx; bottom: 120rpx; right: -100rpx; }
.g3 { width: 260rpx; height: 260rpx; top: 45%; left: -110rpx; }

.topbar {
	display: flex;
	align-items: flex-start;
	justify-content: space-between;
	gap: 16rpx;
	position: relative;
	z-index: 2;
}
.name { font-size: 44rpx; font-weight: 600; margin-top: 12rpx; color: var(--ink); }
.sub { font-size: 24rpx; color: var(--muted); margin-top: 4rpx; }

.pet-area {
	margin-top: 16rpx;
	position: relative;
	z-index: 2;
}
/* 天气角标定位：盆栽区域的右上角 */
.weather-slot {
	position: absolute;
	top: 6rpx;
	right: 4rpx;
	z-index: 10;
}

.straighten-btn {
	width: max-content;
	margin: 8rpx auto 0;
	padding: 12rpx 28rpx;
	border-radius: 999rpx;
	background: var(--glass-strong);
	border: 1rpx solid var(--line);
	font-size: 24rpx;
	color: var(--mint-deep);
	position: relative;
	z-index: 4;
}
.straighten-hover { opacity: 0.6; }

/* 浇水区：显式居中，组件宿主撑满可用宽度 */
.water-area {
	margin-top: 28rpx;
	position: relative;
	z-index: 2;
	display: flex;
	justify-content: center;
	width: 100%;
}
.water-slot { width: 100%; }

.links { margin-top: 32rpx; position: relative; z-index: 2; text-align: center; }
.link { font-size: 26rpx; color: var(--mint-deep); margin-bottom: 16rpx; }
.link.quiet { color: var(--muted); font-size: 24rpx; }
.link-hover { opacity: 0.6; }

/* 调试入口：右下角低调圆按钮 */
.debug-entry {
	position: fixed;
	right: 28rpx;
	bottom: calc(32rpx + env(safe-area-inset-bottom));
	z-index: 30;
	display: flex;
	align-items: center;
	gap: 8rpx;
	background: var(--glass-strong);
	border: 1rpx solid var(--line);
	border-radius: 999rpx;
	padding: 12rpx 22rpx;
	font-size: 22rpx;
	color: var(--muted);
	box-shadow: var(--shadow-sm);
}
.debug-hover { opacity: 0.6; }
.debug-dot {
	width: 12rpx;
	height: 12rpx;
	border-radius: 50%;
	background: var(--sun);
}

/* 弹窗 */
.mask {
	position: fixed;
	left: 0;
	top: 0;
	right: 0;
	bottom: 0;
	z-index: 100;
	background: rgba(40, 70, 50, 0.35);
	display: flex;
	align-items: center;
	justify-content: center;
}
.dialog {
	width: 620rpx;
	padding: 48rpx 40rpx 40rpx;
	text-align: center;
	background: var(--glass-strong);
}
.dialog-emoji { font-size: 76rpx; }
.dialog-title { font-size: 34rpx; font-weight: 600; margin-top: 16rpx; }
.dialog-desc { font-size: 24rpx; color: var(--muted); margin-top: 12rpx; }
.dialog-actions { display: flex; gap: 20rpx; margin-top: 40rpx; }
.dialog-actions .btn { flex: 1; padding: 22rpx; font-size: 26rpx; }
</style>
