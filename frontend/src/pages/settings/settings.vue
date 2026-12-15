<template>
	<!-- #ifdef H5 -->
	<view></view>
	<!-- #endif -->
	<!-- #ifndef H5 -->
	<view class="dewy-canvas tab-page-pad" :class="{ 'reduce-motion': reduceMotion }">
		<view class="ambient-orb ambient-orb--sun orb-1"></view>
		<view class="ambient-orb ambient-orb--jade orb-2"></view>

		<!-- Telegram 风格顶部 5 秒倒计时确认/撤销条 -->
		<undo-banner
			:visible="undoVisible"
			:message="undoMessage"
			:duration-ms="5000"
			:banner-key="undoBannerKey"
			@confirm="confirmPendingRuleChange"
			@undo="revertPendingRuleChange"
		/>

		<top-bar>
			<view class="nav-title-col">
				<text class="nav-eyebrow">PROFILE &amp; CARE</text>
				<text class="nav-title">我的</text>
			</view>
		</top-bar>

		<view class="content">
			<!-- 1. 微信身份认证卡 -->
			<view class="account-card glass-card" hover-class="btn-press" @click="onAccountTap">
				<view class="avatar" :class="{ 'avatar--on': !!user }">
					<ui-icon
						:name="user ? 'sprout' : 'user'"
						:size="40"
						:color="user ? '#ffffff' : '#171918'"
					/>
				</view>
				<view class="account-info">
					<view class="account-name-row">
						<text class="account-name">{{ user ? user.nickname : '微信一键登录' }}</text>
						<text v-if="user" class="auth-badge auth-badge--real">
							{{ authBadgeLabel }}
						</text>
					</view>
					<view class="account-sub">
						{{ !user
							? '微信授权登录后，可绑定养成舱（控制板 B）并同步养护规则'
							: '微信身份已认证 · 支持同步控制板 B 与桌面控制台' }}
					</view>
				</view>
				<view class="account-btn">
					<text>{{ user ? '退出' : (authBusy ? '授权中…' : '微信登录') }}</text>
				</view>
			</view>

			<!-- #ifdef MP-WEIXIN -->
			<!-- 微信/小程序端专属：一键扫码登录电脑网页控制台 -->
			<view class="web-scan-card glass-card" hover-class="btn-press" @click="onScanWebLogin">
				<view class="web-scan-ico">
					<ui-icon name="monitor" :size="32" color="#171918" />
				</view>
				<view class="web-scan-body">
					<text class="web-scan-title">扫一扫登录网页控制台</text>
					<text class="web-scan-sub">扫描电脑端 SproutSync 登录二维码，同步查看三板硬件与审计数据</text>
				</view>
				<view class="web-scan-pill">
					<ui-icon name="qrcode" :size="24" color="#ffffff" />
					<text>扫码</text>
				</view>
			</view>
			<!-- #endif -->

			<!-- 2. 我的养成舱 · 控制板 B 中枢绑定（NFC 碰一碰 + 扫码 + 设备码） -->
			<view class="section-head">
				<text class="section-label">我的养成舱</text>
				<text class="section-hint">单舱绑定主控板 B</text>
			</view>
			<view class="chamber-card glass-card">
				<template v-if="chamber">
					<view class="chamber-top">
						<view class="chamber-ico chamber-ico--on">
							<ui-icon name="nfc" :size="32" color="#256f4a" />
						</view>
						<view class="chamber-meta">
							<view class="chamber-code-row">
								<text class="chamber-code mono">{{ chamber.chamberCode }}</text>
								<text class="chamber-tag" :class="chamber.source === 'REAL' ? 'tag-real' : 'tag-sim'">
									{{ chamber.source === 'REAL' ? '实机舱 REAL' : '演示舱 SIM' }}
								</text>
							</view>
							<text class="chamber-sub">
								已以控制板 B 为中枢接入 · 同舱打包 A 采集 / B 主控 / C 守护
							</text>
						</view>
					</view>
					<view class="chamber-nodes">
						<text class="node-pill">板 A · 光照环境</text>
						<text class="node-pill node-pill--hub">板 B · 决策中枢</text>
						<text class="node-pill">板 C · 开盖守护</text>
					</view>
					<view class="chamber-foot">
						<text class="chamber-uid">{{ chamber.nfcTagUid ? `NFC UID ${chamber.nfcTagUid}` : '绑定版本 v' + (chamber.bindingRevision || 1) }}</text>
						<view class="chamber-unbind" hover-class="btn-press" @click="onUnbindChamber">解绑设备</view>
					</view>
				</template>
				<template v-else>
					<view class="chamber-empty">
						<view class="chamber-ico">
							<ui-icon name="nfc" :size="32" color="#5c6660" />
						</view>
						<view class="chamber-meta">
							<text class="chamber-empty-title">尚未绑定养成舱</text>
							<text class="chamber-sub">碰一碰控制板 B 的 NFC、扫码或输入设备码即可一次关联 A/B/C 三板</text>
						</view>
					</view>
					<view class="chamber-bind-btn btn btn--primary" hover-class="btn-press" @click="openBindSheet">
						<ui-icon name="nfc" :size="28" color="#ffffff" />
						<text>绑定控制板 B 接入养成舱</text>
					</view>
				</template>
			</view>

			<!-- 3. 我的植物档案（支持自定义改名并同步云端） -->
			<view class="section-head">
				<text class="section-label">我的植物档案</text>
			</view>
			<view class="profile-card glass-card">
				<view class="profile-top">
					<view>
						<view class="profile-name-row">
							<text class="profile-name">{{ plant.name }}</text>
							<text class="profile-species">{{ plant.species }}</text>
						</view>
						<view class="profile-days">陪伴第 {{ plant.daysTogether }} 天 · 当前处于{{ stageLabel }}期</view>
					</view>
					<view class="rename-pill" hover-class="btn-press" @click="openRename">
						<ui-icon name="edit" :size="24" color="#147347" />
						<text>改名字</text>
					</view>
				</view>

				<view class="stage-bar">
					<view class="stage-step" :class="{ reached: true, current: stage === 'sprout' }">发芽</view>
					<view class="stage-line" :class="{ filled: stage !== 'sprout' }"></view>
					<view class="stage-step" :class="{ reached: stage !== 'sprout', current: stage === 'grow' }">成长</view>
					<view class="stage-line" :class="{ filled: stage === 'mature' }"></view>
					<view class="stage-step" :class="{ reached: stage === 'mature', current: stage === 'mature' }">成熟</view>
				</view>
			</view>

			<!-- 4. 养成舱自动守护规则（同行右侧「恢复默认」+ 点击可调 + 5 秒撤销缓冲） -->
			<view class="section-head">
				<text class="section-label">养成舱自动守护规则</text>
				<view
					class="reset-link"
					:class="{ 'is-disabled': isDefaultRules }"
					hover-class="btn-press"
					@click="onResetAllRules"
				>
					<ui-icon name="rotate" :size="22" :color="isDefaultRules ? '#a1a8a3' : '#171918'" />
					<text>恢复默认</text>
				</view>
			</view>
			<view class="group-card glass-card">
				<view class="guard-intro">
					<view class="guard-shield">
						<ui-icon name="shield" :size="30" color="#1f9d62" />
					</view>
					<text class="guard-desc">点击下方规则可按植物习性微调；浇水硬上限（≤3 秒）、冷却下限（≥1 分钟）与开盖停泵仍由控制板 B 在本地独立兜底。</text>
				</view>

				<view
					v-for="spec in ruleSpecs"
					:key="spec.key"
					class="rule-row"
					hover-class="row-press"
					@click="openRuleEditor(spec)"
				>
					<view class="rule-left">
						<text class="rule-name">{{ spec.label }}</text>
						<text class="rule-hint">{{ spec.hint }}</text>
					</view>
					<view class="rule-right">
						<text class="rule-val num-tabular" :class="{ 'is-custom': careRules[spec.key] !== spec.defaultVal }">
							{{ formatVal(spec, careRules[spec.key]) }}
						</text>
						<ui-icon name="chevron" :size="22" color="#a1a8a3" />
					</view>
				</view>
			</view>

			<!-- 5. 体验偏好 -->
			<view class="section-head">
				<text class="section-label">体验偏好</text>
			</view>
			<view class="group-card glass-card">
				<view class="pref-row">
					<view class="pref-left">
						<text class="pref-title">轻触震动反馈</text>
						<text class="pref-sub">切换底部栏与点击养护按钮时提供微震动</text>
					</view>
					<view class="ios-switch" :class="{ 'is-on': hapticsOn }" @click="toggleHaptics">
						<view class="ios-switch-thumb"></view>
					</view>
				</view>
				<view class="pref-row">
					<view class="pref-left">
						<text class="pref-title">减弱动态效果</text>
						<text class="pref-sub">减少呼吸光效与装饰动画，界面更安静省电</text>
					</view>
					<view class="ios-switch" :class="{ 'is-on': reduceMotion }" @click="toggleMotion">
						<view class="ios-switch-thumb"></view>
					</view>
				</view>
			</view>

			<!-- 6. 极客 / 开发者低调入口 -->
			<view class="section-head">
				<text class="section-label">高级选项</text>
			</view>
			<view class="lab-entry glass-card" hover-class="btn-press" @click="goLab">
				<view class="lab-ico">
					<ui-icon name="cpu" :size="32" color="#4b6456" />
				</view>
				<view class="lab-body">
					<view class="lab-title">设备状态与实验室</view>
					<view class="lab-sub">{{ connectionSummary }}</view>
				</view>
				<ui-icon name="chevron" :size="28" color="#8ea397" />
			</view>

			<view class="footer">SproutSync · 晨露植物志</view>
		</view>

		<!-- 弹层 A：绑定控制板 B（NFC 碰一碰 + 扫码 + 配对码） -->
		<view v-if="showBindSheet" class="sheet-mask" @click="closeBindSheet">
			<view class="sheet-panel glass-card glass-card--strong" @click.stop>
				<view class="sheet-handle"></view>
				<view class="sheet-title">绑定养成舱（控制板 B）</view>
				<view class="sheet-desc">绑定主控板 B 后，同舱 A（采集）与 C（开盖）将自动打包同步</view>

				<!-- 通道 1：碰一碰 NFC -->
				<view class="nfc-card" :class="{ 'is-scanning': nfcScanning }" hover-class="btn-press" @click="onNfcBindTap">
					<view class="nfc-wave-ico">
						<ui-icon name="nfc" :size="36" color="#ffffff" />
					</view>
					<view class="nfc-body">
						<text class="nfc-title">{{ nfcScanning ? '正在感应控制板 B 的 NFC…' : '碰一碰 NFC 绑定控制板 B' }}</text>
						<text class="nfc-sub">
							{{ nfcScanning ? '请将手机背面贴近 BearPi-HM Nano 板载 NFC 天线（点击可取消）' : '支持安卓微信直接贴近 BearPi 板 B 读取板载 NFC' }}
						</text>
					</view>
				</view>

				<!-- 通道 2：扫码 + 快捷通道 -->
				<view class="bind-quick-row">
					<view class="quick-act" hover-class="btn-press" @click="onQrBindTap">
						<ui-icon name="qrcode" :size="26" color="#171918" />
						<text>扫设备二维码</text>
					</view>
					<view class="quick-act" hover-class="btn-press" @click="fillChamberPreset('SS-DEMO-B01', '')">
						<text>填入演示舱</text>
					</view>
					<view class="quick-act" hover-class="btn-press" @click="fillChamberPreset('SS-CHAMBER-B01', 'SPROUT-B01')">
						<text>填入实验舱 B</text>
					</view>
				</view>

				<!-- 通道 3：设备码 + 认领码 + 植物昵称 -->
				<view class="form-item">
					<text class="form-label">舱体设备码或 NFC UID</text>
					<input v-model="bindForm.payload" class="form-input mono" placeholder="如 SS-DEMO-B01 或 SS-CHAMBER-B01" />
				</view>
				<view class="form-item">
					<text class="form-label">实机认领码（绑定实验舱 REAL 时填写，演示舱可留空）</text>
					<input v-model="bindForm.claimCode" class="form-input mono" placeholder="默认实验舱认领码：SPROUT-B01" />
				</view>
				<view class="form-row-2">
					<view class="form-item form-col">
						<text class="form-label">植物昵称</text>
						<input v-model="bindForm.plantName" class="form-input" maxlength="8" placeholder="沐芽" />
					</view>
					<view class="form-item form-col">
						<text class="form-label">植物品种</text>
						<input v-model="bindForm.species" class="form-input" maxlength="12" placeholder="桌面绿萝" />
					</view>
				</view>

				<view class="sheet-actions">
					<view class="btn btn--ghost" hover-class="btn-press" @click="closeBindSheet">取消</view>
					<view class="btn btn--primary" hover-class="btn-press" @click="submitManualBind">
						{{ bindBusy ? '绑定中…' : '确认绑定' }}
					</view>
				</view>
			</view>
		</view>

		<!-- 弹层 C：规则数值微调器（带科学范围提示与硬件红线校验） -->
		<view v-if="editingSpec" class="sheet-mask" @click="closeRuleEditor">
			<view class="sheet-panel glass-card glass-card--strong" @click.stop>
				<view class="sheet-handle"></view>
				<view class="sheet-title">{{ editingSpec.label }}</view>
				<view class="sheet-desc">{{ editingSpec.safetyNote }}</view>

				<view class="stepper-box">
					<view
						class="step-btn"
						:class="{ 'is-disabled': draftRuleVal <= editingSpec.min }"
						hover-class="btn-press"
						@click="stepRule(-1)"
					>−</view>
					<view class="step-readout">
						<text class="step-val num-tabular">{{ formatVal(editingSpec, draftRuleVal) }}</text>
						<text class="step-range">
							推荐默认 {{ formatVal(editingSpec, editingSpec.defaultVal) }} · 允许范围 {{ formatVal(editingSpec, editingSpec.min) }} – {{ formatVal(editingSpec, editingSpec.max) }}
						</text>
					</view>
					<view
						class="step-btn"
						:class="{ 'is-disabled': draftRuleVal >= editingSpec.max }"
						hover-class="btn-press"
						@click="stepRule(1)"
					>+</view>
				</view>

				<view class="preset-row">
					<view
						v-for="pv in editingSpec.presets"
						:key="pv"
						class="preset-pill"
						:class="{ active: draftRuleVal === pv }"
						@click="draftRuleVal = pv"
					>{{ formatVal(editingSpec, pv) }}</view>
				</view>

				<view class="sheet-actions">
					<view class="btn btn--ghost" hover-class="btn-press" @click="closeRuleEditor">取消</view>
					<view class="btn btn--primary" hover-class="btn-press" @click="applyRuleDraft">保存更改</view>
				</view>
			</view>
		</view>

		<!-- 弹层 D：修改植物名字 -->
		<view v-if="showRename" class="sheet-mask" @click="closeRename">
			<view class="sheet-panel glass-card glass-card--strong" @click.stop>
				<view class="sheet-handle"></view>
				<view class="sheet-title">给植物起个喜欢的名字</view>
				<view class="form-item">
					<text class="form-label">植物昵称</text>
					<input v-model="draftName" class="form-input" maxlength="8" placeholder="例如：沐芽、青柠、小绿" />
				</view>
				<view class="form-item">
					<text class="form-label">品种备注</text>
					<input v-model="draftSpecies" class="form-input" maxlength="12" placeholder="例如：桌面绿萝" />
				</view>
				<view class="sheet-actions">
					<view class="btn btn--ghost" hover-class="btn-press" @click="closeRename">取消</view>
					<view class="btn btn--primary" hover-class="btn-press" @click="saveRename">保存</view>
				</view>
			</view>
		</view>

		<floating-dock active="mine" :plant-name="plant.name" />
	</view>
	<!-- #endif -->
