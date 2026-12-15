<template>
	<view class="dewy-canvas advisor-page" :class="{ 'reduce-motion': reduceMotion }">
		<view class="content">
			<!-- 顾问欢迎与模型来源 -->
			<view class="hero-card glass-card">
				<view class="hero-top">
					<view class="hero-ico">
						<ui-icon name="sparkles" :size="36" color="#171918" />
					</view>
					<view class="hero-meta">
						<text class="hero-title">{{ plant.name }}的专属园艺顾问</text>
						<text class="hero-note">{{ loadingAdvice ? '正在结合最新环境与天气刷新建议…' : report.sourceNote }}</text>
					</view>
					<view class="hero-refresh" hover-class="btn-press" @click="refreshAdvice(true)">
						<ui-icon name="refresh" :size="26" color="#171918" />
					</view>
				</view>
				<view class="hero-whisper">{{ report.whisper }}</view>
			</view>

			<!-- 三维度诊断建议 -->
			<view class="section-title">今日照料建议</view>
			<view v-for="card in report.cards" :key="card.key" class="insight-card glass-card">
				<view class="insight-head">
					<view class="insight-ico" :class="'ico-' + card.tone">
						<ui-icon :name="card.icon" :size="28" :color="toneColor(card.tone)" />
					</view>
					<text class="insight-title">{{ card.title }}</text>
					<text class="insight-badge" :class="'badge-' + card.tone">{{ card.badge }}</text>
				</view>
				<view class="insight-summary">{{ card.summary }}</view>
				<view class="insight-action">{{ card.action }}</view>
			</view>

			<!-- 快捷提问与多轮对话 -->
			<view class="section-title">顺口问一句</view>
			<view class="chips">
				<view
					v-for="q in quickQuestions"
					:key="q"
					class="chip glass-card"
					hover-class="btn-press"
					@click="ask(q)"
				>
					<text>{{ q }}</text>
				</view>
			</view>

			<view class="chat-list">
				<view
					v-for="msg in messages"
					:key="msg.id"
					class="chat-row"
					:class="msg.role === 'user' ? 'is-user' : 'is-ai'"
				>
					<view class="chat-bubble" :class="msg.role === 'user' ? 'bubble-user' : 'bubble-ai glass-card'">
						<text class="chat-text">{{ msg.text }}</text>
						<text v-if="msg.tag" class="chat-tag">{{ msg.tag }}</text>
					</view>
				</view>
				<view v-if="sending" class="chat-row is-ai">
					<view class="chat-bubble bubble-ai glass-card">
						<text class="chat-text">正在组织建议…</text>
					</view>
				</view>
			</view>
		</view>

		<!-- 底部提问栏 -->
		<view class="composer-shell">
			<view class="composer glass-card glass-card--strong">
				<input
					v-model="inputText"
					class="composer-input"
					confirm-type="send"
					placeholder="问问光线、浇水或绿萝养护技巧…"
					@confirm="submitInput"
				/>
				<view class="composer-send" hover-class="btn-press" @click="submitInput">
					<ui-icon name="send" :size="28" color="#ffffff" />
				</view>
			</view>
		</view>
	</view>
</template>

<script>
import * as mock from '@/utils/mock.js'
import * as motion from '@/utils/motion.js'
import * as profile from '@/utils/profile.js'
import * as haptics from '@/utils/haptics.js'
import * as advisor from '@/utils/advisor.js'
import { emptyLiveSensor } from '@/api/live.js'
import { fetchAiAdviceService, sendAiChatService } from '@/api/services.js'

import UiIcon from '@/components/ui-icon/ui-icon.vue'

