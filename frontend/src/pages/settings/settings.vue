<template>
	<view class="dewy-canvas tab-page-pad" :class="{ 'reduce-motion': reduceMotion }">
		<view class="ambient-orb ambient-orb--sun orb-1"></view>
		<view class="ambient-orb ambient-orb--jade orb-2"></view>

		<top-bar>
			<view class="nav-title-col">
				<text class="nav-eyebrow">PROFILE &amp; CARE</text>
				<text class="nav-title">我的</text>
			</view>
		</top-bar>

		<view class="content">
			<!-- 账号与登录授权卡 -->
			<view class="account-card glass-card" hover-class="btn-press" @click="onAccountTap">
				<view class="avatar" :class="{ 'avatar--on': account.signedIn }">
					<ui-icon
						:name="account.signedIn ? 'sprout' : 'user'"
						:size="40"
						:color="account.signedIn ? '#ffffff' : '#171918'"
					/>
				</view>
				<view class="account-info">
					<view class="account-name">
						{{ account.signedIn ? account.nickname : '微信授权登录' }}
					</view>
					<view class="account-sub">
						{{ account.signedIn ? '本地档案已启用 · 云端账号同步预留中' : '登录后可绑定养成舱并同步成长记录' }}
					</view>
				</view>
				<view class="account-btn">
					<text>{{ account.signedIn ? '退出' : '登录' }}</text>
				</view>
			</view>

			<!-- 我的植物档案（支持自定义改名） -->
			<view class="section-label">我的植物档案</view>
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

			<!-- 养护安全守护（通俗易懂，不再出现 3000ms/60000ms） -->
			<view class="section-label">养成舱自动守护规则</view>
			<view class="group-card glass-card">
				<view class="guard-intro">
					<view class="guard-shield">
						<ui-icon name="shield" :size="30" color="#1f9d62" />
					</view>
					<text class="guard-desc">浇水上限、冷却保护与开盖停泵均由硬件在本地独立守护，不用担心手机误触或断网导致过浇。</text>
				</view>

				<view v-for="row in rules" :key="row.key" class="rule-row">
					<view class="rule-left">
						<text class="rule-name">{{ row.label }}</text>
						<text class="rule-hint">{{ row.hint }}</text>
					</view>
					<text class="rule-val num-tabular">{{ row.value }}</text>
				</view>
			</view>

			<!-- 使用偏好 -->
			<view class="section-label">体验偏好</view>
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

			<!-- 极客 / 开发者低调入口 -->
			<view class="section-label">高级选项</view>
			<view class="lab-entry glass-card" hover-class="btn-press" @click="goLab">
				<view class="lab-ico">
					<ui-icon name="cpu" :size="32" color="#4b6456" />
				</view>
				<view class="lab-body">
					<view class="lab-title">设备状态与实验室</view>
					<view class="lab-sub">
						{{ connectionSummary }}
					</view>
				</view>
				<ui-icon name="chevron" :size="28" color="#8ea397" />
			</view>

			<view class="footer">SproutSync · 晨露植物志</view>
		</view>

		<!-- 修改植物名字弹层 -->
		<view v-if="showRename" class="sheet-mask" @click="closeRename">
			<view class="sheet-panel glass-card glass-card--strong" @click.stop>
				<view class="sheet-handle"></view>
				<view class="sheet-title">给植物起个喜欢的名字</view>
				<view class="form-item">
					<text class="form-label">植物昵称</text>
					<input
						v-model="draftName"
						class="form-input"
						maxlength="8"
						placeholder="例如：沐芽、青柠、小绿"
					/>
				</view>
				<view class="form-item">
					<text class="form-label">品种备注</text>
					<input
						v-model="draftSpecies"
						class="form-input"
						maxlength="12"
						placeholder="例如：桌面绿萝"
					/>
				</view>
				<view class="sheet-actions">
					<view class="btn btn--ghost" @click="closeRename">取消</view>
					<view class="btn btn--primary" @click="saveRename">保存</view>
				</view>
			</view>
		</view>

		<floating-dock active="mine" :plant-name="plant.name" />
	</view>
</template>

<script>
import * as motion from '@/utils/motion.js'
import * as profile from '@/utils/profile.js'
import * as haptics from '@/utils/haptics.js'
import * as state from '@/utils/state.js'