</template>

<script>
import * as state from '@/utils/state.js'
import * as motion from '@/utils/motion.js'
import * as profile from '@/utils/profile.js'
import * as haptics from '@/utils/haptics.js'
import {
	DEFAULT_CARE_RULES,
	CARE_RULE_SPECS,
	formatRuleValue,
	isDefaultCareRules,
	getCachedUser,
	getCachedChamber,
	getLocalCareRules,
	saveLocalCareRules,
	syncSessionFromServer,
	loginWechatAccount,
	logoutAccount,
	bindChamberRemote,
	unbindChamberRemote,
	savePlantProfileRemote,
	saveCareProfileRemote,
	resetCareProfileRemote,
	startBoardBNfcScan,
	showUnregisteredNfcUid,
	scanChamberQrCode,
	scanWebLoginQrCode
} from '@/api/account.js'

// #ifdef H5
import { getAuthToken } from '@/api/account.js'
import { navigateWeb } from '@/utils/web-routes.js'
// #endif
import TopBar from '@/components/top-bar/top-bar.vue'
import FloatingDock from '@/components/floating-dock/floating-dock.vue'
import UiIcon from '@/components/ui-icon/ui-icon.vue'
import UndoBanner from '@/components/undo-banner/undo-banner.vue'

export default {
	name: 'settings-page',
	components: {
		TopBar,
		FloatingDock,
		UiIcon,
		UndoBanner
	},
	// #ifdef H5
	created() {
		if (!getAuthToken()) {
			navigateWeb('/login?redirect=%2Fconsole%2Fsettings', { replace: true })
		} else {
			navigateWeb('/console/settings', { replace: true })
		}
	},
	// #endif
	data() {
		const localRules = getLocalCareRules()
		return {
			user: getCachedUser(),
			chamber: getCachedChamber(),
			plant: profile.DEFAULT_PROFILE,
			stage: 'grow',
			stageLabel: '成长',
			hapticsOn: true,
			reduceMotion: false,
			prefs: profile.getConnectionPrefs(),
			ruleSpecs: CARE_RULE_SPECS,
			careRules: localRules.values,
			careRevision: localRules.revision,
			// 5 秒 Telegram 撤销条状态
			undoVisible: false,
			undoMessage: '更改成功',
			undoBannerKey: 0,
			undoPreviousRules: null,
			undoActionType: 'update', // 'update' | 'reset'
			// 微信授权状态
			authBusy: false,
			// 弹层：绑定控制板 B
			showBindSheet: false,
			bindBusy: false,
			nfcScanning: false,
			bindForm: { payload: '', claimCode: '', plantName: '沐芽', species: '桌面绿萝' },
			// 弹层：微调规则
			editingSpec: null,
			draftRuleVal: 2000,
			// 弹层：植物改名
			showRename: false,
			draftName: '',
			draftSpecies: ''
		}
	},
	computed: {
		authBadgeLabel() {
			if (!this.user) return ''
			return '微信认证'
		},
		isDefaultRules() {
			return isDefaultCareRules(this.careRules)
		},
		connectionSummary() {
			const mode = this.prefs.dataMode === 'demo' ? 'Mock 演示预览中' : '实机实时模式'
			return `${mode} · 后端 ${this.prefs.baseUrl}`
		}
	},
	onShow() {
		this.hideNativeTab()
		this.syncLocalState()
		this.refreshSessionSilently()
	},
	onHide() {
		this.stopNfcSession()
		// 离开页面时若有待提交的 5 秒缓冲改动，立刻落盘避免丢失
		if (this.undoVisible) {
			this.confirmPendingRuleChange()
		}
	},
	onUnload() {
		this.stopNfcSession()
		this.clearUndoTimer()
	},
	methods: {
		formatVal(spec, val) {
			return formatRuleValue(spec, val)
		},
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
		syncLocalState() {
			this.user = getCachedUser()
			this.chamber = getCachedChamber()
			this.plant = profile.getProfile()
			this.prefs = profile.getConnectionPrefs()
			this.hapticsOn = haptics.isEnabled()
			motion.sync(this)
			const localRules = getLocalCareRules()
			if (!this.undoVisible) {
				this.careRules = localRules.values
				this.careRevision = localRules.revision
			}
			const override = this.prefs.dataMode === 'demo' ? uni.getStorageSync('sproutsync_stage') : ''
			const stage = override || state.deriveStage(this.plant.daysTogether || 0)
			this.stage = stage
			this.stageLabel = state.STAGE_LABELS[stage] || ''
		},
		async refreshSessionSilently() {
			try {
				const res = await syncSessionFromServer()
				if (res) this.syncLocalState()
			} catch (e) {
				// 离线或未登录时保持本地缓存
			}
		},

		// ================= 1. 微信一键登录 / 退出 =================
		onAccountTap() {
			haptics.tapLight()
			if (this.user) {
				uni.showModal({
					title: '退出登录',
					content: '退出后将清除本机登录会话，已绑定的云端档案和规则重新微信登录后自动恢复，是否继续？',
					success: async (res) => {
						if (!res.confirm) return
						await logoutAccount()
						this.syncLocalState()
						uni.showToast({ title: '已退出登录', icon: 'none' })
					}
				})
				return
			}
			this.onWechatLogin()
		},
		async onWechatLogin() {
			if (this.authBusy) return
			this.authBusy = true
			try {
				await loginWechatAccount()
				this.syncLocalState()
				uni.showToast({ title: '微信登录成功', icon: 'success' })
			} catch (e) {
				const rawErr = String((e && (e.rawErrMsg || e.message)) || '')
				if (/url not in domain list|打开调试|热点/i.test(rawErr)) {
					uni.showModal({
						title: '需要开启调试并核对后端地址',
						content: '真机未配置 HTTPS 域名时，请先点右上角「··· → 打开调试」，再到「设备状态与实验室」切换为「热点真机 (192.168.137.1:3000)」。',
						showCancel: false
					})
				} else if (e && e.code === 'WECHAT_NOT_CONFIGURED') {
					uni.showToast({ title: '后端暂未配置微信 AppSecret，请检查服务端配置', icon: 'none', duration: 2400 })
				} else {
					uni.showToast({ title: (e && e.message) || '微信登录暂不可用', icon: 'none', duration: 2400 })
				}
			} finally {
				this.authBusy = false
			}
		},

		// ================= 2. 控制板 B 绑定（NFC / 扫码 / 设备码） =================
		openBindSheet() {
			haptics.tapLight()
			if (!this.user) {
				uni.showToast({ title: '正在发起微信一键登录…', icon: 'none' })
				this.onWechatLogin()
				return
			}
			this.bindForm.plantName = this.plant.name || '沐芽'
			this.bindForm.species = this.plant.species || '桌面绿萝'
			this.showBindSheet = true
		},
		closeBindSheet() {
			this.stopNfcSession()
			this.showBindSheet = false
		},
		stopNfcSession() {
			if (this._nfcHandle && typeof this._nfcHandle.stop === 'function') {
				this._nfcHandle.stop()
				this._nfcHandle = null
			}
			this.nfcScanning = false
		},
		fillChamberPreset(code, claim) {
			haptics.tapLight()
			this.bindForm.payload = code
			this.bindForm.claimCode = claim
		},
		async onNfcBindTap() {
			if (this.nfcScanning) {
				this.stopNfcSession()
				return
			}
			if (this.bindBusy) return
			haptics.tapLight()
			this.nfcScanning = true
			const handle = startBoardBNfcScan({
				onReady: () => {
					uni.showToast({ title: '请将手机背面靠近控制板 B 的 NFC 区域', icon: 'none', duration: 2000 })
				}
			})
			this._nfcHandle = handle
			try {
				const tag = await handle.promise
				this._nfcHandle = null
				this.nfcScanning = false
				this.bindForm.payload = tag.payload
				if (tag.sourceType === 'uid' && !String(this.bindForm.claimCode || '').trim()) {
					this.bindForm.claimCode = 'SPROUT-B01'
				}
				await this.executeBind('nfc', tag.payload, tag.uid)
			} catch (e) {
				this._nfcHandle = null
				this.nfcScanning = false
				uni.showToast({ title: (e && e.message) || '未读到 NFC 标签', icon: 'none', duration: 2400 })
			}
		},
		async onQrBindTap() {
			haptics.tapLight()
			try {
				const qrText = await scanChamberQrCode()
				this.bindForm.payload = qrText
				await this.executeBind('qr', qrText)
			} catch (e) {
				uni.showToast({ title: (e && e.message) || '扫码取消或失败', icon: 'none', duration: 2000 })
			}
		},
		async submitManualBind() {
			const payload = String(this.bindForm.payload || '').trim()
			if (!payload) {
				uni.showToast({ title: '请输入设备码或点击上方快捷填入', icon: 'none' })
				return
			}
			await this.executeBind('code', payload)
		},
		async executeBind(method, payload, nfcUid) {
			if (this.bindBusy) return
			this.bindBusy = true
			try {
				await bindChamberRemote({
					method,
					payload,
					claimCode: String(this.bindForm.claimCode || '').trim() || undefined,
					plantName: String(this.bindForm.plantName || '').trim() || '沐芽',
					species: String(this.bindForm.species || '').trim() || '桌面绿萝'
				})
				this.showBindSheet = false
				this.syncLocalState()
				uni.showToast({ title: '已绑定控制板 B 养成舱', icon: 'success' })
			} catch (e) {
				if (nfcUid && e && e.code === 'CHAMBER_NOT_FOUND') {
					showUnregisteredNfcUid(nfcUid)
					return
				}
				uni.showToast({ title: (e && e.message) || '绑定失败', icon: 'none', duration: 2400 })
			} finally {
				this.bindBusy = false
			}
		},
		onUnbindChamber() {
			if (!this.chamber) return
			haptics.tapLight()
			uni.showModal({
				title: '解绑养成舱',
				content: `解绑 ${this.chamber.chamberCode} 后，你的植物档案和守护规则仍会保留在账号下，是否继续？`,
				success: async (res) => {
					if (!res.confirm) return
					try {
						await unbindChamberRemote(this.chamber.bindingRevision)
						this.syncLocalState()
						uni.showToast({ title: '已解绑养成舱', icon: 'none' })
					} catch (e) {
						uni.showToast({ title: (e && e.message) || '解绑失败', icon: 'none', duration: 2200 })
					}
				}
			})
		},

		// ================= 3. 科学默认守护规则 + 5 秒 Telegram 撤销缓冲 =================
		openRuleEditor(spec) {
			haptics.tapLight()
			this.editingSpec = spec
			this.draftRuleVal = Number(this.careRules[spec.key] != null ? this.careRules[spec.key] : spec.defaultVal)
		},
		closeRuleEditor() {
			this.editingSpec = null
		},
		stepRule(dir) {
			if (!this.editingSpec) return
			const next = this.draftRuleVal + dir * this.editingSpec.step
			if (next < this.editingSpec.min || next > this.editingSpec.max) return
			haptics.tapLight()
			this.draftRuleVal = next
		},
		applyRuleDraft() {
			if (!this.editingSpec) return
			const key = this.editingSpec.key
			const label = this.editingSpec.label
			const nextVal = this.draftRuleVal
			const prevVal = Number(this.careRules[key])
			this.editingSpec = null
			if (nextVal === prevVal) return

			const nextRules = Object.assign({}, this.careRules, { [key]: nextVal })
			this.stageRuleChange(nextRules, 'update', `已更新「${label}」`)
		},
		onResetAllRules() {
			if (this.isDefaultRules) {
				uni.showToast({ title: '当前已是推荐默认设置', icon: 'none' })
				return
			}
			haptics.tapMedium()
			this.stageRuleChange(Object.assign({}, DEFAULT_CARE_RULES), 'reset', '已恢复默认守护规则')
		},
		clearUndoTimer() {
			if (this._undoTimer) {
				clearTimeout(this._undoTimer)
				this._undoTimer = null
			}
		},
		stageRuleChange(nextRules, actionType, message) {
			// 若已有未落盘的撤销窗口，保留最早的原始基线以便一键撤回
			if (!this.undoVisible) {
				this.undoPreviousRules = Object.assign({}, this.careRules)
			}
			this.clearUndoTimer()
			this.careRules = nextRules
			this.undoActionType = actionType
			this.undoMessage = message || '更改成功'
			this.undoBannerKey += 1
			this.undoVisible = true
			// 5 秒倒计时结束自动确认提交
			this._undoTimer = setTimeout(() => {
				this.confirmPendingRuleChange()
			}, 5000)
		},
		revertPendingRuleChange() {
			haptics.tapLight()
			this.clearUndoTimer()
			if (this.undoPreviousRules) {
				this.careRules = Object.assign({}, this.undoPreviousRules)
			}
			this.undoPreviousRules = null
			this.undoVisible = false
			uni.showToast({ title: '已撤销更改，保留原设置', icon: 'none', duration: 1500 })
		},
		async confirmPendingRuleChange() {
			if (!this.undoVisible) return
			this.clearUndoTimer()
			const targetRules = Object.assign({}, this.careRules)
			const prevRules = this.undoPreviousRules ? Object.assign({}, this.undoPreviousRules) : null
			const actionType = this.undoActionType
			this.undoVisible = false
			this.undoPreviousRules = null

			try {
				const res = actionType === 'reset'
					? await resetCareProfileRemote(this.careRevision)
					: await saveCareProfileRemote(targetRules, this.careRevision)
				if (res && res.values) {
					this.careRules = Object.assign({}, res.values)
					this.careRevision = Number(res.revision || this.careRevision)
				}
			} catch (e) {
				// 409 版本冲突时已由 account.js 同步最新服务端值，重新拉平显示
				if (e && e.statusCode === 409) {
					const fresh = getLocalCareRules()
					this.careRules = fresh.values
					this.careRevision = fresh.revision
					uni.showToast({ title: '规则已被其他端更新，已刷新最新配置', icon: 'none', duration: 2200 })
				} else if (prevRules) {
					// 本地先保存生效，离线不丢用户的调整
					saveLocalCareRules(targetRules, this.careRevision)
				}
			}
		},

		// ================= 4. 植物改名 / 偏好 / 实验室 =================
		openRename() {
			haptics.tapLight()
			this.draftName = this.plant.name
			this.draftSpecies = this.plant.species
			this.showRename = true
		},
		closeRename() {
			this.showRename = false
		},
		async saveRename() {
			haptics.tapMedium()
			const name = (this.draftName || '').trim() || '沐芽'
			const species = (this.draftSpecies || '').trim() || '桌面绿萝'
			this.plant = profile.saveProfile({ name, species })
			this.showRename = false
			try {
				await savePlantProfileRemote({ plantName: name, species })
			} catch (e) {}
			uni.showToast({ title: `已更新为「${this.plant.name}」`, icon: 'success' })
		},
		toggleHaptics() {
			const val = !this.hapticsOn
			this.hapticsOn = val
			haptics.setEnabled(val)
			if (val) haptics.tapLight()
		},
		toggleMotion() {
			const val = !this.reduceMotion
			this.reduceMotion = val
			motion.set(val)
			haptics.tapLight()
		},
		goLab() {
			haptics.tapLight()
			uni.navigateTo({ url: '/pages/debug/debug' })
		},
		async onScanWebLogin() {
			haptics.tapLight()
			try {
				const res = await scanWebLoginQrCode()
				if (res && res.ticket) {
					uni.navigateTo({
						url: `/pages/qr-confirm/qr-confirm?ticket=${encodeURIComponent(res.ticket)}`
					})
				}
			} catch (e) {
				const msg = (e && e.message) || ''
				if (msg && msg !== '已取消扫码') {
					uni.showToast({ title: msg, icon: 'none', duration: 2200 })
				}
			}
		}
	}
}
</script>