export default {
	name: 'advisor-page',
	components: { UiIcon },
	data() {
		const sensor = emptyLiveSensor()
		return {
			plant: profile.DEFAULT_PROFILE,
			sensor,
			weather: null,
			isReal: true,
			reduceMotion: false,
			loadingAdvice: false,
			sending: false,
			report: advisor.buildAdvisorReport(sensor, profile.DEFAULT_PROFILE.name, true),
			quickQuestions: advisor.QUICK_QUESTIONS,
			messages: [],
			inputText: ''
		}
	},
	onShow() {
		motion.sync(this)
		this.plant = profile.getProfile()
		if (!this.messages.length) {
			this.messages.push({
				id: 'welcome',
				role: 'ai',
				text: `你好呀！我已经读取了${this.plant.name}最新的环境状态，有什么关于光照、浇水或养护的小问题都可以直接问我。`
			})
		}
		this.refreshAdvice(false)
	},
	methods: {
		syncObservation() {
			this.isReal = profile.getConnectionPrefs().dataMode === 'real'
			const cached = uni.getStorageSync('sproutsync_active_snapshot')
			const sameMode = cached?.isReal === this.isReal
			this.weather = sameMode ? (cached.weather || null) : null
			if (this.isReal) {
				this.sensor = sameMode && cached.sensor && cached.expiresAt > Date.now() ? cached.sensor : emptyLiveSensor()
			} else {
				this.sensor = sameMode && cached.sensor ? cached.sensor : mock.getSnapshot().sensor
			}
		},
		toneColor(tone) {
			if (tone === 'amber') return '#d97706'
			if (tone === 'sky') return '#0a66d6'
			if (tone === 'peach') return '#c85a32'
			return '#256f4a'
		},
		async refreshAdvice(showToast) {
			if (this.loadingAdvice) return
			this.syncObservation()
			this.loadingAdvice = true
			try {
				this.report = await fetchAiAdviceService({
					sensor: this.sensor,
					plant: this.plant,
					weather: this.weather,
					isReal: this.isReal
				})
				if (showToast) {
					uni.showToast({
						title: this.report.degraded ? '已刷新规则建议' : '已生成最新 AI 建议',
						icon: 'none'
					})
				}
			} finally {
				this.loadingAdvice = false
			}
		},
		scrollBottom() {
			this.$nextTick(() => {
				if (typeof uni.pageScrollTo === 'function') {
					uni.pageScrollTo({ scrollTop: 99999, duration: 260 })
				}
			})
		},
		async ask(question) {
			const q = String(question || '').trim()
			if (!q || this.sending) return
			this.syncObservation()
			haptics.tapLight()
			const now = Date.now()
			this.messages.push({ id: 'u-' + now, role: 'user', text: q })
			this.sending = true
			this.scrollBottom()
			try {
				const history = this.messages.slice(-6).map((m) => ({
					role: m.role === 'user' ? 'user' : 'assistant',
					content: m.text
				}))
				const res = await sendAiChatService({
					question: q,
					history,
					sensor: this.sensor,
					plant: this.plant,
					weather: this.weather,
					isReal: this.isReal
				})
				this.messages.push({
					id: 'a-' + Date.now(),
					role: 'ai',
					text: res.reply,
					tag: res.degraded ? '本地规则' : res.model
				})
			} finally {
				this.sending = false
				this.scrollBottom()
			}
		},
		submitInput() {
			if (!this.inputText.trim()) return
			const q = this.inputText
			this.inputText = ''
			this.ask(q)
		}
	}
}
</script>

<style scoped>
.advisor-page { padding-bottom: calc(192rpx + env(safe-area-inset-bottom)); }
.content { position: relative; z-index: 4; padding: 24rpx 30rpx 0; }

