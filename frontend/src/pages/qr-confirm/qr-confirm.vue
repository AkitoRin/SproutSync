<template>
	<view class="dewy-canvas confirm-page">
		<view class="ambient-orb ambient-orb--sun orb-1"></view>
		<view class="ambient-orb ambient-orb--pine orb-2"></view>

		<view class="card-shell">
			<view class="confirm-card glass-card glass-card--strong">
				<view class="brand-badge">
					<ui-icon name="sprout-color" :size="58" />
				</view>

				<text class="title">授权登录网页控制台</text>
				<text class="subtitle">
					{{ statusSubtitle }}
				</text>

				<!-- 4 位防钓鱼人工比对短码 -->
				<view v-if="confirmCode" class="code-box">
					<text class="code-label">请核对电脑网页显示的确认码</text>
					<text class="code-val mono">{{ confirmCode }}</text>
				</view>

				<!-- 账号身份提示 -->
				<view v-if="user" class="user-strip">
					<view class="user-dot"></view>
					<text class="user-text">
						将以「{{ user.nickname }}」的身份同步登录桌面控制台
					</text>
				</view>

				<!-- 未绑定板 B 提醒（仍允许授权登录，网页将引导绑定） -->
				<view v-if="user && !chamber && phase === 'ready'" class="bind-note">
					<text class="bind-note-text">
						提示：你尚未绑定控制板 B，授权后请先在小程序内完成 NFC/设备码绑定，桌面控制台将自动解锁。
					</text>
				</view>

				<!-- 状态 A：未登录（新用户微信扫码直达，一键自动注册并登录） -->
				<view v-if="phase === 'need_auth'" class="actions">
					<view class="btn btn--primary" hover-class="btn-press" @click="onWechatAuthAndScan">
						<text>{{ busy ? '正在微信授权…' : '微信一键注册 / 登录并继续' }}</text>
					</view>
				</view>

				<!-- 状态 B：扫码校验中 -->
				<view v-else-if="phase === 'loading'" class="loading-box">
					<view class="spin-ring"></view>
					<text class="loading-text">正在与电脑网页握手校验…</text>
				</view>

				<!-- 状态 C：待确认 -->
				<view v-else-if="phase === 'ready'" class="actions">
					<view class="btn btn--primary" hover-class="btn-press" @click="onConfirm">
						<text>{{ busy ? '授权确认中…' : '确认登录网页控制台' }}</text>
					</view>
					<view class="btn btn--ghost" hover-class="btn-press" @click="onReject">
						<text>取消本次登录</text>
					</view>
				</view>

				<!-- 状态 D：已确认 / 已取消 / 失效 -->
				<view v-else class="actions">
					<view v-if="phase === 'confirmed' && !chamber" class="btn btn--primary" hover-class="btn-press" @click="goBindOnMine">
						<text>去绑定控制板 B 解锁控制台</text>
					</view>
					<view class="btn" :class="phase === 'confirmed' && !chamber ? 'btn--ghost' : 'btn--primary'" hover-class="btn-press" @click="goHome">
						<text>返回沐芽主页</text>
					</view>
				</view>
			</view>
		</view>
	</view>
</template>

<script>
import UiIcon from '@/components/ui-icon/ui-icon.vue'
import * as haptics from '@/utils/haptics.js'
import {
	getAuthToken,
	getCachedUser,
	getCachedChamber,
	syncSessionFromServer,
	loginWechatAccount,
	parseWebLoginTicket,
	scanWebQr,
	confirmWebQr,
	rejectWebQr
} from '@/api/account.js'

