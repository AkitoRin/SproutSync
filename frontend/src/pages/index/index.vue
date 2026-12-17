<template>
	<!-- #ifdef H5 -->
	<web-landing :initial-modal-open="false" />
	<!-- #endif -->
	<!-- #ifndef H5 -->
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
					:is-real="isRealMode && liveOverview?.onlineCount === 3"
					:source-label="sourceBadgeText"
				/>
			</view>
		</top-bar>

		<view class="content">
			<view class="sub-strip">
				<text class="sub-text">{{ plant.species }} · {{ daysText }}</text>
				<view class="weather-slot" @click="openWeatherSheet">
					<weather-badge
						:type="weather.type"
						:label="weather.label"
						:temp="weather.temp"
						:city="weather.city"
					/>
				</view>
			</view>

			<button
				v-if="!showMpOnboardingGate && candidateNodes.length"
				class="guard-ribbon reboot-ribbon"
				:disabled="confirmingSessions"
				@click="onConfirmOnlineSessions"
			>
				<ui-icon name="refresh" :size="30" color="#09645b" />
				<text class="guard-text">{{ confirmingSessions ? '正在确认开发板新会话…' : candidateBannerText }}</text>
			</button>

			<view
				v-if="offlineBannerText && !showMpOnboardingGate"
				class="guard-ribbon offline-ribbon glass-card"
				@click="onOfflineBannerTap"
			>
				<view class="guard-icon"><ui-icon name="cpu" :size="28" color="#80532e" /></view>
				<text class="guard-text">{{ offlineBannerText }}</text>
				<ui-icon v-if="liveError" name="chevron" :size="22" color="#80532e" />
			</view>

			<!-- 未绑定养成舱轻量引导条（不阻挡预览，点击直达绑定页） -->
			<view v-if="!boundChamber" class="bind-hint glass-card" hover-class="btn-press" @click="goBindChamber">
				<view class="bind-hint-ico">
					<ui-icon name="chamber" :size="26" color="#256f4a" />
				</view>
				<text class="bind-hint-text">尚未绑定养成舱 · 轻触绑定我的养成舱</text>
				<ui-icon name="chevron" :size="22" color="#9ba3aa" />
			</view>

			<!-- 开盖 / 安全保护提示条 -->
			<view v-if="!showMpOnboardingGate && guardBannerText" class="guard-ribbon glass-card">
				<view class="guard-icon">
					<ui-icon name="shield" :size="30" color="#c85a32" />
				</view>
				<text class="guard-text">{{ guardBannerText }}</text>
			</view>

			<!-- 主角舞台：沐芽盆栽（天气角标已独立上移至副标题栏右侧，避免长气泡重叠） -->
			<view class="hero-stage">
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
				<view v-if="soilSubText" class="metric-sub">{{ soilSubText }}</view>
				<view v-else class="soil-bar">
						<view class="soil-fill" :style="{ width: soilBarPct + '%' }"></view>
					</view>
				</view>

				<view class="metric-tile metric-tile--wide glass-card">
					<view class="metric-head">
						<view class="metric-ico" :class="coverTone === 'jade' ? 'metric-ico--pine' : 'metric-ico--clay'">
							<ui-icon name="shield" :size="28" :color="coverTone === 'jade' ? '#256f4a' : '#c85a32'" />
						</view>
						<text class="metric-name">养成舱</text>
						<text class="metric-tag" :class="'tag-' + coverTone">{{ coverBadgeText }}</text>
					</view>
					<view class="metric-wide-row">
						<text class="metric-val metric-val--wide">{{ coverDisplay }}</text>
						<text class="metric-sub metric-sub--wide num-tabular">{{ coverSubText }}</text>
					</view>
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
						:busy-text="isRealMode ? waterBusyText : '正在浇水…'"
						:plant-name="plant.name"
						@water="onWater"
					/>
				</view>
				<view
					class="light-toggle glass-card"
					:class="{ 'is-on': effectiveLightOn, 'is-busy': lightBusy }"
					hover-class="btn-press"
					@click="onToggleLight"
				>
					<ui-icon
						name="lamp"
						:size="34"
						:color="effectiveLightOn ? '#a35404' : '#171918'"
						:stroke-width="2"
					/>
					<text class="light-label">{{ lightBusy ? '同步中…' : effectiveLightOn ? '补光中' : '补光' }}</text>
				</view>
			</view>
			<view v-if="isRealMode && canOperateHardware && (waterPhase === 'WAITING' || sensor.pumpMode === 'RUNNING')" class="stop-water">
				<button class="stop-water-btn" :disabled="waterStopping" @click="onWaterStop">{{ waterStopping ? '等待停机回执…' : '立即停止' }}</button>
				<text>同时关闭水泵和补光，需在实验室解除急停。</text>
			</view>
			<view v-else-if="!waterBtn.enabled && waterBtn.reason" class="action-hint">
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

		<!-- 当前位置天气定位抽屉（克制极简，只服务植物养护场景） -->
		<view v-if="showWeatherSheet" class="sheet-mask" @click="closeWeatherSheet">
			<view class="sheet-panel glass-card glass-card--strong" @click.stop>
				<view class="sheet-handle"></view>
				<view class="weather-sheet-head">
					<view class="weather-head-left">
						<view class="weather-city">{{ weather.city || '当前位置' }} · {{ weather.label }}</view>
						<view class="weather-source">
							{{ weather.humidity != null
								? `室外湿度 ${weather.humidity}% · 用于辅助生成养护建议`
								: '结合所在位置室外环境，辅助生成养护建议' }}
						</view>
					</view>
					<text class="weather-big-temp num-tabular">{{ weather.temp == null || weather.temp === '--' ? '--' : weather.temp + '°C' }}</text>
				</view>

				<!-- #ifdef MP-WEIXIN -->
				<view
					class="loc-btn btn btn--primary"
					:class="{ 'loc-btn--busy': locating }"
					hover-class="btn-press"
					@click="onLocateWeather"
				>
					<view v-if="locating" class="btn-spinner"></view>
					<ui-icon v-else name="pin" :size="28" color="#ffffff" />
					<text>{{ locating ? '正在定位并更新天气…' : '获取当前位置更新天气' }}</text>
				</view>
				<picker mode="region" :value="regionValue" @change="onRegionChange">
					<view class="region-fallback-link" hover-class="btn-press">
						<text>或手动切换所在省市区 ›</text>
					</view>
				</picker>
				<!-- #endif -->

				<!-- #ifdef H5 -->
				<view
					class="loc-btn btn btn--primary"
					:class="{ 'loc-btn--busy': locating }"
					hover-class="btn-press"
					@click="onLocateWeather"
				>
					<view v-if="locating" class="btn-spinner"></view>
					<ui-icon v-else name="pin" :size="28" color="#ffffff" />
					<text>{{ locating ? '正在定位并更新天气…' : '定位更新当前位置天气' }}</text>
				</view>
				<!-- #endif -->
			</view>
		</view>

		<!-- 底部上拉浇水确认抽屉 -->
		<view v-if="!showMpOnboardingGate && waterPhase === 'CONFIRMING'" class="sheet-mask" @click="onWaterCancel">
			<view class="sheet-panel glass-card glass-card--strong" @click.stop="onDialogTap">
				<view class="sheet-handle"></view>
				<view class="sheet-orb">
					<ui-icon name="drop" :size="50" color="#0a66d6" :stroke-width="2" />
				</view>
				<view class="sheet-title">给{{ plant.name }}浇一次水吗？</view>
				<view v-if="isRealMode" class="sheet-desc">只调整本次浇水，停泵后至少间隔 {{ careRules.waterCooldownSec / 60 }} 分钟。保护触发时会提前停止。</view>
				<view v-else class="sheet-desc">演示模式，不会启动水泵。</view>
				<water-duration :initial="careRules.waterDurationSec" :confirm-label="isRealMode ? '确认浇水' : '演示浇水'"
					@cancel="onWaterCancel" @confirm="onWaterConfirm" />
			</view>
		</view>

		<!-- #ifdef MP-WEIXIN -->
		<!-- 小程序新用户入舱引导门禁：步骤 1 微信注册/登录 → 步骤 2 NFC/扫码绑定控制板 B -->
		<view v-if="showMpOnboardingGate" class="mp-gate-mask">
			<view class="mp-gate-scroll">
				<view class="mp-gate-card glass-card glass-card--strong">
					<view class="mp-gate-brand">
						<ui-icon name="sprout-color" :size="58" />
					</view>
					<view class="mp-gate-steps">
						<view class="mp-step-pill" :class="{ active: !mpUser, done: !!mpUser }">1. 微信登录</view>
						<view class="mp-step-sep"></view>
						<view class="mp-step-pill" :class="{ active: !!mpUser && !boundChamber }">2. 绑定板 B</view>
					</view>

					<!-- 步骤 1：未登录 -->
					<template v-if="!mpUser">
						<text class="mp-gate-title">欢迎来到沐芽植物志</text>
						<text class="mp-gate-desc">
							首次登录将自动使用你的微信身份创建专属园艺档案，随后绑定控制板 B 即可开启养成舱监测与桌面端联动。
						</text>

						<view class="btn btn--primary mp-gate-cta" hover-class="btn-press" @click="onGateWechatLogin">
							<text>{{ gateBusy ? '微信授权中…' : '微信一键注册 / 登录' }}</text>
						</view>

						<!-- 真机联调服务器快捷切换（未登录也能随时切换，避免被 127.0.0.1 卡死） -->
						<view class="gate-net-strip" @click="gateShowNetPanel = !gateShowNetPanel">
							<text class="gate-net-cur mono">服务地址：{{ gateBaseUrl }}</text>
							<text class="gate-net-act">{{ gateShowNetPanel ? '收起' : '真机切换 ›' }}</text>
						</view>
						<view v-if="gateShowNetPanel" class="gate-net-panel">
							<view class="gate-net-presets">
								<view
									v-for="item in backendPresets"
									:key="item.key"
									class="gate-net-pill"
									:class="{ active: gateBaseUrl === item.url }"
									@click="selectGateBackend(item.url)"
								>{{ item.label }}</view>
							</view>
							<input v-model="gateBaseUrlInput" class="gate-input mono" placeholder="自定义地址，如 http://192.168.137.1:3000" />
							<view class="gate-net-foot">
								<text class="gate-net-tip">真机预览请连电脑热点，并点右上角「··· → 打开调试」放行局域网请求</text>
								<view class="gate-net-save" hover-class="btn-press" @click="applyCustomGateBackend">应用并测速</view>
							</view>
						</view>
					</template>

					<!-- 步骤 2：已登录，绑定控制板 B -->
					<template v-else>
						<text class="mp-gate-title">绑定你的养成舱（控制板 B）</text>
						<text class="mp-gate-desc">
							已登录「{{ mpUser.nickname }}」· 手机贴近主控板 B 的 NFC 或扫码完成接入，同舱板 A / B / C 将自动打包关联。
						</text>

						<view class="gate-nfc-btn" :class="{ 'is-scanning': gateNfcScanning }" hover-class="btn-press" @click="onGateNfcTap">
							<ui-icon name="nfc" :size="34" color="#ffffff" />
							<text>{{ gateNfcScanning ? '请将手机背面贴近控制板 B（点击取消）' : '碰一碰 NFC 绑定控制板 B' }}</text>
						</view>

						<view class="gate-quick-row">
							<view class="gate-quick-btn" hover-class="btn-press" @click="onGateQrBindTap">
								<ui-icon name="qrcode" :size="24" color="#171918" />
								<text>扫设备码</text>
							</view>
							<view class="gate-quick-btn" hover-class="btn-press" @click="fillGateChamber('SS-CHAMBER-B01', 'SPROUT-B01')">
								<text>实验舱 B</text>
							</view>
							<view class="gate-quick-btn" hover-class="btn-press" @click="fillGateChamber('SS-DEMO-B01', '')">
								<text>演示舱</text>
							</view>
						</view>

						<view class="mp-gate-form">
							<input v-model="gateBindForm.payload" class="gate-input mono" placeholder="设备码或 NFC UID（如 SS-CHAMBER-B01）" />
							<input v-model="gateBindForm.claimCode" class="gate-input mono" placeholder="实机认领码（实验舱填 SPROUT-B01，演示舱留空）" />
							<input v-model="gateBindForm.plantName" class="gate-input" maxlength="8" placeholder="给你的植物起个名字（默认：沐芽）" />
							<view class="btn btn--primary mp-gate-cta" hover-class="btn-press" @click="onGateManualBind">
								<text>{{ gateBusy ? '正在绑定养成舱…' : '确认绑定并进入沐芽' }}</text>
							</view>
						</view>

						<view class="mp-gate-toggle" @click="onGateSwitchAccount">
							<text>退出当前登录</text>
						</view>
					</template>
				</view>
			</view>
		</view>
		<!-- #endif -->
	</view>
	<!-- #endif -->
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
import { emptyLiveSensor, expireLiveOverview, fetchLiveOverview } from '@/api/live.js'
import {
	getLastLiveWeather,
	getSavedLocation,
	saveRegionLocation,
	requestUserLocation,
	fetchAiAdviceService
} from '@/api/services.js'
import {
	DEFAULT_CARE_RULES,
	getAuthToken,
	getCachedUser,
	getCachedChamber,
	getLocalCareRules,
	syncSessionFromServer,
	loginWechatAccount,
	logoutAccount,
	bindChamberRemote,
	startBoardBNfcScan,
	showUnregisteredNfcUid,
	scanChamberQrCode,
	confirmOnlineDeviceSessions,
	issueLightCommand,
	issueStopCommand,
	issueWaterCommand
} from '@/api/account.js'
import {
	canOperateBoardB,
	configSyncFeedback,
	formatSessionConfirmation,
	formatCommandReceipt,
	formatCommandStatus,
	formatHardwareError,
	isCommandInProgress,
	waitForCommandReceipt
} from '@/utils/hardware.js'