.hero-card { padding: 28rpx; background: #ffffff; }
.hero-top { display: flex; align-items: center; gap: 16rpx; }
.hero-ico {
	width: 72rpx;
	height: 72rpx;
	border-radius: 22rpx;
	background: #f4f2ec;
	display: flex;
	align-items: center;
	justify-content: center;
	flex-shrink: 0;
}
.hero-meta { flex: 1; display: flex; flex-direction: column; gap: 4rpx; min-width: 0; }
.hero-title { font-size: 30rpx; font-weight: 700; color: var(--ink); }
.hero-note { font-size: 20rpx; color: var(--muted); }
.hero-refresh {
	width: 60rpx;
	height: 60rpx;
	border-radius: 50%;
	background: #f4f2ec;
	display: flex;
	align-items: center;
	justify-content: center;
	flex-shrink: 0;
}
.hero-whisper {
	margin-top: 20rpx;
	padding-top: 18rpx;
	border-top: 1rpx solid var(--line);
	font-size: 26rpx;
	color: var(--ink);
	line-height: 1.6;
}

.section-title { font-size: 26rpx; font-weight: 700; color: var(--ink); margin: 30rpx 4rpx 14rpx; }

.insight-card { padding: 24rpx 26rpx; margin-bottom: 16rpx; }
.insight-head { display: flex; align-items: center; gap: 12rpx; }
.insight-ico {
	width: 48rpx;
	height: 48rpx;
	border-radius: 14rpx;
	display: flex;
	align-items: center;
	justify-content: center;
	flex-shrink: 0;
}
.ico-mint { background: var(--pine-soft); }
.ico-amber { background: var(--amber-soft); }
.ico-sky { background: var(--cobalt-soft); }
.ico-peach { background: var(--clay-soft); }

.insight-title { font-size: 27rpx; font-weight: 700; color: var(--ink); flex: 1; }
.insight-badge { font-size: 19rpx; font-weight: 600; padding: 4rpx 14rpx; border-radius: 999rpx; }
.badge-mint { color: var(--pine-deep); background: var(--pine-soft); }
.badge-amber { color: var(--amber-deep); background: var(--amber-soft); }
.badge-sky { color: var(--cobalt-deep); background: var(--cobalt-soft); }
.badge-peach { color: var(--clay-deep); background: var(--clay-soft); }

.insight-summary { font-size: 25rpx; color: var(--ink-2); line-height: 1.55; margin-top: 14rpx; }
.insight-action {
	font-size: 22rpx;
	color: var(--ink);
	margin-top: 12rpx;
	padding: 12rpx 16rpx;
	border-radius: 14rpx;
	background: #f6f5f0;
	line-height: 1.5;
}

.chips { display: flex; flex-wrap: wrap; gap: 12rpx; }
.chip { padding: 14rpx 22rpx; border-radius: 999rpx; font-size: 23rpx; font-weight: 500; color: var(--ink); }

.chat-list { margin-top: 22rpx; display: flex; flex-direction: column; gap: 16rpx; }
.chat-row { display: flex; }
.chat-row.is-user { justify-content: flex-end; }
.chat-row.is-ai { justify-content: flex-start; }

.chat-bubble { max-width: 84%; padding: 20rpx 24rpx; border-radius: 26rpx; line-height: 1.55; }
.bubble-user { background: var(--ink); color: #ffffff; border-bottom-right-radius: 8rpx; }
.bubble-ai { color: var(--ink); border-bottom-left-radius: 8rpx; }
.chat-text { font-size: 25rpx; white-space: pre-line; display: block; }
.chat-tag { font-size: 18rpx; color: var(--muted); margin-top: 8rpx; display: block; }

.composer-shell {
	position: fixed;
	left: 0;
	right: 0;
	bottom: 0;
	z-index: 40;
	padding: 12rpx 28rpx calc(20rpx + env(safe-area-inset-bottom));
	background: linear-gradient(180deg, rgba(244, 242, 236, 0) 0%, rgba(244, 242, 236, 0.96) 40%);
}
.composer {
	display: flex;
	align-items: center;
	gap: 14rpx;
	padding: 10rpx 12rpx 10rpx 24rpx;
	border-radius: 999rpx;
}
.composer-input { flex: 1; height: 68rpx; font-size: 26rpx; color: var(--ink); }
.composer-send {
	width: 68rpx;
	height: 68rpx;
	border-radius: 50%;
	background: var(--ink);
	display: flex;
	align-items: center;
	justify-content: center;
	flex-shrink: 0;
}
</style>