export default {
	name: 'qr-confirm-page',
	components: { UiIcon },
	data() {
		return {
			ticket: '',
			confirmCode: '',
			phase: 'loading', // 'loading' | 'need_auth' | 'ready' | 'confirmed' | 'rejected' | 'error'
			errorText: '',
			busy: false,
			user: getCachedUser(),
			chamber: getCachedChamber()
		}
	},
	computed: {
		statusSubtitle() {
			if (this.phase === 'need_auth') return '首次使用请先通过微信授权完成账号创建，授权后即可一键登录桌面控制台'
			if (this.phase === 'loading') return '正在核验桌面端登录二维码的有效性'
			if (this.phase === 'ready') return '确认后，你的桌面浏览器将与当前小程序共享同一账号与养成舱数据'
			if (this.phase === 'confirmed') return '桌面控制台已成功登录，你可以回到电脑查看实时设备与数据'
			if (this.phase === 'rejected') return '已取消本次网页端登录请求'
			return this.errorText || '二维码已过期或无效，请在电脑网页刷新二维码后重试'
		}
	},
	onLoad(query) {
		const raw = (query && (query.scene || query.ticket)) || ''
		const decoded = raw ? decodeURIComponent(String(raw)) : ''
		this.ticket = parseWebLoginTicket(decoded)
		if (!this.ticket) {
			this.phase = 'error'
			this.errorText = '未识别到有效的网页登录票据，请重新扫码'
			return
		}
		this.bootstrap()
	},
	methods: {
		async bootstrap() {
			this.phase = 'loading'
			if (getAuthToken()) {
				try {
					await syncSessionFromServer()
				} catch (e) {}
			}
			this.user = getCachedUser()
			this.chamber = getCachedChamber()

			if (!getAuthToken() || !this.user || this.user.isDemo) {
				this.phase = 'need_auth'
				return
			}
			await this.notifyScan()
		},
		async onWechatAuthAndScan() {
			if (this.busy) return
			this.busy = true
			try {
				await loginWechatAccount()
				this.user = getCachedUser()
				this.chamber = getCachedChamber()
				await this.notifyScan()
			} catch (e) {
				const msg = (e && e.code === 'WECHAT_NOT_CONFIGURED')
					? '后端尚未配置微信 AppSecret，请检查服务端配置'
					: ((e && e.message) || '微信授权失败，请稍后重试')
				uni.showToast({ title: msg, icon: 'none', duration: 2400 })
			} finally {
				this.busy = false
			}
		},
		async notifyScan() {
			this.phase = 'loading'
			try {
				const res = await scanWebQr(this.ticket)
				this.confirmCode = (res && res.confirmCode) || ''
				this.phase = 'ready'
			} catch (e) {
				this.phase = 'error'
				this.errorText = (e && e.message) || '二维码已失效或被其他账号占用'
			}
		},
		async onConfirm() {
			if (this.busy) return
			haptics.tapMedium()
			this.busy = true
			try {
				const res = await confirmWebQr(this.ticket)
				if (res && res.confirmCode) this.confirmCode = res.confirmCode
				this.phase = 'confirmed'
				uni.showToast({ title: '已授权桌面端登录', icon: 'success' })
			} catch (e) {
				this.phase = 'error'
				this.errorText = (e && e.message) || '确认失败，请刷新网页二维码后重扫'
			} finally {
				this.busy = false
			}
		},
		async onReject() {
			if (this.busy) return
			haptics.tapLight()
			this.busy = true
			try {
				await rejectWebQr(this.ticket)
			} catch (e) {} finally {
				this.busy = false
				this.phase = 'rejected'
			}
		},
		goHome() {
			uni.switchTab({ url: '/pages/index/index' })
		},
		goBindOnMine() {
			uni.switchTab({ url: '/pages/settings/settings' })
		}
	}
}
</script>

<style scoped>
.confirm-page {
	min-height: 100vh;
	display: flex;
	align-items: center;
	justify-content: center;
	padding: 40rpx 36rpx;
	box-sizing: border-box;
}
.orb-1 { width: 420rpx; height: 420rpx; top: -100rpx; right: -120rpx; }
.orb-2 { width: 380rpx; height: 380rpx; bottom: -80rpx; left: -100rpx; background: radial-gradient(circle, rgba(164, 214, 184, 0.36) 0%, rgba(164, 214, 184, 0) 70%); }

.card-shell {
	position: relative;
	z-index: 4;
	width: 100%;
	max-width: 640rpx;
}
.confirm-card {
	padding: 48rpx 38rpx 42rpx;
	border-radius: 40rpx;
	text-align: center;
}
.brand-badge {
	width: 112rpx;
	height: 112rpx;
	border-radius: 32rpx;
	margin: 0 auto 24rpx;
	background: #f4f2ec;
	border: 1rpx solid var(--line);
	display: flex;
	align-items: center;
	justify-content: center;
}
.title {
	display: block;
	font-size: 36rpx;
	font-weight: 700;
	color: var(--ink);
}
.subtitle {
	display: block;
	font-size: 24rpx;
	color: var(--muted);
	margin-top: 14rpx;
	line-height: 1.6;
}
.code-box {
	margin-top: 30rpx;
	padding: 22rpx 24rpx;
	border-radius: 24rpx;
	background: #f6f4ef;
	border: 1rpx solid var(--line);
}
.code-label {
	display: block;
	font-size: 21rpx;
	color: var(--muted);
}
.code-val {
	display: block;
	margin-top: 10rpx;
	font-size: 52rpx;
	font-weight: 700;
	letter-spacing: 12rpx;
	color: var(--ink);
}
.user-strip {
	margin-top: 24rpx;
	display: inline-flex;
	align-items: center;
	gap: 10rpx;
	padding: 10rpx 20rpx;
	border-radius: 999rpx;
	background: var(--pine-soft);
}
.user-dot {
	width: 12rpx;
	height: 12rpx;
	border-radius: 50%;
	background: var(--pine);
}
.user-text {
	font-size: 22rpx;
	font-weight: 600;
	color: var(--pine-deep);
}
.bind-note {
	margin-top: 18rpx;
	padding: 16rpx 20rpx;
	border-radius: 20rpx;
	background: var(--amber-soft);
	text-align: left;
}
.bind-note-text {
	font-size: 21rpx;
	color: var(--amber-deep);
	line-height: 1.5;
}
.loading-box {
	margin-top: 36rpx;
	display: flex;
	flex-direction: column;
	align-items: center;
	gap: 16rpx;
}
.spin-ring {
	width: 48rpx;
	height: 48rpx;
	border-radius: 50%;
	border: 4rpx solid rgba(23, 25, 24, 0.14);
	border-top-color: var(--ink);
	animation: qr-spin 750ms linear infinite;
}
@keyframes qr-spin {
	0% { transform: rotate(0deg); }
	100% { transform: rotate(360deg); }
}
.loading-text {
	font-size: 24rpx;
	color: var(--muted);
}
.actions {
	margin-top: 34rpx;
	display: flex;
	flex-direction: column;
	gap: 16rpx;
}
</style>