// #ifdef H5
import WebLanding from '@/components/web-landing/web-landing.vue'
// #endif
import TopBar from '@/components/top-bar/top-bar.vue'
import FloatingDock from '@/components/floating-dock/floating-dock.vue'
import WaterDuration from '@/components/water-duration/water-duration.vue'
import UiIcon from '@/components/ui-icon/ui-icon.vue'
import StatusPill from '@/components/status-pill/status-pill.vue'
import WeatherBadge from '@/components/weather-badge/weather-badge.vue'
import PlantPet from '@/components/plant-pet/plant-pet.vue'
import WaterButton from '@/components/water-button/water-button.vue'

export default {
	name: 'index-page',
	components: {
		WaterDuration,
		// #ifdef H5
		WebLanding,
		// #endif
		TopBar,
		FloatingDock,
		UiIcon,
		StatusPill,
		WeatherBadge,
		PlantPet,
		WaterButton
	},
	data() {
		const sensor = emptyLiveSensor()
		return {
			plant: profile.DEFAULT_PROFILE,
			sensor,
			stateKey: 'maint',
			presentation: state.getPresentation('maint'),
			bubbleText: '',
			anim: 'none',
			daysText: '',
			waterPhase: state.WATER_FSM.IDLE,
			waterStopping: false,
			waterBusyText: '',
			manualState: '',
			sensorOverride: {},
			reduceMotion: false,
			tilted: false,
			localLightPreview: false,
			lightBusy: false,
			confirmingSessions: false,
			weather: getLastLiveWeather() || {
				type: 'cloudy',
				label: '待更新',
				temp: '--',
				humidity: null,
				city: '重庆·北碚',
				isLive: false
			},
			regionValue: ['重庆市', '重庆市', '北碚区'],
			showWeatherSheet: false,
			locating: false,
			mpUser: getCachedUser(),
			boundChamber: getCachedChamber(),
			gateBusy: false,
			gateShowNetPanel: false,
			gateNfcScanning: false,
			gateBindForm: { payload: '', claimCode: '', plantName: '沐芽', species: '桌面绿萝' },
			backendPresets: profile.BACKEND_PRESETS,
			gateBaseUrl: profile.getConnectionPrefs().baseUrl,
			gateBaseUrlInput: profile.getConnectionPrefs().baseUrl,
			careRules: Object.assign({}, DEFAULT_CARE_RULES),
			stage: 'grow',
			stageLabel: '成长',
			dataMode: 'real',
			liveOverview: null,
			liveLoading: false,
			liveError: '',
			aiWhisperRemote: '',
			aiDegraded: true,
			dockPulse: 0
		}
	},
	computed: {
		showMpOnboardingGate() {
			// #ifdef MP-WEIXIN
			return !this.mpUser || !this.boundChamber
			// #endif
			return false
		},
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
		canOperateHardware() {
			return this.isRealMode && canOperateBoardB(this.mpUser, this.boundChamber)
		},
		candidateNodes() {
			return this.isRealMode ? (this.liveOverview?.candidateNodes || []) : []
		},
		candidateBannerText() {
			return `检测到板 ${this.candidateNodes.join('、')} 已重新上电 · 点此一键确认恢复实时连接`
		},
		onlineB() {
			return this.liveOverview?.nodes.B.online === true
		},
		waterBtn() {
			if (this.isRealMode && !this.canOperateHardware) {
				return { enabled: false, reason: '请登录并绑定实机控制板 B' }
			}
			if (this.isRealMode && !this.onlineB && this.candidateNodes.includes('B')) {
				return { enabled: false, reason: '请先确认控制板 B 的新会话' }
			}
			return state.deriveWaterButton(this.sensor, this.stateKey, {
				isRealMode: this.isRealMode,
				onlineB: this.onlineB
			})
		},
		sourceBadgeText() {
			if (!this.isRealMode) return '演示'
			if (this.liveError) return '断连'
			if (!this.liveOverview) return '连接中'
			const { onlineCount } = this.liveOverview
			if (this.candidateNodes.length) return '会话待确认'
			if (onlineCount === 0) return '设备离线'
			return onlineCount === 3 ? '在线' : `${onlineCount}/3 在线`
		},
		offlineBannerText() {
			if (!this.isRealMode || this.showMpOnboardingGate) return ''
			if (this.liveError) return '暂未连上后端服务，请检查网络或切换服务地址'
			const offlineNodes = (this.liveOverview?.offlineNodes || []).filter((id) => !this.candidateNodes.includes(id))
			if (offlineNodes.length === 3) return '板 A / B / C 当前均未上电或已离线，暂不展示过时读数'
			if (offlineNodes.length) return `板 ${offlineNodes.join('、')} 当前未上电或已离线，对应监测项已暂停展示`
			return ''
		},
		effectiveLightOn() {
			return this.sensor.lightOn || (!this.isRealMode && this.localLightPreview)
		},
		dailyWhisper() {
			if (this.aiWhisperRemote && !this.localLightPreview) return this.aiWhisperRemote
			if (this.isRealMode && (!this.liveOverview || this.liveOverview.onlineCount === 0)) {
				return '暂未收到有效的实机读数，等待设备上报后再评估养护状态。'
			}
			if (this.isRealMode && this.liveOverview.onlineCount < 3) {
				return '部分设备暂未上报，待三板恢复后再更新养护建议。'
			}
			return advisor.buildDailyWhisper(
				Object.assign({}, this.sensor, { lightOn: this.effectiveLightOn }),
				this.plant.name,
				this.isRealMode
			)
		},
		guardBannerText() {
			const dev = state.deriveDeviceState(this.sensor)
			if (this.isRealMode) {
				const { potTilt, faultCode } = this.sensor
				if (faultCode === 'MANUAL_STOP') return '紧急停机锁定中，请在实验室解除急停'
				if (faultCode === 'POT_TIPPED' || potTilt?.state === 'TIPPED') return '检测到花盆倾倒，保护已生效，请检查花盆'
				if (dev.coverState === 'OPEN') return '舱盖正打开，已锁定水泵'
				if (dev.safetyMode === 'MAINT') return '控制板 B 处于维护保护，已暂停浇水'
				if (dev.safetyMode === 'FAULT') return '养成舱进入故障保护，已暂停执行器动作'
				if (potTilt?.reportedState === 'TIPPED') return '上次报告花盆倾倒，当前姿态待确认'
				return ''
			}
			if (dev.coverState === 'OPEN') return '舱盖正打开，已贴心锁定水泵，放心整理植物吧'
			if (dev.coverState === 'UNKNOWN') return '舱盖状态未知，保守安全保护生效中'
			if (dev.safetyMode === 'FAULT') return '养成舱进入故障保护，已暂停执行器动作'
			return ''
		},
		boardAOfflineLabel() {
			const node = this.liveOverview?.nodes.A
			if (this.candidateNodes.includes('A')) return '会话待确认'
			return this.isRealMode && !node?.online ? format.offlineNodeLabel('A', node) : ''
		},
		boardCOfflineLabel() {
			const node = this.liveOverview?.nodes.C
			if (this.candidateNodes.includes('C')) return '会话待确认'
			return this.isRealMode && !node?.online ? format.offlineNodeLabel('C', node) : ''
		},
		boardASubText() {
			if (this.candidateNodes.includes('A')) return '请确认板 A 的新会话'
			return this.liveOverview ? '板 A 未上电或已离线' : '暂未获取板 A 读数'
		},
		effectiveLux() {
			if (this.boardAOfflineLabel) return null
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
			const low = Number(this.careRules.luxLowThreshold || state.LUX_LOW_THRESHOLD)
			return this.effectiveLux < low ? 'amber' : 'jade'
		},
		luxStatusText() {
			if (this.boardAOfflineLabel) return this.boardAOfflineLabel
			if (this.effectiveLux == null) return this.sensor.quality?.lux === 'stale' ? '读数已过期' : '待感知'
			const low = Number(this.careRules.luxLowThreshold || state.LUX_LOW_THRESHOLD)
			return this.effectiveLux < low ? '偏柔和' : '明亮'
		},
		luxSubText() {
			if (this.boardAOfflineLabel) return this.boardASubText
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
			if (this.boardAOfflineLabel) return 'muted'
			if (this.soilQuality !== 'ok') return 'amber'
			const dry = Number(this.careRules.soilDryThresholdPct || state.SOIL_DRY_THRESHOLD_PCT)
			if (this.sensor.soilMoisturePct < dry) return 'sky'
			return 'jade'
		},
		soilStatusText() {
			if (this.boardAOfflineLabel) return this.boardAOfflineLabel
			if (this.soilQuality === 'not_installed') return '待接入'
			if (this.soilQuality === 'stale' && this.isRealMode) return '读数已过期'
			if (this.soilQuality !== 'ok') return format.qualityLabel(this.soilQuality)
			if (this.sensor.soilMoisturePct == null) return '待感知'
			const dry = Number(this.careRules.soilDryThresholdPct || state.SOIL_DRY_THRESHOLD_PCT)
			if (this.sensor.soilMoisturePct < dry) return '偏干'
			if (this.sensor.soilMoisturePct >= state.SOIL_WET_THRESHOLD_PCT) return '饱满'
			return '舒适'
		},
		soilSubText() {
			if (this.boardAOfflineLabel) return this.boardASubText
			if (this.soilQuality === 'calibrating' && this.sensor.soilRaw != null) {
				return `探头已连接 · 原始值 ${this.sensor.soilRaw}`
			}
			return this.soilDisplay === '—' ? '暂无有效土壤读数' : ''
		},
		soilBarPct() {
			if (this.soilQuality !== 'ok' || this.sensor.soilMoisturePct == null) return 0
			return Math.max(4, Math.min(100, Math.round(this.sensor.soilMoisturePct)))
		},
		coverTone() {
			if (this.boardCOfflineLabel) return 'muted'
			return this.sensor.coverState === 'CLOSED' ? 'jade' : 'peach'
		},
		coverBadgeText() {
			if (this.boardCOfflineLabel) return this.boardCOfflineLabel
			if (this.sensor.coverState === 'CLOSED') return '已守护'
			if (this.sensor.coverState === 'OPEN') return '开盖中'
			if (this.isRealMode) return this.sensor.potTilt?.state === 'TIPPED' ? '倾倒保护' : '姿态监测'
			return '待确认'
		},
		coverDisplay() {
			if (this.boardCOfflineLabel) return '—'
			if (this.sensor.coverState === 'CLOSED') return '舱盖合好'
			if (this.sensor.coverState === 'OPEN') return '开盖照料'
			if (this.isRealMode) return '单盆守护'
			return '状态待确认'
		},
		coverSubText() {
			if (this.boardCOfflineLabel) {
				if (this.candidateNodes.includes('C')) return '请确认板 C 的新会话'
				return this.liveOverview ? '板 C 未上电或已离线' : '暂未获取板 C 姿态'
			}
			if (this.sensor.pitchDeg != null) {
				const r = this.sensor.rollDeg != null ? ` / ${Number(this.sensor.rollDeg).toFixed(1)}°` : ''
				return `倾角 ${Number(this.sensor.pitchDeg).toFixed(1)}°${r}`
			}
			return !this.isRealMode && this.sensor.coverState === 'UNKNOWN'
				? '舱盖待确认，已锁定安全保护'
				: '暂无有效倾角读数'
		}
	},
	// #ifndef H5
	onLoad() {
		this._timers = []
		this._pollTimer = null
		this._hardwareEpoch = 0
		this._lastPetLineAt = 0
		this._bubbleOverrideUntil = 0
		this.hideNativeTab()
	},
	onShow() {
		this._pageVisible = true
		this.hideNativeTab()
		this.dockPulse += 1
		this.syncAll()

		if (!this.isRealMode && uni.getStorageSync('sproutsync_tilt')) {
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
	onHide() {
		this._pageVisible = false
		this.stopAutoRefresh()
		this.stopGateNfc()
	},
	onUnload() {
		this._pageVisible = false
		this._hardwareEpoch += 1
		this.stopAutoRefresh()
		this.stopGateNfc()
		if (this._timers) {
			this._timers.forEach(clearTimeout)
			this._timers = []
		}
	},
	// #endif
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
			this.syncCachedBinding()
			this.careRules = getLocalCareRules().values
			const curPrefs = profile.getConnectionPrefs()
			this.gateBaseUrl = curPrefs.baseUrl
			this.gateBaseUrlInput = curPrefs.baseUrl
			if (getAuthToken()) {
				syncSessionFromServer().then((res) => {
					if (!res) return
					this.syncCachedBinding()
					this.plant = profile.getProfile()
					this.careRules = getLocalCareRules().values
					this.syncBoundDataMode()
				}).catch(() => this.syncCachedBinding())
			}
			const savedLoc = getSavedLocation()
			if (savedLoc && Array.isArray(savedLoc.region) && savedLoc.region.length === 3) {
				this.regionValue = savedLoc.region
			}
			motion.sync(this)
			this.loadWeather()
			this.syncBoundDataMode(true, curPrefs)
		},
		syncCachedBinding() {
			const token = getAuthToken()
			this.mpUser = token ? getCachedUser() : null
			this.boundChamber = token ? getCachedChamber() : null
		},
		syncBoundDataMode(refresh = false, prefs = profile.getConnectionPrefs()) {
			const changed = this.dataMode !== prefs.dataMode || this._liveBaseUrl !== prefs.baseUrl
			if (!refresh && !changed) return
			if (changed) {
				this._hardwareEpoch += 1
				this._liveRequest = null
				this.liveOverview = null
				this.liveError = ''
				this.liveLoading = false
				this.aiWhisperRemote = ''
				this.aiDegraded = true
				this.localLightPreview = false
				this.lightBusy = false
				this.confirmingSessions = false
				this.tilted = false
				this.waterPhase = state.WATER_FSM.IDLE
				this.anim = 'none'
			}
			this._liveBaseUrl = prefs.baseUrl
			this.dataMode = prefs.dataMode
			this.sensorOverride = this.isRealMode ? {} : (uni.getStorageSync('sproutsync_debug_override') || {})
			this.manualState = this.sensorOverride.manualState || ''
			this.liveOverview = expireLiveOverview(this.liveOverview)
			this.syncStage()
			this.applySnapshot()
			if (this.isRealMode) {
				this.refreshLiveData(false)
			} else {
				this.tryLoadRemoteAdvice()
			}
			this.startAutoRefreshIfNeeded()
		},
		startAutoRefreshIfNeeded() {
			this.stopAutoRefresh()
			if (this._pageVisible && this.isRealMode) {
				const autoRefresh = profile.getConnectionPrefs().autoRefresh !== false
				this._pollTimer = setInterval(() => {
					const overview = expireLiveOverview(this.liveOverview)
					if (overview !== this.liveOverview) {
						this.liveOverview = overview
						this.applySnapshot()
					}
					if (autoRefresh) this.refreshLiveData(false)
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
			const isReal = this.isRealMode
			const baseUrl = this._liveBaseUrl
			const res = await fetchAiAdviceService({
				sensor: this.sensor,
				plant: this.plant,
				weather: this.weather,
				isReal
			})
			if (this.isRealMode !== isReal || this._liveBaseUrl !== baseUrl) return
			if (isReal && this.liveOverview?.onlineCount !== 3) return
			this.aiDegraded = !!res.degraded
			this.aiWhisperRemote = res.degraded ? '' : res.whisper
		},
		async refreshLiveData(showFeedback, force = false) {
			if (!this.isRealMode || (this.liveLoading && !force)) return
			const request = {}
			this._liveRequest = request
			this.liveLoading = true
			try {
				const overview = await fetchLiveOverview({ source: 'REAL', limit: 8, baseUrl: this._liveBaseUrl })
				if (this._liveRequest !== request) return
				const hadAllNodes = this.liveOverview?.onlineCount === 3
				this.liveOverview = overview
				this.liveError = ''
				this.applySnapshot()
				if (overview.onlineCount === 3 && (!hadAllNodes || showFeedback)) this.tryLoadRemoteAdvice()
				if (showFeedback) {
					haptics.tapLight()
					uni.showToast({ title: '已同步最新状态', icon: 'none', duration: 1200 })
				}
			} catch (e) {
				if (this._liveRequest !== request) return
				this.liveOverview = null
				this.liveError = (e && e.message) || '后端暂未连接'
				this.applySnapshot()
				if (showFeedback) {
					uni.showToast({ title: '暂未连上后端服务', icon: 'none', duration: 1600 })
				}
			} finally {
				if (this._liveRequest === request) this.liveLoading = false
			}
		},
		syncStage() {
			const override = this.isRealMode ? '' : uni.getStorageSync('sproutsync_stage')
			const days = (this.plant && this.plant.daysTogether) || 0
			const stage = override || state.deriveStage(days)
			this.stage = stage
			this.stageLabel = state.STAGE_LABELS[stage] || ''
		},
		loadWeather(locOverride) {
			if (this.locating) return
			weather.fetchWeather(locOverride).then((w) => {
				if (!this.locating) this.weather = w
			}).catch(() => {})
		},
		goBindChamber() {
			haptics.tapLight()
			uni.switchTab({ url: '/pages/settings/settings' })
		},
		openWeatherSheet() {
			haptics.tapLight()
			this.showWeatherSheet = true
		},
		closeWeatherSheet() {
			this.showWeatherSheet = false
		},
		showWeatherRefreshResult(w) {
			this.weather = w
			let title = `已更新 ${w.city} · ${w.label} ${w.temp}°C`
			if (w.keptLastLive) {
				title = '天气更新失败，已保留上次实况'
			} else if (w.failed) {
				title = '暂未获取到实时天气，请稍后重试'
			}
			uni.showToast({ title, icon: 'none', duration: 1800 })
			this.showWeatherSheet = false
		},
		async onRegionChange(e) {
			const val = e && e.detail && e.detail.value
			if (!Array.isArray(val) || !val.length || this.locating) return
			haptics.tapLight()
			this.regionValue = val
			this.locating = true
			const startedAt = Date.now()
			try {
				const loc = saveRegionLocation(val)
				const w = await weather.fetchWeather(loc)
				const rest = 350 - (Date.now() - startedAt)
				if (rest > 0) await new Promise((r) => setTimeout(r, rest))
				this.showWeatherRefreshResult(w)
			} finally {
				this.locating = false
			}
		},
		async onLocateWeather() {
			if (this.locating) return
			haptics.tapLight()
			this.locating = true
			const startedAt = Date.now()
			const ensureMinSpin = async () => {
				const rest = 350 - (Date.now() - startedAt)
				if (rest > 0) await new Promise((r) => setTimeout(r, rest))
			}
			try {
				let loc
				try {
					loc = await requestUserLocation()
				} catch (err) {
					const msg = String((err && err.message) || '')
					if (!/频繁|frequent|too\s*often|limit/i.test(msg)) throw err
				}
				const w = await weather.fetchWeather(loc)
				await ensureMinSpin()
				this.showWeatherRefreshResult(w)
			} catch (e) {
				await ensureMinSpin()
				uni.showToast({ title: (e && e.message) || '未获得位置权限，请稍后重试', icon: 'none', duration: 2000 })
			} finally {
				this.locating = false
			}
		},
		setPetBubble(text, holdMs = 0) {
			if (holdMs > 0) {
				this._bubbleOverrideUntil = Date.now() + holdMs
			} else if (holdMs < 0) {
				this._bubbleOverrideUntil = 0
			}
			if (this.bubbleText !== text) {
				this.bubbleText = text
			}
		},
		playTilt() {
			this.tilted = false
			this.setPetBubble('哎呀！我不小心歪倒了～', 8000)
			this.$nextTick(() => {
				this.later(() => { this.tilted = true }, 30)
			})
		},
		onStraighten() {
			haptics.tapMedium()
			uni.removeStorageSync('sproutsync_tilt')
			this.tilted = false
			this.setPetBubble('谢谢你扶我起来～ 又精神满满啦！', 5500)
		},
		later(fn, ms) {
			const id = setTimeout(fn, ms)
			this._timers.push(id)
			return id
		},
		applySnapshot() {
			let sensor
			if (this.isRealMode) {
				sensor = this.liveError ? emptyLiveSensor() : (this.liveOverview?.sensor || emptyLiveSensor())
				if (this.liveOverview?.onlineCount !== 3) {
					this.aiWhisperRemote = ''
					this.aiDegraded = true
				}
			} else {
				const override = this.sensorOverride || {}
				const sensorOnly = {}
				Object.keys(override).forEach((k) => {
					if (k !== 'manualState') sensorOnly[k] = override[k]
				})
				sensor = mock.getSnapshot(sensorOnly).sensor
			}

			const stateKey = state.derivePlantState(sensor, this.isRealMode ? '' : this.manualState, { isRealMode: this.isRealMode })
			const pres = state.getPresentation(stateKey)

			this.sensor = sensor
			this.stateKey = stateKey
			this.presentation = pres
			const isUrgentGuard = stateKey === 'maint' || this.tilted
			if (this.anim === 'none' && !this.tilted && (isUrgentGuard || Date.now() >= (this._bubbleOverrideUntil || 0))) {
				this.setPetBubble(pres.bubble, isUrgentGuard ? -1 : 0)
			}
			this.daysText = format.daysText(this.plant.daysTogether)
			uni.setStorageSync('sproutsync_active_snapshot', {
				sensor,
				weather: this.weather,
				isReal: this.isRealMode,
				baseUrl: this._liveBaseUrl || '',
				userId: this.mpUser?.id || null,
				bindingRevision: this.boundChamber?.bindingRevision || null,
				expiresAt: this.liveOverview?.expiresAt || null,
				updatedAt: Date.now()
			})
		},
		onStatusPillTap() {
			haptics.tapLight()
			if (this.isRealMode) {
				this.refreshLiveData(true)
			} else {
				uni.showToast({
					title: '可在「我的 → 实验室」关闭演示预览',
					icon: 'none',
					duration: 2000
				})
			}
		},
		onOfflineBannerTap() {
			if (this.liveError) this.onPetLongPress()
		},
		async onConfirmOnlineSessions() {
			if (this.confirmingSessions || !this.candidateNodes.length) return
			if (!this.canOperateHardware || !getAuthToken()) {
				uni.showToast({ title: '请登录并绑定实机控制板 B', icon: 'none' })
				return
			}
			const epoch = this._hardwareEpoch
			this.confirmingSessions = true
			try {
				const res = await confirmOnlineDeviceSessions()
				const feedback = res.results.some(r => r.confirmed && r.nodeId === 'B') ? await configSyncFeedback(res) : ''
				if (epoch !== this._hardwareEpoch) return
				if (this._pageVisible) {
					uni.showToast({ title: [formatSessionConfirmation(res.results), feedback].filter(Boolean).join(' · '), icon: 'none', duration: 2400 })
				}
				this.refreshLiveData(false, true)
			} catch (error) {
				if (epoch === this._hardwareEpoch && this._pageVisible) {
					uni.showToast({ title: formatHardwareError(error, '确认新会话失败'), icon: 'none' })
				}
			} finally {
				if (epoch === this._hardwareEpoch) {
					this.syncCachedBinding()
					this.confirmingSessions = false
				}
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
			this.setPetBubble(line, 6000)
			this.later(() => { this.anim = 'none' }, 640)
		},
		onPetLongPress() {
			haptics.tapMedium()
			uni.navigateTo({ url: '/pages/debug/debug' })
		},
		async onToggleLight() {
			haptics.tapMedium()
			if (this.isRealMode) {
				if (this.lightBusy) return
				if (!this.canOperateHardware || !getAuthToken()) {
					uni.showToast({ title: '请登录并绑定实机控制板 B', icon: 'none' })
					return
				}
				const lightOn = !this.effectiveLightOn
				const epoch = this._hardwareEpoch
				const isCurrent = () => epoch === this._hardwareEpoch
				this.lightBusy = true
				try {
					const first = await issueLightCommand({ lightOn, origin: 'MP' })
					if (!isCurrent()) return
					const receipt = await waitForCommandReceipt(first, isCurrent)
					if (isCurrent() && this._pageVisible) {
						const title = receipt.status === 'completed'
							? (lightOn ? '实机补光已开启' : '实机补光已关闭')
							: formatCommandReceipt(receipt)
						uni.showToast({ title, icon: 'none', duration: 2200 })
					}
				} catch (error) {
					if (isCurrent() && this._pageVisible) {
						uni.showToast({ title: formatHardwareError(error, '补光指令未确认'), icon: 'none', duration: 2400 })
					}
				} finally {
					if (isCurrent()) {
						this.syncCachedBinding()
						this.lightBusy = false
						this.refreshLiveData(false, true)
					}
				}
				return
			}
			this.localLightPreview = !this.localLightPreview
			this.setPetBubble(
				this.localLightPreview
					? '暖暖的柔光洒下来了，好舒服～'
					: '关掉补光，休息一下眼睛～',
				5000
			)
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
			this.setPetBubble('好呀，那等会儿再喝～', 4500)
		},
		onDialogTap() {},
		async onWaterStop() {
			if (this.waterStopping || !this.isRealMode || !this.canOperateHardware) return
			const epoch = this._hardwareEpoch
			const current = () => epoch === this._hardwareEpoch
			this.waterStopping = true
			try {
				const first = await issueStopCommand({ origin: 'MP' })
				const receipt = await waitForCommandReceipt(first, current)
				if (!current()) return
				const title = receipt.status === 'completed' ? 'B 板已急停，请在实验室解除' : '急停未确认 · ' + formatCommandReceipt(receipt)
				uni.showToast({ title, icon: 'none', duration: 2800 })
			} catch (error) {
				if (current()) uni.showModal({ title: '急停未确认', content: formatHardwareError(error, '请检查设备状态'), showCancel: false })
			} finally {
				this.waterStopping = false
				if (current()) this.refreshLiveData(false, true)
			}
		},
		onWaterConfirm(seconds) {
			if (!state.canTransition(this.waterPhase, state.WATER_FSM.WAITING)) return
			if (!this.waterBtn.enabled || (this.isRealMode && !getAuthToken())) {
				this.onWaterCancel()
				if (this.isRealMode) uni.showToast({ title: this.waterBtn.reason || '请重新登录', icon: 'none' })
				return
			}
			haptics.tapMedium()
			this.waterPhase = state.WATER_FSM.WAITING
			if (this.isRealMode) {
				this.waterForReal(seconds)
				return
			}
			this.anim = 'water'
			this.bubbleText = '咕噜咕噜… 好清甜的水！'

			this.later(() => {
				if (this.isRealMode || this.waterPhase !== state.WATER_FSM.WAITING) return
				this.sensorOverride = Object.assign({}, this.sensorOverride, {
					soilMoisturePct: 76,
					pumpMode: 'COOLDOWN'
				})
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
			}, seconds * 1000)
		},
		async waterForReal(seconds) {
			const epoch = this._hardwareEpoch
			const isCurrent = () => epoch === this._hardwareEpoch
			this.waterBusyText = '正在下发浇水指令…'
			try {
				let receipt = await issueWaterCommand({ origin: 'MP', durationMs: seconds * 1000 })
				if (!isCurrent()) return
				if (isCommandInProgress(receipt)) {
					this.anim = 'water'
					this.waterBusyText = formatCommandStatus(receipt.status)
					this.setPetBubble(this.waterBusyText, 12000)
					this.refreshLiveData(false, true)
					receipt = await waitForCommandReceipt(receipt, isCurrent, (progress) => {
						this.waterBusyText = progress
						this.setPetBubble(progress, 12000)
					})
				}
				if (!isCurrent()) return
				this.anim = 'none'
				if (receipt.status === 'completed') {
					this.waterPhase = state.WATER_FSM.DONE
					this.waterBusyText = '已完成浇水'
					this.setPetBubble('喝饱啦，谢谢你照顾我～', 6000)
					const duration = receipt.actualDurationMs ? `${(receipt.actualDurationMs / 1000).toFixed(1)} 秒` : '定量完成'
					if (this._pageVisible) {
						uni.showToast({ title: `已完成实机浇水（${duration}）`, icon: 'none', duration: 2200 })
					}
					this.later(() => {
						if (isCurrent() && this.waterPhase === state.WATER_FSM.DONE) this.waterPhase = state.WATER_FSM.IDLE
					}, state.WATER_DONE_MS)
				} else {
					this.waterPhase = state.WATER_FSM.IDLE
					this.setPetBubble(this.presentation.bubble, -1)
					if (this._pageVisible) {
						uni.showToast({ title: formatCommandReceipt(receipt), icon: 'none', duration: 2600 })
					}
				}
			} catch (error) {
				if (!isCurrent()) return
				this.waterPhase = state.WATER_FSM.IDLE
				this.anim = 'none'
				this.setPetBubble(this.presentation.bubble, -1)
				if (this._pageVisible) {
					uni.showModal({ title: '浇水指令未确认', content: formatHardwareError(error, '浇水指令下发失败'), showCancel: false })
				}
			} finally {
				if (isCurrent()) {
					this.syncCachedBinding()
					this.refreshLiveData(false, true)
				}
			}
		},
		goAdvisor() {
			haptics.tapLight()
			uni.navigateTo({ url: '/pages/advisor/advisor' })
		},
		/* ==================== 小程序新用户入舱引导门禁 ==================== */
		stopGateNfc() {
			if (this._gateNfcHandle && typeof this._gateNfcHandle.stop === 'function') {
				this._gateNfcHandle.stop()
				this._gateNfcHandle = null
			}
			this.gateNfcScanning = false
		},
		async onGateWechatLogin() {
			if (this.gateBusy) return
			haptics.tapMedium()
			this.gateBusy = true
			try {
				await loginWechatAccount()
				this.mpUser = getCachedUser()
				this.boundChamber = getCachedChamber()
				this.plant = profile.getProfile()
				this.syncBoundDataMode()
				uni.showToast({ title: '微信授权成功', icon: 'success' })
			} catch (e) {
				const rawErr = String((e && (e.rawErrMsg || e.message)) || '')
				if (/url not in domain list|打开调试|热点/i.test(rawErr)) {
					this.gateShowNetPanel = true
					uni.showModal({
						title: '需要开启调试并核对后端地址',
						content: '真机微信未开通 HTTPS 域名时，请按两步操作：\n1. 点页面右上角「··· → 打开调试」重启小程序；\n2. 手机连电脑热点后，在下方选「热点真机 (192.168.137.1:3000)」。',
						showCancel: false
					})
				} else if (e && e.code === 'WECHAT_NOT_CONFIGURED') {
					uni.showToast({ title: '后端暂未配置微信 AppSecret，请检查服务端配置', icon: 'none', duration: 2400 })
				} else {
					uni.showToast({ title: (e && e.message) || '微信授权暂不可用', icon: 'none', duration: 2400 })
				}
			} finally {
				this.gateBusy = false
			}
		},
		selectGateBackend(url) {
			haptics.tapLight()
			this.gateBaseUrlInput = url
			this.applyCustomGateBackend()
		},
		applyCustomGateBackend() {
			const clean = String(this.gateBaseUrlInput || '').trim().replace(/\/+$/, '')
			if (!clean) {
				uni.showToast({ title: '请输入有效的服务地址', icon: 'none' })
				return
			}
			const saved = profile.saveConnectionPrefs({ baseUrl: clean })
			this.gateBaseUrl = saved.baseUrl
			this.gateBaseUrlInput = saved.baseUrl
			this.syncBoundDataMode(true, saved)
			uni.request({
				url: saved.baseUrl + '/health',
				method: 'GET',
				timeout: 3500,
				success: (res) => {
					if (res.statusCode >= 200 && res.statusCode < 300 && res.data && res.data.ok) {
						uni.showToast({ title: '服务连通正常，可以微信登录', icon: 'success' })
					} else {
						uni.showToast({ title: `已切换地址，返回状态 ${res.statusCode}`, icon: 'none' })
					}
				},
				fail: (err) => {
					const msg = (err && err.errMsg) || ''
					if (/url not in domain list/i.test(msg)) {
						uni.showToast({ title: '请点右上角「··· → 打开调试」放行请求', icon: 'none', duration: 2600 })
					} else {
						uni.showToast({ title: '已切换地址，请确认后端已监听 0.0.0.0:3000', icon: 'none', duration: 2400 })
					}
				}
			})
		},
		fillGateChamber(code, claim) {
			haptics.tapLight()
			this.gateBindForm.payload = code
			this.gateBindForm.claimCode = claim
		},
		async onGateNfcTap() {
			if (this.gateNfcScanning) {
				this.stopGateNfc()
				return
			}
			if (this.gateBusy) return
			haptics.tapLight()
			this.gateNfcScanning = true
			const handle = startBoardBNfcScan({
				onReady: () => {
					uni.showToast({ title: '请将手机背面靠近控制板 B 的 NFC', icon: 'none', duration: 2000 })
				}
			})
			this._gateNfcHandle = handle
			try {
				const tag = await handle.promise
				this._gateNfcHandle = null
				this.gateNfcScanning = false
				this.gateBindForm.payload = tag.payload
				if (tag.sourceType === 'uid' && !String(this.gateBindForm.claimCode || '').trim()) {
					this.gateBindForm.claimCode = 'SPROUT-B01'
				}
				await this.executeGateBind('nfc', tag.payload, tag.uid)
			} catch (e) {
				this._gateNfcHandle = null
				this.gateNfcScanning = false
				uni.showToast({ title: (e && e.message) || '未感应到控制板 B NFC', icon: 'none', duration: 2400 })
			}
		},
		async onGateQrBindTap() {
			haptics.tapLight()
			try {
				const text = await scanChamberQrCode()
				this.gateBindForm.payload = text
				await this.executeGateBind('qr', text)
			} catch (e) {
				uni.showToast({ title: (e && e.message) || '扫码取消或失败', icon: 'none', duration: 2000 })
			}
		},
		async onGateManualBind() {
			const payload = String(this.gateBindForm.payload || '').trim()
			if (!payload) {
				uni.showToast({ title: '请输入设备码或点击上方快捷填入', icon: 'none' })
				return
			}
			await this.executeGateBind('code', payload)
		},
		async executeGateBind(method, payload, nfcUid) {
			if (this.gateBusy) return
			this.gateBusy = true
			try {
				await bindChamberRemote({
					method,
					payload,
					claimCode: String(this.gateBindForm.claimCode || '').trim() || undefined,
					plantName: String(this.gateBindForm.plantName || '').trim() || '沐芽',
					species: String(this.gateBindForm.species || '').trim() || '桌面绿萝'
				})
				this.boundChamber = getCachedChamber()
				this.plant = profile.getProfile()
				this.syncBoundDataMode(true)
				uni.showToast({ title: '已接入养成舱，欢迎使用', icon: 'success' })
			} catch (e) {
				if (nfcUid && e && e.code === 'CHAMBER_NOT_FOUND') {
					showUnregisteredNfcUid(nfcUid)
					return
				}
				uni.showToast({ title: (e && e.message) || '绑定失败，请核对设备码与认领码', icon: 'none', duration: 2400 })
			} finally {
				this.gateBusy = false
			}
		},
		async onGateSwitchAccount() {
			this.stopGateNfc()
			await logoutAccount()
			this.mpUser = null
			this.boundChamber = null
		}
	}
}
</script>

<style scoped>
.orb-1 { width: 420rpx; height: 420rpx; top: -120rpx; right: -140rpx; }
.orb-2 { width: 360rpx; height: 360rpx; bottom: 260rpx; left: -160rpx; }

.nav-brand { display: flex; flex-direction: column; gap: 8rpx; padding: 4rpx 0; }
.nav-greeting { font-size: 22rpx; color: var(--muted); letter-spacing: 0.4rpx; line-height: 1.35; }
.nav-name-row { display: flex; align-items: center; gap: 12rpx; }
.nav-name { font-size: 40rpx; font-weight: 700; color: var(--ink); line-height: 1.2; }
.nav-stage {
	font-size: 20rpx;
	font-weight: 600;
	color: var(--pine-deep);
	background: var(--pine-soft);
	padding: 4rpx 14rpx;
	border-radius: 999rpx;
	line-height: 1.25;
}

.content {
	position: relative;
	z-index: 4;
	padding: 14rpx 30rpx 0;
	box-sizing: border-box;
}

.sub-strip {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 16rpx;
	min-height: 52rpx;
	margin: 4rpx 0 18rpx;
}
.sub-text { font-size: 24rpx; color: var(--muted); line-height: 1.4; }
.weather-slot { flex-shrink: 0; }

.guard-ribbon {
	display: flex;
	align-items: center;
	gap: 14rpx;
	padding: 18rpx 22rpx;
	margin-bottom: 12rpx;
	background: var(--clay-soft);
	border-color: rgba(200, 90, 50, 0.24);
}
.offline-ribbon {
	background: #fbf5ec;
	border-color: #ecdfcf;
}
.offline-ribbon .guard-text { flex: 1; color: #80532e; }
.reboot-ribbon {
	width: 100%;
	margin: 0 0 12rpx;
	border: 1rpx solid #87cdbc;
	border-radius: 20rpx;
	background: #d9f6ee;
	text-align: left;
}
.reboot-ribbon::after { border: 0; }
.reboot-ribbon .guard-text { flex: 1; color: #09645b; font-weight: 700; }
.bind-hint {
	display: flex;
	align-items: center;
	gap: 12rpx;
	padding: 14rpx 20rpx;
	margin-bottom: 12rpx;
	background: rgba(255, 255, 255, 0.86);
}
.bind-hint-ico {
	width: 42rpx;
	height: 42rpx;
	border-radius: 12rpx;
	background: var(--pine-soft);
	display: flex;
	align-items: center;
	justify-content: center;
	flex-shrink: 0;
}
.bind-hint-text {
	flex: 1;
	font-size: 22rpx;
	color: var(--ink-2);
	font-weight: 500;
}
.guard-icon { display: flex; align-items: center; justify-content: center; flex-shrink: 0; }
.guard-text { font-size: 23rpx; color: var(--clay-deep); font-weight: 500; line-height: 1.45; }

.hero-stage { position: relative; padding: 10rpx 0 14rpx; }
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
	gap: 18rpx;
	margin-top: 16rpx;
}
.metric-tile {
	padding: 22rpx 24rpx;
	box-sizing: border-box;
	display: flex;
	flex-direction: column;
	justify-content: space-between;
	min-height: 160rpx;
}
.metric-tile--wide {
	grid-column: span 2;
	min-height: 0;
	padding: 20rpx 24rpx;
}
.metric-wide-row {
	display: flex;
	align-items: baseline;
	justify-content: space-between;
	gap: 16rpx;
	margin-top: 12rpx;
}
.metric-val--wide {
	margin-top: 0;
	font-size: 32rpx;
}
.metric-sub--wide {
	margin-top: 0;
	font-size: 21rpx;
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
	line-height: 1.4;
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
	margin-top: 18rpx;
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
	gap: 18rpx;
	margin-top: 22rpx;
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
.light-toggle.is-busy { opacity: 0.7; }
.light-label { font-size: 26rpx; font-weight: 600; color: var(--ink); }
.light-toggle.is-on .light-label { color: var(--amber-deep); }
.action-hint { text-align: center; font-size: 22rpx; color: var(--muted); margin-top: 12rpx; }

/* 底部抽屉通用 */
.stop-water { text-align: center; color: var(--muted); font-size: 23rpx; }
.stop-water-btn { background: #a62d20; color: #fff; border-radius: 56rpx; margin: 16rpx 0 8rpx; font-size: 30rpx; font-weight: 600; }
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

/* 天气定位抽屉（克制极简） */
.weather-sheet-head {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 16rpx;
	text-align: left;
	margin-bottom: 28rpx;
}
.weather-head-left { flex: 1; min-width: 0; }
.weather-city { font-size: 34rpx; font-weight: 700; color: var(--ink); }
.weather-source { font-size: 22rpx; color: var(--muted); margin-top: 8rpx; line-height: 1.45; }
.weather-big-temp { font-size: 48rpx; font-weight: 700; color: var(--ink); flex-shrink: 0; }
.weather-head-spin {
	width: 40rpx;
	height: 40rpx;
	border-radius: 50%;
	border: 4rpx solid rgba(23, 25, 24, 0.14);
	border-top-color: var(--ink);
	box-sizing: border-box;
	flex-shrink: 0;
	animation: spin-loop 750ms linear infinite;
}
.loc-btn { margin-bottom: 4rpx; padding: 24rpx; font-size: 26rpx; }
.loc-btn--busy { opacity: 0.82; }
.region-fallback-link {
	margin-top: 18rpx;
	padding: 8rpx 16rpx;
	font-size: 23rpx;
	font-weight: 600;
	color: var(--muted);
	text-align: center;
}
.btn-spinner {
	width: 28rpx;
	height: 28rpx;
	border-radius: 50%;
	border: 3.5rpx solid rgba(255, 255, 255, 0.34);
	border-top-color: #ffffff;
	box-sizing: border-box;
	animation: spin-loop 750ms linear infinite;
}
@keyframes spin-loop {
	0% { transform: rotate(0deg); }
	100% { transform: rotate(360deg); }
}

/* #ifdef MP-WEIXIN */
/* 小程序新用户微信登录 + 控制板 B 绑定入舱门禁 */
.mp-gate-mask {
	position: fixed;
	top: 0;
	right: 0;
	bottom: 0;
	left: 0;
	z-index: 200;
	background: linear-gradient(180deg, #f8f7f3 0%, #f1efe8 100%);
	display: flex;
	align-items: center;
	justify-content: center;
	padding: 36rpx 30rpx;
	box-sizing: border-box;
}
.mp-gate-scroll {
	width: 100%;
	max-height: 92vh;
	overflow-y: auto;
}
.mp-gate-card {
	width: 100%;
	padding: 44rpx 34rpx 36rpx;
	border-radius: 40rpx;
	text-align: center;
	box-sizing: border-box;
}
.mp-gate-brand {
	width: 104rpx;
	height: 104rpx;
	border-radius: 30rpx;
	background: #f4f2ec;
	border: 1rpx solid var(--line);
	margin: 0 auto 22rpx;
	display: flex;
	align-items: center;
	justify-content: center;
}
.mp-gate-steps {
	display: flex;
	align-items: center;
	justify-content: center;
	gap: 12rpx;
	margin-bottom: 24rpx;
}
.mp-step-pill {
	font-size: 20rpx;
	font-weight: 600;
	padding: 6rpx 18rpx;
	border-radius: 999rpx;
	background: #f0efe9;
	color: var(--muted);
}
.mp-step-pill.active {
	background: var(--ink);
	color: #ffffff;
}
.mp-step-pill.done {
	background: var(--pine-soft);
	color: var(--pine-deep);
}
.mp-step-sep {
	width: 28rpx;
	height: 2rpx;
	background: var(--line-strong);
}
.mp-gate-title {
	display: block;
	font-size: 36rpx;
	font-weight: 700;
	color: var(--ink);
}
.mp-gate-desc {
	display: block;
	font-size: 23rpx;
	color: var(--muted);
	margin-top: 12rpx;
	line-height: 1.55;
}
.mp-gate-cta {
	margin-top: 28rpx;
	padding: 24rpx;
}
.mp-gate-toggle {
	margin-top: 20rpx;
	font-size: 23rpx;
	font-weight: 600;
	color: var(--ink-2);
}
.gate-net-strip {
	margin-top: 18rpx;
	padding: 12rpx 18rpx;
	border-radius: 16rpx;
	background: #f4f2ec;
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 10rpx;
}
.gate-net-cur {
	font-size: 20rpx;
	color: var(--muted);
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
}
.gate-net-act {
	font-size: 20rpx;
	font-weight: 600;
	color: var(--pine-deep);
	flex-shrink: 0;
}
.gate-net-panel {
	margin-top: 12rpx;
	padding: 16rpx;
	border-radius: 20rpx;
	background: #f8f7f3;
	border: 1rpx solid var(--line);
	text-align: left;
	display: flex;
	flex-direction: column;
	gap: 12rpx;
}
.gate-net-presets {
	display: flex;
	gap: 8rpx;
}
.gate-net-pill {
	flex: 1;
	text-align: center;
	padding: 10rpx 6rpx;
	border-radius: 14rpx;
	background: #ffffff;
	border: 1rpx solid var(--line);
	font-size: 21rpx;
	font-weight: 600;
	color: var(--ink-2);
}
.gate-net-pill.active {
	background: var(--ink);
	border-color: var(--ink);
	color: #ffffff;
}
.gate-net-foot {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 10rpx;
}
.gate-net-tip {
	flex: 1;
	font-size: 19rpx;
	color: var(--muted);
	line-height: 1.4;
}
.gate-net-save {
	padding: 10rpx 18rpx;
	border-radius: 999rpx;
	background: var(--pine);
	color: #ffffff;
	font-size: 21rpx;
	font-weight: 600;
	flex-shrink: 0;
}
.mp-gate-form {
	margin-top: 20rpx;
	text-align: left;
	display: flex;
	flex-direction: column;
	gap: 14rpx;
}
.gate-input {
	width: 100%;
	height: 76rpx;
	padding: 0 22rpx;
	box-sizing: border-box;
	border-radius: 20rpx;
	background: #f4f2ec;
	border: 1rpx solid var(--line);
	font-size: 25rpx;
	color: var(--ink);
}
.gate-nfc-btn {
	margin-top: 24rpx;
	padding: 24rpx 24rpx;
	border-radius: 24rpx;
	background: linear-gradient(135deg, #256f4a 0%, #174930 100%);
	color: #ffffff;
	display: flex;
	align-items: center;
	justify-content: center;
	gap: 12rpx;
	font-size: 26rpx;
	font-weight: 700;
	box-shadow: 0 12rpx 26rpx rgba(25, 92, 58, 0.24);
}
.gate-nfc-btn.is-scanning {
	background: linear-gradient(135deg, #0a66d6 0%, #084da3 100%);
}
.gate-quick-row {
	margin-top: 14rpx;
	display: flex;
	gap: 10rpx;
}
.gate-quick-btn {
	flex: 1;
	display: flex;
	align-items: center;
	justify-content: center;
	gap: 6rpx;
	padding: 14rpx 8rpx;
	border-radius: 18rpx;
	background: #f4f2ec;
	font-size: 22rpx;
	font-weight: 600;
	color: var(--ink);
}
/* #endif */
</style>