<style scoped>
.orb-1 { width: 360rpx; height: 360rpx; top: -80rpx; right: -110rpx; }
.orb-2 { width: 380rpx; height: 380rpx; bottom: 240rpx; left: -120rpx; }

.nav-title-col { display: flex; flex-direction: column; }
.nav-eyebrow { font-size: 18rpx; letter-spacing: 3rpx; color: var(--muted); font-weight: 600; }
.nav-title { font-size: 38rpx; font-weight: 700; color: var(--ink); margin-top: 2rpx; }

.content {
	position: relative;
	z-index: 4;
	padding: 20rpx 30rpx 0;
}

/* 账号卡 */
.account-card {
	display: flex;
	align-items: center;
	gap: 20rpx;
	padding: 28rpx 26rpx;
}
.avatar {
	width: 92rpx;
	height: 92rpx;
	border-radius: 50%;
	background: #f0efe9;
	display: flex;
	align-items: center;
	justify-content: center;
	flex-shrink: 0;
}
.avatar--on {
	background: linear-gradient(145deg, #2b302d, #171918);
	box-shadow: 0 10rpx 22rpx rgba(23, 25, 24, 0.22);
}
.account-info { flex: 1; min-width: 0; }
.account-name-row { display: flex; align-items: center; gap: 10rpx; flex-wrap: wrap; }
.account-name { font-size: 31rpx; font-weight: 700; color: var(--ink); }
.auth-badge {
	font-size: 18rpx;
	font-weight: 600;
	padding: 3rpx 12rpx;
	border-radius: 999rpx;
}
.auth-badge--real { color: var(--pine-deep); background: var(--pine-soft); }
.account-sub { font-size: 21rpx; color: var(--muted); margin-top: 6rpx; line-height: 1.4; }
.account-btn {
	font-size: 22rpx;
	font-weight: 600;
	color: var(--ink);
	background: #f0efe9;
	padding: 10rpx 22rpx;
	border-radius: 999rpx;
	flex-shrink: 0;
}

/* 扫码登录网页端快捷条（仅小程序显示） */
.web-scan-card {
	margin-top: 18rpx;
	padding: 22rpx 24rpx;
	display: flex;
	align-items: center;
	gap: 16rpx;
}
.web-scan-ico {
	width: 60rpx;
	height: 60rpx;
	border-radius: 18rpx;
	background: #f0efe9;
	display: flex;
	align-items: center;
	justify-content: center;
	flex-shrink: 0;
}
.web-scan-body { flex: 1; min-width: 0; }
.web-scan-title { display: block; font-size: 26rpx; font-weight: 700; color: var(--ink); }
.web-scan-sub { display: block; font-size: 20rpx; color: var(--muted); margin-top: 4rpx; line-height: 1.4; }
.web-scan-pill {
	display: inline-flex;
	align-items: center;
	gap: 6rpx;
	padding: 10rpx 18rpx;
	border-radius: 999rpx;
	background: var(--ink);
	color: #ffffff;
	font-size: 22rpx;
	font-weight: 600;
	flex-shrink: 0;
}

/* 分组标题行（同行支持右侧操作） */
.section-head {
	display: flex;
	align-items: center;
	justify-content: space-between;
	margin: 34rpx 8rpx 14rpx;
}
.section-label {
	font-size: 24rpx;
	font-weight: 600;
	color: var(--muted);
	letter-spacing: 1rpx;
}
.section-hint {
	font-size: 21rpx;
	color: var(--faint);
}
.reset-link {
	display: inline-flex;
	align-items: center;
	gap: 6rpx;
	padding: 8rpx 18rpx;
	border-radius: 999rpx;
	background: rgba(255, 255, 255, 0.9);
	border: 1rpx solid var(--line-strong);
	font-size: 22rpx;
	font-weight: 600;
	color: var(--ink);
}
.reset-link.is-disabled {
	color: var(--faint);
	background: rgba(255, 255, 255, 0.55);
	border-color: var(--line);
}

/* 养成舱绑定卡 */
.chamber-card { padding: 26rpx; }
.chamber-top,
.chamber-empty {
	display: flex;
	align-items: flex-start;
	gap: 18rpx;
}
.chamber-ico {
	width: 64rpx;
	height: 64rpx;
	border-radius: 20rpx;
	background: #f0efe9;
	display: flex;
	align-items: center;
	justify-content: center;
	flex-shrink: 0;
}
.chamber-ico--on { background: var(--pine-soft); }
.chamber-meta { flex: 1; min-width: 0; }
.chamber-code-row { display: flex; align-items: center; gap: 10rpx; flex-wrap: wrap; }
.chamber-code { font-size: 30rpx; font-weight: 700; color: var(--ink); }
.chamber-empty-title { font-size: 28rpx; font-weight: 700; color: var(--ink); display: block; }
.chamber-tag {
	font-size: 18rpx;
	font-weight: 600;
	padding: 3rpx 12rpx;
	border-radius: 999rpx;
}
.tag-real { color: var(--pine-deep); background: var(--pine-soft); }
.tag-sim { color: var(--amber-deep); background: var(--amber-soft); }
.chamber-sub { font-size: 22rpx; color: var(--muted); margin-top: 6rpx; display: block; line-height: 1.45; }
.chamber-nodes {
	display: flex;
	flex-wrap: wrap;
	gap: 10rpx;
	margin-top: 18rpx;
}
.node-pill {
	font-size: 20rpx;
	color: var(--ink-2);
	background: #f4f2ec;
	padding: 6rpx 16rpx;
	border-radius: 999rpx;
}
.node-pill--hub {
	color: var(--pine-deep);
	background: var(--pine-soft);
	font-weight: 600;
}
.chamber-foot {
	display: flex;
	align-items: center;
	justify-content: space-between;
	margin-top: 18rpx;
	padding-top: 16rpx;
	border-top: 1rpx solid var(--line);
}
.chamber-uid { font-size: 21rpx; color: var(--muted); }
.chamber-unbind {
	font-size: 22rpx;
	font-weight: 600;
	color: var(--clay-deep);
	padding: 6rpx 18rpx;
	border-radius: 999rpx;
	background: var(--clay-soft);
}
.chamber-bind-btn {
	margin-top: 22rpx;
	padding: 22rpx 28rpx;
	font-size: 26rpx;
}

/* 植物档案卡 */
.profile-card { padding: 28rpx 26rpx; }
.profile-top {
	display: flex;
	align-items: flex-start;
	justify-content: space-between;
	gap: 16rpx;
}
.profile-name-row { display: flex; align-items: baseline; gap: 14rpx; }
.profile-name { font-size: 34rpx; font-weight: 700; color: var(--ink); }
.profile-species {
	font-size: 22rpx;
	color: var(--jade-deep);
	background: var(--jade-soft);
	padding: 3rpx 14rpx;
	border-radius: 999rpx;
	font-weight: 600;
}
.profile-days { font-size: 23rpx; color: var(--muted); margin-top: 8rpx; }
.rename-pill {
	display: inline-flex;
	align-items: center;
	gap: 6rpx;
	padding: 10rpx 20rpx;
	border-radius: 999rpx;
	background: rgba(255, 255, 255, 0.9);
	border: 1rpx solid var(--line-jade);
	font-size: 22rpx;
	font-weight: 600;
	color: var(--jade-deep);
	flex-shrink: 0;
}
.stage-bar {
	display: flex;
	align-items: center;
	margin-top: 26rpx;
	padding-top: 22rpx;
	border-top: 1rpx solid var(--line);
}
.stage-step {
	font-size: 22rpx;
	font-weight: 600;
	color: var(--muted);
	padding: 6rpx 18rpx;
	border-radius: 999rpx;
	background: #f2f1ec;
}
.stage-step.reached { color: var(--jade-deep); background: var(--jade-soft); }
.stage-step.current { background: var(--ink); color: #ffffff; }
.stage-line { flex: 1; height: 4rpx; background: #eae8e0; margin: 0 8rpx; border-radius: 4rpx; }
.stage-line.filled { background: var(--ink); }

/* 守护规则 & 偏好卡片 */
.group-card { padding: 8rpx 26rpx; }
.guard-intro {
	display: flex;
	align-items: flex-start;
	gap: 16rpx;
	padding: 20rpx 0 22rpx;
	border-bottom: 1rpx solid var(--line);
}
.guard-shield {
	width: 52rpx;
	height: 52rpx;
	border-radius: 16rpx;
	background: var(--jade-soft);
	display: flex;
	align-items: center;
	justify-content: center;
	flex-shrink: 0;
}
.guard-desc { font-size: 22rpx; color: var(--ink-2); line-height: 1.55; }
.rule-row {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 14rpx;
	padding: 22rpx 0;
	border-bottom: 1rpx solid var(--line);
}
.rule-row:last-child { border-bottom: none; }
.row-press { opacity: 0.72; }
.rule-left { flex: 1; display: flex; flex-direction: column; gap: 4rpx; min-width: 0; }
.rule-name { font-size: 26rpx; font-weight: 600; color: var(--ink); }
.rule-hint { font-size: 21rpx; color: var(--muted); }
.rule-right { display: flex; align-items: center; gap: 8rpx; flex-shrink: 0; }
.rule-val {
	font-size: 24rpx;
	font-weight: 700;
	color: var(--ink);
	background: #f2f1ec;
	padding: 6rpx 18rpx;
	border-radius: 999rpx;
}
.rule-val.is-custom {
	color: var(--cobalt-deep);
	background: var(--cobalt-soft);
}

.pref-row {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 20rpx;
	padding: 22rpx 0;
	border-bottom: 1rpx solid var(--line);
}
.pref-row:last-child { border-bottom: none; }
.pref-left { flex: 1; }
.pref-title { font-size: 26rpx; font-weight: 600; color: var(--ink); display: block; }
.pref-sub { font-size: 21rpx; color: var(--muted); margin-top: 4rpx; display: block; }

/* 低调极客实验室入口 */
.lab-entry { display: flex; align-items: center; gap: 18rpx; padding: 24rpx; }
.lab-ico {
	width: 60rpx;
	height: 60rpx;
	border-radius: 18rpx;
	background: rgba(75, 100, 86, 0.1);
	display: flex;
	align-items: center;
	justify-content: center;
	flex-shrink: 0;
}
.lab-body { flex: 1; min-width: 0; }
.lab-title { font-size: 27rpx; font-weight: 600; color: var(--ink); }
.lab-sub { font-size: 21rpx; color: var(--muted); margin-top: 4rpx; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.footer { text-align: center; font-size: 21rpx; color: var(--faint); margin: 36rpx 0 12rpx; letter-spacing: 2rpx; }

/* 通用底部抽屉 */
.sheet-mask {
	position: fixed;
	top: 0;
	right: 0;
	bottom: 0;
	left: 0;
	z-index: 120;
	background: rgba(14, 34, 24, 0.3);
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
	max-height: 86vh;
	overflow-y: auto;
	border-radius: 40rpx;
	padding: 20rpx 32rpx 32rpx;
	box-sizing: border-box;
}
.sheet-handle {
	width: 72rpx;
	height: 8rpx;
	border-radius: 999rpx;
	background: rgba(20, 48, 34, 0.15);
	margin: 0 auto 20rpx;
}
.sheet-title { font-size: 32rpx; font-weight: 700; color: var(--ink); text-align: center; }
.sheet-desc { font-size: 22rpx; color: var(--muted); text-align: center; margin-top: 8rpx; line-height: 1.5; }

/* NFC 绑定卡 */
.nfc-card {
	display: flex;
	align-items: center;
	gap: 18rpx;
	margin-top: 20rpx;
	padding: 22rpx 24rpx;
	border-radius: 26rpx;
	background: linear-gradient(135deg, #256f4a 0%, #174930 100%);
	color: #ffffff;
	box-shadow: 0 12rpx 28rpx rgba(25, 92, 58, 0.24);
}
.nfc-card.is-scanning {
	background: linear-gradient(135deg, #0a66d6 0%, #084da3 100%);
	box-shadow: 0 12rpx 28rpx rgba(10, 102, 214, 0.28);
}
.nfc-wave-ico {
	width: 68rpx;
	height: 68rpx;
	border-radius: 50%;
	background: rgba(255, 255, 255, 0.18);
	display: flex;
	align-items: center;
	justify-content: center;
	flex-shrink: 0;
}
.nfc-body { flex: 1; min-width: 0; }
.nfc-title { font-size: 26rpx; font-weight: 700; color: #ffffff; display: block; }
.nfc-sub { font-size: 20rpx; color: rgba(255, 255, 255, 0.84); margin-top: 4rpx; display: block; line-height: 1.4; }
.bind-quick-row { display: flex; gap: 10rpx; margin-top: 16rpx; }
.quick-act {
	flex: 1;
	display: flex;
	align-items: center;
	justify-content: center;
	gap: 6rpx;
	padding: 14rpx 8rpx;
	border-radius: 18rpx;
	background: #f4f2ec;
	font-size: 21rpx;
	font-weight: 600;
	color: var(--ink);
}

/* 表单 */
.form-item { margin-top: 18rpx; }
.form-row-2 { display: flex; gap: 14rpx; }
.form-col { flex: 1; }
.form-label { font-size: 21rpx; color: var(--muted); display: block; margin-bottom: 8rpx; }
.form-input {
	width: 100%;
	height: 78rpx;
	padding: 0 22rpx;
	box-sizing: border-box;
	border-radius: 20rpx;
	background: #f4f2ec;
	border: 1rpx solid var(--line);
	font-size: 26rpx;
	color: var(--ink);
}

/* 规则步进微调器 */
.stepper-box {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 16rpx;
	margin-top: 26rpx;
	padding: 20rpx 18rpx;
	border-radius: 26rpx;
	background: #f6f4ef;
}
.step-btn {
	width: 78rpx;
	height: 78rpx;
	border-radius: 50%;
	background: #ffffff;
	border: 1rpx solid var(--line-strong);
	display: flex;
	align-items: center;
	justify-content: center;
	font-size: 40rpx;
	font-weight: 600;
	color: var(--ink);
	flex-shrink: 0;
}
.step-btn.is-disabled { opacity: 0.34; }
.step-readout { flex: 1; text-align: center; }
.step-val { font-size: 44rpx; font-weight: 700; color: var(--ink); display: block; }
.step-range { font-size: 20rpx; color: var(--muted); margin-top: 4rpx; display: block; }
.preset-row {
	display: flex;
	justify-content: center;
	flex-wrap: wrap;
	gap: 12rpx;
	margin-top: 18rpx;
}
.preset-pill {
	padding: 10rpx 24rpx;
	border-radius: 999rpx;
	background: #f2f1ec;
	font-size: 23rpx;
	font-weight: 600;
	color: var(--ink-2);
}
.preset-pill.active {
	background: var(--ink);
	color: #ffffff;
}

.sheet-actions { display: flex; gap: 16rpx; margin-top: 28rpx; }
.sheet-actions .btn { flex: 1; padding: 22rpx; }
</style>