import TopBar from '@/components/top-bar/top-bar.vue'
import FloatingDock from '@/components/floating-dock/floating-dock.vue'
import UiIcon from '@/components/ui-icon/ui-icon.vue'

const CARE_RULES = [
	{ key: 'luxMin', label: '柔和补光参考线', hint: '低于此光照时建议补光', value: '2000 lx' },
	{ key: 'soilDry', label: '土壤偏干提醒线', hint: '低于此湿度提示补水', value: '30 %' },
	{ key: 'waterLimit', label: '单次浇水安全上限', hint: '硬件本地强制限时停泵', value: '3 秒' },
	{ key: 'cooldown', label: '浇水保护间隔', hint: '防止短时间重复浇水', value: '1 分钟' }
]

export default {
	name: 'settings-page',
	components: { TopBar, FloatingDock, UiIcon },
	data() {
		return {
			plant: profile.DEFAULT_PROFILE,
			account: profile.getAccount(),
			rules: CARE_RULES,
			stage: 'grow',
			stageLabel: '成长',
			hapticsOn: true,
			reduceMotion: false,
			dataMode: 'demo',
			baseUrl: 'http://127.0.0.1:3000',
			showRename: false,
			draftName: '',
			draftSpecies: ''
		}
	},
	computed: {
		connectionSummary() {
			return this.dataMode === 'real'
				? `当前：实时连线 (${this.baseUrl})`
				: '当前：演示预览 · 点此连接实机或切换模拟场景'
		}
	},
	onShow() {
		const app = typeof getApp === 'function' ? getApp() : null
		if (!(app && app.globalData && app.globalData._tabHidden) && typeof uni.hideTabBar === 'function') {
			uni.hideTabBar({
				animation: false,
				success: () => {
					if (app && app.globalData) app.globalData._tabHidden = true
				},
				fail: () => {}
			})
		}
		this.syncPage()
	},
	methods: {
		syncPage() {
			motion.sync(this)
			this.plant = profile.getProfile()
			this.account = profile.getAccount()
			this.hapticsOn = haptics.isEnabled()
			const prefs = profile.getConnectionPrefs()
			this.dataMode = prefs.dataMode || 'demo'
			this.baseUrl = prefs.baseUrl || 'http://127.0.0.1:3000'
			const stageOverride = uni.getStorageSync('sproutsync_stage')
			this.stage = stageOverride || state.deriveStage(this.plant.daysTogether)
			this.stageLabel = state.STAGE_LABELS[this.stage] || '成长'
		},
		onAccountTap() {
			haptics.tapLight()
			if (this.account.signedIn) {
				uni.showModal({
					title: '退出登录',
					content: '退出后仍保留本机植物档案，是否继续？',
					success: (res) => {
						if (res.confirm) {
							this.account = profile.saveAccount({
								signedIn: false,
								nickname: '微信园艺师',
								bio: '登录后可绑定养成舱并同步成长记录'
							})
						}
					}
				})
				return
			}
			this.account = profile.saveAccount({
				signedIn: true,
				nickname: '微信园艺师',
				bio: '本地档案已启用 · 云端账号同步预留中'
			})
			uni.showToast({ title: '已完成本地登录预览', icon: 'none' })
		},
		openRename() {
			haptics.tapLight()
			this.draftName = this.plant.name
			this.draftSpecies = this.plant.species
			this.showRename = true
		},
		closeRename() {
			this.showRename = false
		},
		saveRename() {
			haptics.tapMedium()
			this.plant = profile.saveProfile({
				name: this.draftName || '沐芽',
				species: (this.draftSpecies || '').trim() || '桌面绿萝'
			})
			this.showRename = false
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
	gap: 22rpx;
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
.account-name { font-size: 32rpx; font-weight: 700; color: var(--ink); }
.account-sub { font-size: 22rpx; color: var(--muted); margin-top: 6rpx; line-height: 1.4; }
.account-btn {
	font-size: 22rpx;
	font-weight: 600;
	color: var(--ink);
	background: #f0efe9;
	padding: 10rpx 22rpx;
	border-radius: 999rpx;
	flex-shrink: 0;
}

.section-label {
	font-size: 24rpx;
	font-weight: 600;
	color: var(--muted);
	margin: 34rpx 8rpx 14rpx;
	letter-spacing: 1rpx;
}

/* 植物档案卡 */
.profile-card {
	padding: 28rpx 26rpx;
}
.profile-top {
	display: flex;
	align-items: flex-start;
	justify-content: space-between;
	gap: 16rpx;
}
.profile-name-row {
	display: flex;
	align-items: baseline;
	gap: 14rpx;
}
.profile-name {
	font-size: 34rpx;
	font-weight: 700;
	color: var(--ink);
}
.profile-species {
	font-size: 22rpx;
	color: var(--jade-deep);
	background: var(--jade-soft);
	padding: 3rpx 14rpx;
	border-radius: 999rpx;
	font-weight: 600;
}
.profile-days {
	font-size: 23rpx;
	color: var(--muted);
	margin-top: 8rpx;
}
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
	font-size: 21rpx;
	font-weight: 600;
	color: var(--faint);
	padding: 6rpx 18rpx;
	border-radius: 999rpx;
	background: rgba(122, 146, 132, 0.12);
}
.stage-step.reached {
	color: var(--jade-deep);
	background: var(--jade-soft);
}
.stage-step.current {
	color: #ffffff;
	background: var(--ink);
	box-shadow: 0 6rpx 14rpx rgba(23, 25, 24, 0.18);
}
.stage-line {
	flex: 1;
	height: 4rpx;
	background: rgba(122, 146, 132, 0.18);
	margin: 0 10rpx;
	border-radius: 999rpx;
}
.stage-line.filled {
	background: linear-gradient(90deg, var(--jade-bright), var(--jade));
}

/* 分组卡片 */
.group-card {
	padding: 8rpx 26rpx;
}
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
.guard-desc {
	font-size: 23rpx;
	color: var(--ink-2);
	line-height: 1.55;
}
.rule-row {
	display: flex;
	align-items: center;
	justify-content: space-between;
	padding: 22rpx 0;
	border-bottom: 1rpx solid var(--line);
}
.rule-row:last-child { border-bottom: none; }
.rule-left { display: flex; flex-direction: column; gap: 4rpx; }
.rule-name { font-size: 26rpx; font-weight: 600; color: var(--ink); }
.rule-hint { font-size: 21rpx; color: var(--muted); }
.rule-val {
	font-size: 25rpx;
	font-weight: 700;
	color: var(--ink);
	background: #f2f1ec;
	padding: 6rpx 18rpx;
	border-radius: 999rpx;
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
.lab-entry {
	display: flex;
	align-items: center;
	gap: 18rpx;
	padding: 24rpx 24rpx;
}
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
.lab-title { font-size: 26rpx; font-weight: 600; color: var(--ink); }
.lab-sub {
	font-size: 21rpx;
	color: var(--muted);
	margin-top: 4rpx;
	white-space: nowrap;
	overflow: hidden;
	text-overflow: ellipsis;
}

.footer {
	text-align: center;
	font-size: 21rpx;
	color: var(--faint);
	margin-top: 42rpx;
}

/* 改名抽屉 */
.sheet-mask {
	position: fixed;
	top: 0;
	right: 0;
	bottom: 0;
	left: 0;
	z-index: 120;
	background: rgba(20, 42, 30, 0.34);
	backdrop-filter: blur(6px);
	-webkit-backdrop-filter: blur(6px);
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
	padding: 22rpx 34rpx 34rpx;
	box-sizing: border-box;
}
.sheet-handle {
	width: 72rpx;
	height: 8rpx;
	border-radius: 999rpx;
	background: rgba(24, 62, 42, 0.14);
	margin: 0 auto 24rpx;
}
.sheet-title {
	font-size: 32rpx;
	font-weight: 700;
	color: var(--ink);
	text-align: center;
	margin-bottom: 24rpx;
}
.form-item { margin-bottom: 20rpx; }
.form-label { font-size: 23rpx; font-weight: 600; color: var(--ink-2); display: block; margin-bottom: 10rpx; }
.form-input {
	width: 100%;
	height: 84rpx;
	padding: 0 24rpx;
	box-sizing: border-box;
	border-radius: 20rpx;
	background: rgba(240, 247, 242, 0.9);
	border: 1rpx solid var(--line-jade);
	font-size: 28rpx;
	color: var(--ink);
}
.sheet-actions { display: flex; gap: 18rpx; margin-top: 28rpx; }
.sheet-actions .btn { flex: 1; padding: 22rpx; }
</style>
