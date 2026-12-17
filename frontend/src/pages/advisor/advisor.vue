<template>
	<view class="dewy-canvas advisor-page" :class="{ 'reduce-motion': reduceMotion }">
		<view class="content">
			<!-- 顶部紧凑顾问条：告别长英文模型换行，真实旋转刷新 + 新对话 + 记忆与历史菜单 -->
			<view class="advisor-topbar glass-card">
				<view class="top-brand">
					<view class="top-orb" :class="{ 'is-thinking': sending }">
						<ui-icon name="sparkle-solid" :size="32" color="#256f4a" />
					</view>
					<view class="top-meta">
						<text class="top-title">{{ plant.name }}的园艺顾问</text>
						<text class="top-sub">{{ headerSubText }}</text>
					</view>
				</view>
				<view class="top-actions">
					<view class="hdr-btn" hover-class="btn-press" @click="refreshAdvice(true)">
						<ui-icon name="refresh" :size="24" color="#171918" :spin="loadingAdvice && !reduceMotion" />
					</view>
					<view class="hdr-btn" hover-class="btn-press" @click="startNewConversation">
						<ui-icon name="plus" :size="24" color="#171918" />
					</view>
					<view class="hdr-btn" hover-class="btn-press" @click="openDrawer">
						<ui-icon name="menu" :size="24" color="#171918" />
					</view>
				</view>
			</view>

			<!-- 今日养护摘要卡（对话为中心，首问后自动折叠，随时可手动展开三维诊断） -->
			<view class="summary-card glass-card">
				<view class="summary-head" @click="toggleAdviceExpanded">
					<view class="summary-title-row">
						<view class="summary-badge">
							<ui-icon name="sprout-color" :size="24" />
							<text>今日照料摘要</text>
						</view>
						<text class="summary-toggle">{{ adviceExpanded ? '收起' : '展开详情' }} ⌄</text>
					</view>
					<text class="summary-whisper">{{ report.whisper }}</text>
					<view class="summary-tags">
						<text
							v-for="card in report.cards"
							:key="card.key"
							class="summary-chip"
							:class="'chip-' + card.tone"
						>{{ card.badge }}</text>
					</view>
				</view>

				<view v-if="adviceExpanded" class="summary-details">
					<view v-for="card in report.cards" :key="card.key" class="detail-row">
						<view class="detail-row-head">
							<view class="detail-ico" :class="'ico-' + card.tone">
								<ui-icon :name="card.icon" :size="24" :color="toneColor(card.tone)" />
							</view>
							<text class="detail-title">{{ card.title }}</text>
						</view>
						<text class="detail-text">{{ card.summary }}</text>
						<text class="detail-action">{{ card.action }}</text>
					</view>

					<view v-if="report.actions && report.actions.length" class="action-chips-row">
						<view
							v-for="act in report.actions"
							:key="act.type + act.label"
							class="safe-action-chip"
							hover-class="btn-press"
							@click="handleSafeAction(act)"
						>
							<text>{{ act.label }}</text>
							<ui-icon name="chevron" :size="18" color="#256f4a" />
						</view>
					</view>
				</view>
			</view>

			<!-- 引导提问胶囊（仅会话初始或较少消息时高亮呈现，也可以随时点按） -->
			<view v-if="messages.length <= 2" class="quick-wrap">
				<view class="section-label">试着这样问我</view>
				<view class="chips">
					<view
						v-for="q in dynamicQuickQuestions"
						:key="q"
						class="chip glass-card"
						hover-class="btn-press"
						@click="ask(q)"
					>
						<text>{{ q }}</text>
					</view>
				</view>
			</view>

			<!-- 对话主区域：流畅间距 + GPT/Claude 思考态 + 平滑流式文本 + 真实依据 + 记忆确认 -->
			<view class="chat-list">
				<view
					v-for="msg in messages"
					:key="msg.id"
					class="chat-turn"
					:class="msg.role === 'user' ? 'is-user' : 'is-ai'"
				>
					<view v-if="msg.role === 'user'" class="chat-bubble bubble-user">
						<text class="user-text">{{ msg.text }}</text>
					</view>

					<view v-else class="chat-bubble bubble-ai glass-card">
						<!-- 思考阶段指示动画（直到首段流式文本吐出） -->
						<view v-if="msg.streaming && !msg.text" class="thinking-row">
							<view class="think-orb"></view>
							<text class="think-label">{{ msg.phaseLabel || '正在读取沐芽记录与环境状态…' }}</text>
							<view class="think-dots">
								<view class="t-dot t-dot-1"></view>
								<view class="t-dot t-dot-2"></view>
								<view class="t-dot t-dot-3"></view>
							</view>
						</view>

						<!-- 富文本段落与列表安全渲染（流式逐字打字同步更新） -->
						<view v-else class="ai-blocks">
							<view
								v-for="(blk, bIdx) in msgBlocks(msg)"
								:key="bIdx"
								class="ai-block"
								:class="{ 'ai-li': blk.kind === 'li' }"
							>
								<text v-if="blk.kind === 'li'" class="ai-marker">{{ blk.marker }}</text>
								<view class="ai-line">
									<text
										v-for="(run, rIdx) in blk.runs"
										:key="rIdx"
										class="ai-span"
										:class="{ 'is-bold': run.bold }"
									>{{ run.text }}</text>
									<text
										v-if="msg.streaming && bIdx === msgBlocks(msg).length - 1"
										class="stream-cursor"
									></text>
								</view>
							</view>
						</view>

						<!-- 状态中断提示 -->
						<view v-if="!msg.streaming && msg.finishReason === 'interrupted'" class="msg-interrupted">
							<text>生成已中止或连接中断，已保留已收到的内容</text>
						</view>

						<!-- 本轮真实依据（后端结构化生成，可展开复核数据源与样本数） -->
						<view v-if="msg.evidence && msg.evidence.length && !msg.streaming" class="evidence-wrap">
							<view class="evidence-toggle" @click="toggleEvidence(msg)">
								<view class="ev-left">
									<ui-icon name="sparkle-solid" :size="20" color="#256f4a" />
									<text class="ev-title">本次参考了 {{ msg.evidence.length }} 项真实依据</text>
								</view>
								<text class="ev-arrow">{{ msg.showEvidence ? '收起 ⌃' : '展开 ⌄' }}</text>
							</view>

							<view v-if="msg.showEvidence" class="evidence-list">
								<view v-for="(ev, idx) in msg.evidence" :key="ev.id || idx" class="evidence-item">
									<view class="ev-item-head">
										<text class="ev-item-name">{{ ev.title }}</text>
										<text v-if="ev.source" class="ev-item-src">{{ ev.source === 'SIM' ? '演示' : '实机' }}</text>
									</view>
									<text class="ev-item-desc">{{ formatEvidenceSummary(ev) }}</text>
								</view>
							</view>
						</view>

						<!-- 安全白名单引导动作 -->
						<view v-if="msg.actions && msg.actions.length && !msg.streaming" class="action-chips-row">
							<view
								v-for="act in msg.actions"
								:key="act.type + act.label"
								class="safe-action-chip"
								hover-class="btn-press"
								@click="handleSafeAction(act)"
							>
								<text>{{ act.label }}</text>
								<ui-icon name="chevron" :size="18" color="#256f4a" />
							</view>
						</view>

						<!-- 待用户确认的长期记忆卡片 -->
						<view
							v-for="cand in (msg.memoryCandidates || [])"
							:key="cand.id"
							class="mem-confirm-card"
						>
							<view class="mem-confirm-head">
								<ui-icon name="sprout-color" :size="24" />
								<text class="mem-confirm-title">要让我记住这个习惯或情况吗？</text>
							</view>
							<text class="mem-confirm-body">{{ cand.content }}</text>
							<view v-if="!cand.resolved" class="mem-confirm-actions">
								<view class="mem-btn mem-btn--ghost" hover-class="btn-press" @click="decideMemory(cand, 'disabled')">不用了</view>
								<view class="mem-btn mem-btn--primary" hover-class="btn-press" @click="decideMemory(cand, 'active')">记住</view>
							</view>
							<text v-else class="mem-resolved-tip">
								{{ cand.resolved === 'active' ? '✓ 已写入长期养护记忆' : '已跳过，未记录' }}
							</text>
						</view>

						<!-- 克制底部来源标签（不在气泡中刷长英文模型串） -->
						<view v-if="!msg.streaming && msg.sourceNote" class="msg-foot">
							<text class="msg-foot-text">{{ msg.sourceNote }}</text>
						</view>
					</view>
				</view>

				<view id="chat-bottom-anchor" class="chat-bottom-anchor"></view>
			</view>
		</view>

		<!-- 底部悬浮自适应输入框（流式生成时右侧切换为「停止生成」按钮） -->
		<view class="composer-shell">
			<view class="composer glass-card glass-card--strong">
				<textarea
					v-model="inputText"
					class="composer-textarea"
					:auto-height="true"
					:maxlength="500"
					:show-confirm-bar="false"
					confirm-type="send"
					:cursor-spacing="18"
					placeholder="问问趋势、浇水历史或养护习惯…"
					@confirm="submitInput"
				/>
				<view
					v-if="sending"
					class="composer-btn is-stop"
					hover-class="btn-press"
					@click="stopStreaming"
				>
					<ui-icon name="stop" :size="26" color="#ffffff" />
				</view>
				<view
					v-else
					class="composer-btn"
					:class="{ 'is-disabled': !canSend }"
					hover-class="btn-press"
					@click="submitInput"
				>
					<ui-icon name="send" :size="26" color="#ffffff" />
				</view>
			</view>
		</view>

		<!-- 右上菜单抽屉：历史会话 / 它记得什么（长期记忆） / 模型信息与隐私开关 -->
		<view v-if="showDrawer" class="drawer-mask" @click="closeDrawer">
			<view class="drawer-panel glass-card glass-card--strong" @click.stop>
				<view class="drawer-handle"></view>
				<view class="drawer-tabs">
					<view
						class="drawer-tab"
						:class="{ active: drawerTab === 'memories' }"
						@click="drawerTab = 'memories'"
					>它记得什么</view>
					<view
						class="drawer-tab"
						:class="{ active: drawerTab === 'sessions' }"
						@click="drawerTab = 'sessions'"
					>历史对话</view>
					<view
						class="drawer-tab"
						:class="{ active: drawerTab === 'info' }"
						@click="drawerTab = 'info'"
					>顾问设置</view>
				</view>

				<!-- 记忆管理 -->
				<scroll-view v-if="drawerTab === 'memories'" scroll-y class="drawer-scroll">
					<view class="mem-add-row">
						<input
							v-model="newMemoryText"
							class="mem-input"
							maxlength="120"
							placeholder="手动告诉顾问一条养护偏好或摆放环境…"
						/>
						<view class="mem-add-btn" hover-class="btn-press" @click="onAddMemory">记下</view>
					</view>

					<view v-if="!memories.length" class="drawer-empty">
						<text>还没有保存长期记忆。你在对话里告诉我作息或摆放位置时，我也会在回复下询问是否记住。</text>
					</view>
					<view v-for="m in memories" :key="m.id" class="mem-row">
						<view class="mem-row-main">
							<text class="mem-row-content" :class="{ muted: m.status === 'disabled' }">{{ m.content }}</text>
							<text class="mem-row-meta">{{ m.status === 'active' ? '生效中' : m.status === 'pending' ? '待确认' : '已停用' }}</text>
						</view>
						<view class="mem-row-btns">
							<view
								class="mem-mini-btn"
								@click="toggleMemoryStatus(m)"
							>{{ m.status === 'active' ? '停用' : '启用' }}</view>
							<view
								class="mem-mini-btn is-danger"
								@click="onDeleteMemory(m.id)"
							>
								<ui-icon name="trash" :size="22" color="#9b3f1e" />
							</view>
						</view>
					</view>
				</scroll-view>

				<!-- 历史会话 -->
				<scroll-view v-else-if="drawerTab === 'sessions'" scroll-y class="drawer-scroll">
					<view class="sess-new-btn" hover-class="btn-press" @click="onCreateSessionFromDrawer">
						<ui-icon name="plus" :size="24" color="#256f4a" />
						<text>开启一段新对话</text>
					</view>
					<view v-if="!conversations.length" class="drawer-empty">
						<text>{{ hasAuth ? '暂无已保存的往期对话' : '登录后自动保留过往养护对话与上下文摘要' }}</text>
					</view>
					<view
						v-for="c in conversations"
						:key="c.id"
						class="sess-row"
						:class="{ active: c.id === conversationId }"
						@click="selectConversation(c.id)"
					>
						<view class="sess-main">
							<text class="sess-title">{{ c.title || '日常养护咨询' }}</text>
							<text class="sess-meta">{{ formatConvTime(c.updatedAt) }} · {{ c.messageCount || 0 }} 条消息</text>
						</view>
						<view class="sess-del" @click.stop="onDeleteConversation(c.id)">
							<ui-icon name="trash" :size="22" color="#9b3f1e" />
						</view>
					</view>
				</scroll-view>

				<!-- 设置与模型详情 -->
				<view v-else class="drawer-scroll">
					<view class="pref-row">
						<view class="pref-meta">
							<text class="pref-title">保存跨次对话历史</text>
							<text class="pref-desc">下次打开小程序可延续当前养护上下文</text>
						</view>
						<view
							class="ios-switch"
							:class="{ 'is-on': aiPrefs.historyEnabled }"
							@click="togglePref('historyEnabled')"
						>
							<view class="ios-switch-thumb"></view>
						</view>
					</view>
					<view class="pref-row">
						<view class="pref-meta">
							<text class="pref-title">允许记住养护习惯</text>
							<text class="pref-desc">结合确认过的长期偏好给出更贴心提醒</text>
						</view>
						<view
							class="ios-switch"
							:class="{ 'is-on': aiPrefs.memoryEnabled }"
							@click="togglePref('memoryEnabled')"
						>
							<view class="ios-switch-thumb"></view>
						</view>
					</view>
					<view class="info-box">
						<text class="info-line">当前推理引擎：{{ report.model === 'local-rules' ? '本地规则引擎' : (report.model || '云端园艺模型') }}</text>
						<text class="info-line">安全边界：仅提供诊断建议与界面引导，水泵/补光执行均由控制板 B 本地硬件联锁裁决。</text>
					</view>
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
import { getAuthToken } from '@/api/account.js'
import { emptyLiveSensor } from '@/api/live.js'
import {
	fetchAiAdviceService,
	streamAiChatService,
	fetchAiConversations,
	createAiConversation,
	fetchAiMessages,
	deleteAiConversation,
	fetchAiMemories,
	createAiMemory,
	updateAiMemory,
	deleteAiMemory,
	fetchAiPreferences,
	updateAiPreferences
} from '@/api/services.js'

import UiIcon from '@/components/ui-icon/ui-icon.vue'

function genClientTurnId() {
	return 'turn-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8)
}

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
			hasAuth: false,
			reduceMotion: false,
			loadingAdvice: false,
			sending: false,
			adviceExpanded: true,
			report: advisor.buildAdvisorReport(sensor, profile.DEFAULT_PROFILE.name, true),
			conversationId: null,
			conversations: [],
			memories: [],
			aiPrefs: { historyEnabled: true, memoryEnabled: true, autoSuggestMemory: true },
			messages: [],
			inputText: '',
			showDrawer: false,
			drawerTab: 'memories',
			newMemoryText: '',
			nearBottom: true
		}
	},
	computed: {
		headerSubText() {
			const species = this.plant.species || '绿植'
			const days = Number(this.plant.daysTogether || 1)
			if (this.loadingAdvice) return `${species} · 正在更新今日评估…`
			return `${species} · 已陪伴 ${days} 天`
		},
		dynamicQuickQuestions() {
			const sp = this.plant.species || '桌面绿萝'
			return [
				'最近一周养得怎么样？',
				'现在适合浇水吗？',
				'为什么刚才没有启动水泵？',
				`${sp}平时应该怎么养？`
			]
		},
		canSend() {
			return String(this.inputText || '').trim().length > 0 && !this.sending
		}
	},
	onShow() {
		motion.sync(this)
		this.plant = profile.getProfile()
		this.hasAuth = !!getAuthToken()
		this.syncObservation()
		this.ensureWelcomeMessage()
		this.refreshAdvice(false)
		if (this.hasAuth) {
			this.loadInitialSessionState()
		}
	},
	onHide() {
		this.cleanupStreamTimers()
		if (this._activeStream && typeof this._activeStream.abort === 'function') {
			this._activeStream.abort()
			this._activeStream = null
		}
	},
	onUnload() {
		this.cleanupStreamTimers()
		if (this._activeStream && typeof this._activeStream.abort === 'function') {
			this._activeStream.abort()
			this._activeStream = null
		}
	},
	onPageScroll(e) {
		const top = e?.scrollTop || 0
		if (top < this._lastScrollTop - 40) {
			this.nearBottom = false
		}
		this._lastScrollTop = top
	},
	created() {
		this._blockCache = new Map()
	},
	methods: {
		msgBlocks(msg) {
			const id = (msg && msg.id) || ''
			const text = (msg && msg.text) || ''
			const cached = this._blockCache && this._blockCache.get(id)
			if (cached && cached.text === text) return cached.blocks
			const blocks = advisor.parseRichBlocks(text)
			if (this._blockCache) this._blockCache.set(id, { text, blocks })
			return blocks
		},
		syncObservation() {
			const prefs = profile.getConnectionPrefs()
			this.isReal = prefs.dataMode === 'real'
			const cached = uni.getStorageSync('sproutsync_active_snapshot')
			const sameMode = cached && cached.isReal === this.isReal && (!cached.baseUrl || cached.baseUrl === prefs.baseUrl)
			this.weather = sameMode ? (cached.weather || null) : null
			if (this.isReal) {
				this.sensor = sameMode && cached.sensor && cached.expiresAt > Date.now() ? cached.sensor : emptyLiveSensor()
			} else {
				this.sensor = sameMode && cached.sensor ? cached.sensor : mock.getSnapshot().sensor
			}
		},
		ensureWelcomeMessage() {
			if (this.messages.length) return
			const intro = this.isReal
				? `你好呀！我是${this.plant.name}的园艺顾问，会自动结合当前三板读数、近期养护历史和你确认过的习惯为你分析。想先聊聊哪方面？`
				: `你好呀！当前处于演示预览模式，我可以为你演示基于模拟传感器、养护历史与长期记忆的园艺分析。`
			this.messages.push({
				id: 'welcome',
				role: 'ai',
				isWelcome: true,
				text: intro,
				streaming: false,
				evidence: [],
				actions: [],
				memoryCandidates: [],
				showEvidence: false,
				sourceNote: ''
			})
		},
		async loadInitialSessionState() {
			try {
				const [convs, mems, prefs] = await Promise.all([
					fetchAiConversations(),
					fetchAiMemories(),
					fetchAiPreferences()
				])
				this.conversations = convs
				this.memories = mems
				if (prefs) this.aiPrefs = Object.assign({}, this.aiPrefs, prefs)
				if (!this.conversationId && convs.length && this.messages.length <= 1) {
					const latest = convs[0]
					if (latest && latest.id && Number(latest.messageCount || 0) > 0) {
						await this.loadConversationMessages(latest.id)
					}
				}
			} catch (e) {}
		},
		async loadConversationMessages(convId) {
			try {
				const res = await fetchAiMessages(convId)
				this.conversationId = convId
				const list = Array.isArray(res?.messages) ? res.messages : []
				if (!list.length) return
				this.adviceExpanded = false
				this.messages = list.map((m) => ({
					id: m.id,
					role: m.role === 'user' ? 'user' : 'ai',
					text: m.content || '',
					streaming: false,
					finishReason: m.status === 'interrupted' ? 'interrupted' : 'stop',
					evidence: Array.isArray(m.evidence) ? m.evidence : [],
					actions: Array.isArray(m.actions) ? m.actions : [],
					memoryCandidates: [],
					showEvidence: false,
					sourceNote: m.role === 'assistant'
						? (m.degraded ? '本地规则建议' : (Array.isArray(m.evidence) && m.evidence.length ? `结合 ${m.evidence.length} 项记录与档案生成` : '园艺顾问'))
						: ''
				}))
				this.scrollToBottom(true)
			} catch (e) {}
		},
		toneColor(tone) {
			if (tone === 'amber') return '#d97706'
			if (tone === 'sky') return '#0a66d6'
			if (tone === 'peach') return '#c85a32'
			return '#256f4a'
		},
		toggleAdviceExpanded() {
			haptics.tapLight()
			this.adviceExpanded = !this.adviceExpanded
		},
		toggleEvidence(msg) {
			haptics.tapLight()
			msg.showEvidence = !msg.showEvidence
		},
		formatEvidenceSummary(ev) {
			if (!ev) return ''
			const parts = []
			if (ev.value != null) parts.push(`${ev.value}${ev.unit ? ' ' + ev.unit : ''}`)
			if (ev.sampleCount != null) parts.push(`${ev.sampleCount} 条样本`)
			if (ev.observedDays != null && ev.windowDays != null) parts.push(`近 ${ev.windowDays} 天覆盖 ${ev.observedDays} 天`)
			else if (ev.observedDays != null) parts.push(`覆盖 ${ev.observedDays} 天`)
			if (ev.completed != null) parts.push(`完成 ${ev.completed} 次`)
			if (ev.rejected != null && ev.rejected > 0) parts.push(`保护拒绝 ${ev.rejected} 次`)
			if (ev.summary) parts.push(ev.summary)
			return parts.join(' · ') || '已读取最新可信记录'
		},
		async refreshAdvice(showToast) {
			if (this.loadingAdvice) return
			this.syncObservation()
			this.loadingAdvice = true
			const startedAt = Date.now()
			try {
				const res = await fetchAiAdviceService({
					sensor: this.sensor,
					plant: this.plant,
					weather: this.weather,
					isReal: this.isReal
				})
				this.report = res
				if (showToast) {
					const rest = 400 - (Date.now() - startedAt)
					if (rest > 0) await new Promise((r) => setTimeout(r, rest))
					uni.showToast({
						title: res.degraded ? '已刷新规则建议' : '已更新 AI 诊断建议',
						icon: 'none'
					})
				}
			} finally {
				this.loadingAdvice = false
			}
		},
		scrollToBottom(force = false) {
			if (!force && !this.nearBottom) return
			this.$nextTick(() => {
				if (typeof uni.pageScrollTo === 'function') {
					uni.pageScrollTo({
						scrollTop: 999999,
						duration: this.reduceMotion || !force ? 0 : 200
					})
				}
			})
		},
		cleanupStreamTimers() {
			if (this._typewriterTimer) {
				clearInterval(this._typewriterTimer)
				this._typewriterTimer = null
			}
		},
		startTypewriter(aiMsg, onDrained) {
			this.cleanupStreamTimers()
			if (this.reduceMotion) {
				if (this._pendingDelta) {
					aiMsg.text += this._pendingDelta
					this._pendingDelta = ''
				}
				return
			}
			this._typewriterTimer = setInterval(() => {
				if (!this._pendingDelta) {
					if (this._streamDoneFlag && typeof onDrained === 'function') {
						this.cleanupStreamTimers()
						onDrained()
					}
					return
				}
				const buf = Array.from(this._pendingDelta)
				const step = buf.length > 80 ? 8 : (buf.length > 30 ? 5 : 3)
				const slice = buf.slice(0, step).join('')
				this._pendingDelta = buf.slice(step).join('')
				aiMsg.text += slice
				this.scrollToBottom(false)
			}, 36)
		},
		async ask(question) {
			const q = String(question || '').trim()
			if (!q || this.sending) return
			this.syncObservation()
			haptics.tapLight()

			// 首问后自动折叠大摘要卡，专注对话
			if (this.adviceExpanded) this.adviceExpanded = false

			const now = Date.now()
			// 只截取真实有效的多轮对话作为 history，排除本地 welcome 和正在生成中的消息
			const cleanHistory = this.messages
				.filter((m) => !m.isWelcome && !m.streaming && m.text)
				.slice(-8)
				.map((m) => ({
					role: m.role === 'user' ? 'user' : 'assistant',
					content: m.text
				}))

			this.messages.push({ id: 'u-' + now, role: 'user', text: q })
			this.messages.push({
				id: 'a-' + (now + 1),
				role: 'ai',
				text: '',
				streaming: true,
				phaseLabel: '正在读取沐芽档案与近期记录…',
				finishReason: 'stop',
				evidence: [],
				actions: [],
				memoryCandidates: [],
				showEvidence: false,
				sourceNote: ''
			})
			// 务必取 Vue 3 reactive proxy 引用，否则后续流式增量变更不会触发视图重绘
			const aiMsg = this.messages[this.messages.length - 1]
			this.sending = true
			this.nearBottom = true
			this._pendingDelta = ''
			this._streamDoneFlag = false
			this.scrollToBottom(true)

			const finalizeMsg = (doneEvt = {}) => {
				if (!aiMsg.streaming) return
				this.cleanupStreamTimers()
				if (this._pendingDelta) {
					aiMsg.text += this._pendingDelta
					this._pendingDelta = ''
				}
				aiMsg.streaming = false
				aiMsg.phaseLabel = ''
				aiMsg.finishReason = doneEvt.finishReason || aiMsg.finishReason || 'stop'
				if (doneEvt.conversationId) this.conversationId = doneEvt.conversationId
				if (doneEvt.messageId) aiMsg.id = doneEvt.messageId
				if (Array.isArray(doneEvt.evidence)) aiMsg.evidence = doneEvt.evidence
				if (Array.isArray(doneEvt.actions)) aiMsg.actions = doneEvt.actions
				if (Array.isArray(doneEvt.memoryCandidates) && doneEvt.memoryCandidates.length) {
					const existingIds = new Set(aiMsg.memoryCandidates.map((c) => c.id))
					for (const cand of doneEvt.memoryCandidates) {
						if (cand && cand.id && !existingIds.has(cand.id)) {
							aiMsg.memoryCandidates.push({ ...cand, resolved: '' })
						}
					}
				}
				const isDegraded = !!doneEvt.degraded
				aiMsg.sourceNote = isDegraded
					? '本地规则建议'
					: (aiMsg.evidence.length ? `已结合 ${aiMsg.evidence.length} 项实机/历史依据` : '园艺顾问实时回答')
				this.sending = false
				this._activeStream = null
				this.scrollToBottom(false)
				if (this.hasAuth) {
					fetchAiConversations().then((list) => { this.conversations = list }).catch(() => {})
				}
			}

			let doneEventData = null
			this.startTypewriter(aiMsg, () => {
				finalizeMsg(doneEventData || {})
			})

			const handle = streamAiChatService({
				question: q,
				conversationId: this.conversationId,
				clientTurnId: genClientTurnId(),
				history: cleanHistory,
				sensor: this.sensor,
				plant: this.plant,
				weather: this.weather,
				isReal: this.isReal,
				onEvent: (evt) => {
					if (!evt || typeof evt !== 'object') return
					if (evt.phase === 'context' || evt.phase === 'thinking') {
						if (evt.conversationId) this.conversationId = evt.conversationId
						if (evt.label) aiMsg.phaseLabel = evt.label
						return
					}
					if (evt.phase === 'delta' && evt.text) {
						this._pendingDelta += evt.text
						if (this.reduceMotion) {
							aiMsg.text += this._pendingDelta
							this._pendingDelta = ''
							this.scrollToBottom(false)
						}
						return
					}
					if (evt.phase === 'memory' && evt.candidate) {
						const c = evt.candidate
						if (!aiMsg.memoryCandidates.some((m) => m.id === c.id)) {
							aiMsg.memoryCandidates.push({ ...c, resolved: '' })
						}
						return
					}
					if (evt.phase === 'done') {
						doneEventData = evt
						this._streamDoneFlag = true
						if (this.reduceMotion || !this._pendingDelta) {
							finalizeMsg(evt)
						}
						return
					}
					if (evt.phase === 'error') {
						if (!aiMsg.text && !this._pendingDelta) {
							aiMsg.text = evt.message || '抱歉，生成回答时遇到了一点波动，请重试。'
						}
						finalizeMsg({ finishReason: 'interrupted', degraded: true })
					}
				}
			})

			this._activeStream = handle
			try {
				await handle.promise
				if (this.sending && !this._streamDoneFlag) {
					this._streamDoneFlag = true
					if (!this._pendingDelta) {
						finalizeMsg(doneEventData || { finishReason: aiMsg.text ? 'stop' : 'interrupted' })
					}
				}
			} catch (e) {
				finalizeMsg({ finishReason: 'interrupted', degraded: true })
			}
		},
		stopStreaming() {
			haptics.tapLight()
			if (this._activeStream && typeof this._activeStream.abort === 'function') {
				this._activeStream.abort()
			}
			this.cleanupStreamTimers()
			const last = this.messages[this.messages.length - 1]
			if (last && last.role === 'ai' && last.streaming) {
				if (this._pendingDelta) {
					last.text += this._pendingDelta
					this._pendingDelta = ''
				}
				if (!last.text) last.text = '已停止继续生成。'
				last.streaming = false
				last.finishReason = 'cancelled'
			}
			this.sending = false
			this._activeStream = null
		},
		submitInput() {
			if (!this.canSend) return
			const q = this.inputText
			this.inputText = ''
			this.ask(q)
		},
		async decideMemory(cand, status) {
			if (!cand || cand.resolved) return
			haptics.tapLight()
			try {
				await updateAiMemory(cand.id, { status })
				cand.resolved = status
				if (status === 'active') {
					this.memories = await fetchAiMemories()
					uni.showToast({ title: '已记住，下次会自动参考', icon: 'none' })
				}
			} catch (e) {
				cand.resolved = status
			}
		},
		handleSafeAction(act) {
			if (!act) return
			haptics.tapLight()
			if (act.type === 'VIEW_HISTORY') {
				uni.navigateTo({ url: '/pages/events/events' })
			} else if (act.type === 'VIEW_ANALYTICS') {
				uni.switchTab({ url: '/pages/detail/detail' })
			} else if (act.type === 'VIEW_CARE_PROFILE') {
				uni.switchTab({ url: '/pages/settings/settings' })
			} else if (act.type === 'VIEW_DEVICE') {
				uni.navigateTo({ url: '/pages/debug/debug' })
			} else if (act.type === 'VIEW_CALIBRATION') {
				uni.showModal({
					title: '土壤探头两点校准说明',
					content: '需要分别采集空气干燥与湿润状态下 A 板（COM5）的原始 ADC 值并写入固件私有配置重新烧录，完成后即可恢复湿度百分比。',
					showCancel: false
				})
			} else if (act.type === 'OPEN_WATER_CONFIRM' || act.type === 'OPEN_LIGHT_CONTROL') {
				uni.switchTab({ url: '/pages/index/index' })
			}
		},
		async startNewConversation() {
			if (this.sending) this.stopStreaming()
			haptics.tapLight()
			this.conversationId = null
			this.messages = []
			if (this._blockCache) this._blockCache.clear()
			this.adviceExpanded = true
			this.ensureWelcomeMessage()
			if (this.hasAuth) {
				try {
					const created = await createAiConversation()
					if (created?.conversation?.id) {
						this.conversationId = created.conversation.id
						this.conversations = await fetchAiConversations()
					}
				} catch (e) {}
			}
		},
		async openDrawer() {
			haptics.tapLight()
			this.showDrawer = true
			if (this.hasAuth) {
				const [convs, mems, prefs] = await Promise.all([
					fetchAiConversations(),
					fetchAiMemories(),
					fetchAiPreferences()
				])
				this.conversations = convs
				this.memories = mems
				if (prefs) this.aiPrefs = Object.assign({}, this.aiPrefs, prefs)
			}
		},
		closeDrawer() {
			this.showDrawer = false
		},
		async onCreateSessionFromDrawer() {
			await this.startNewConversation()
			this.closeDrawer()
		},
		async selectConversation(id) {
			if (this.sending) this.stopStreaming()
			await this.loadConversationMessages(id)
			this.closeDrawer()
		},
		async onDeleteConversation(id) {
			try {
				await deleteAiConversation(id)
				this.conversations = this.conversations.filter((c) => c.id !== id)
				if (this.conversationId === id) {
					await this.startNewConversation()
				}
			} catch (e) {}
		},
		async onAddMemory() {
			const content = String(this.newMemoryText || '').trim()
			if (!content) return
			if (!this.hasAuth) {
				uni.showToast({ title: '登录后可保存个人长期记忆', icon: 'none' })
				return
			}
			try {
				await createAiMemory({ content })
				this.newMemoryText = ''
				this.memories = await fetchAiMemories()
				uni.showToast({ title: '已加入养护记忆', icon: 'success' })
			} catch (e) {
				uni.showToast({ title: '保存记忆失败', icon: 'none' })
			}
		},
		async toggleMemoryStatus(m) {
			const next = m.status === 'active' ? 'disabled' : 'active'
			try {
				await updateAiMemory(m.id, { status: next })
				m.status = next
			} catch (e) {}
		},
		async onDeleteMemory(id) {
			try {
				await deleteAiMemory(id)
				this.memories = this.memories.filter((m) => m.id !== id)
			} catch (e) {}
		},
		async togglePref(field) {
			if (!this.hasAuth) {
				uni.showToast({ title: '登录后可调整记忆与历史设置', icon: 'none' })
				return
			}
			const next = !this.aiPrefs[field]
			this.aiPrefs[field] = next
			try {
				await updateAiPreferences({ [field]: next })
			} catch (e) {
				this.aiPrefs[field] = !next
			}
		},
		formatConvTime(iso) {
			if (!iso) return ''
			const d = new Date(iso)
			if (Number.isNaN(d.getTime())) return ''
			const m = d.getMonth() + 1
			const day = d.getDate()
			const hh = String(d.getHours()).padStart(2, '0')
			const mm = String(d.getMinutes()).padStart(2, '0')
			return `${m}/${day} ${hh}:${mm}`
		}
	}
}
</script>

<style scoped>
.advisor-page {
	padding-bottom: calc(206rpx + env(safe-area-inset-bottom));
}
.content {
	position: relative;
	z-index: 4;
	padding: 20rpx 28rpx 0;
}

/* 顶部顾问栏 */
.advisor-topbar {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 16rpx;
	padding: 22rpx 24rpx;
	background: rgba(255, 255, 255, 0.94);
}
.top-brand {
	display: flex;
	align-items: center;
	gap: 16rpx;
	flex: 1;
	min-width: 0;
}
.top-orb {
	width: 68rpx;
	height: 68rpx;
	border-radius: 20rpx;
	background: var(--pine-soft);
	display: flex;
	align-items: center;
	justify-content: center;
	flex-shrink: 0;
}
.top-orb.is-thinking {
	animation: orb-breathe 1.6s ease-in-out infinite;
}
.top-meta {
	flex: 1;
	min-width: 0;
	display: flex;
	flex-direction: column;
	gap: 4rpx;
}
.top-title {
	font-size: 30rpx;
	font-weight: 700;
	color: var(--ink);
	line-height: 1.25;
}
.top-sub {
	font-size: 21rpx;
	color: var(--muted);
	line-height: 1.35;
	white-space: nowrap;
	overflow: hidden;
	text-overflow: ellipsis;
}
.top-actions {
	display: flex;
	align-items: center;
	gap: 10rpx;
	flex-shrink: 0;
}
.hdr-btn {
	width: 56rpx;
	height: 56rpx;
	border-radius: 50%;
	background: #f4f2ec;
	display: flex;
	align-items: center;
	justify-content: center;
}

/* 今日照料摘要卡（可折叠） */
.summary-card {
	margin-top: 16rpx;
	padding: 22rpx 24rpx;
	background: rgba(255, 255, 255, 0.92);
}
.summary-head {
	display: flex;
	flex-direction: column;
	gap: 12rpx;
}
.summary-title-row {
	display: flex;
	align-items: center;
	justify-content: space-between;
}
.summary-badge {
	display: inline-flex;
	align-items: center;
	gap: 8rpx;
	font-size: 23rpx;
	font-weight: 700;
	color: var(--pine-deep);
}
.summary-toggle {
	font-size: 21rpx;
	color: var(--muted);
	font-weight: 500;
}
.summary-whisper {
	font-size: 25rpx;
	color: var(--ink);
	line-height: 1.55;
}
.summary-tags {
	display: flex;
	flex-wrap: wrap;
	gap: 10rpx;
}
.summary-chip {
	font-size: 19rpx;
	font-weight: 600;
	padding: 4rpx 14rpx;
	border-radius: 999rpx;
}
.chip-mint { color: var(--pine-deep); background: var(--pine-soft); }
.chip-amber { color: var(--amber-deep); background: var(--amber-soft); }
.chip-sky { color: var(--cobalt-deep); background: var(--cobalt-soft); }
.chip-peach { color: var(--clay-deep); background: var(--clay-soft); }

.summary-details {
	margin-top: 18rpx;
	padding-top: 16rpx;
	border-top: 1rpx solid var(--line);
	display: flex;
	flex-direction: column;
	gap: 16rpx;
}
.detail-row {
	padding: 16rpx 18rpx;
	border-radius: 18rpx;
	background: #f8f7f3;
}
.detail-row-head {
	display: flex;
	align-items: center;
	gap: 10rpx;
}
.detail-ico {
	width: 40rpx;
	height: 40rpx;
	border-radius: 12rpx;
	display: flex;
	align-items: center;
	justify-content: center;
	flex-shrink: 0;
}
.ico-mint { background: var(--pine-soft); }
.ico-amber { background: var(--amber-soft); }
.ico-sky { background: var(--cobalt-soft); }
.ico-peach { background: var(--clay-soft); }
.detail-title { font-size: 25rpx; font-weight: 700; color: var(--ink); }
.detail-text { display: block; margin-top: 8rpx; font-size: 24rpx; color: var(--ink-2); line-height: 1.5; }
.detail-action { display: block; margin-top: 6rpx; font-size: 21rpx; color: var(--muted); line-height: 1.45; }

/* 快捷推荐提问 */
.quick-wrap { margin-top: 24rpx; }
.section-label { font-size: 22rpx; font-weight: 600; color: var(--muted); margin: 0 4rpx 12rpx; }
.chips { display: flex; flex-wrap: wrap; gap: 12rpx; }
.chip {
	padding: 14rpx 22rpx;
	border-radius: 999rpx;
	font-size: 23rpx;
	font-weight: 500;
	color: var(--ink);
	background: rgba(255, 255, 255, 0.9);
}

/* 对话主体：充足的呼吸间距与编辑部质感 */
.chat-list {
	margin-top: 28rpx;
	display: flex;
	flex-direction: column;
	gap: 32rpx;
}
.chat-turn { display: flex; width: 100%; }
.chat-turn.is-user { justify-content: flex-end; }
.chat-turn.is-ai { justify-content: flex-start; }

.chat-bubble { box-sizing: border-box; }
.bubble-user {
	max-width: 80%;
	padding: 20rpx 26rpx;
	border-radius: 28rpx 28rpx 8rpx 28rpx;
	background: var(--ink);
	color: #ffffff;
	box-shadow: 0 8rpx 20rpx rgba(23, 25, 24, 0.14);
}
.user-text {
	font-size: 27rpx;
	line-height: 1.58;
	white-space: pre-wrap;
}

.bubble-ai {
	width: 94%;
	padding: 26rpx 28rpx;
	border-radius: 28rpx 28rpx 28rpx 10rpx;
	background: rgba(255, 255, 255, 0.95);
	color: var(--ink);
}

/* GPT/Claude 风格思考中动画 */
.thinking-row {
	display: flex;
	align-items: center;
	gap: 14rpx;
	padding: 6rpx 0;
}
.think-orb {
	width: 22rpx;
	height: 22rpx;
	border-radius: 50%;
	background: radial-gradient(circle, #44c476 0%, #256f4a 100%);
	box-shadow: 0 0 14rpx rgba(37, 111, 74, 0.38);
	animation: orb-breathe 1.3s ease-in-out infinite;
	flex-shrink: 0;
}
.think-label {
	font-size: 25rpx;
	font-weight: 500;
	color: var(--ink-2);
	animation: shimmer-text 1.8s ease-in-out infinite;
}
.think-dots {
	display: inline-flex;
	align-items: center;
	gap: 6rpx;
	margin-left: auto;
}
.t-dot {
	width: 8rpx;
	height: 8rpx;
	border-radius: 50%;
	background: var(--pine);
	animation: dot-bounce 1.2s ease-in-out infinite;
}
.t-dot-2 { animation-delay: 0.2s; }
.t-dot-3 { animation-delay: 0.4s; }

@keyframes orb-breathe {
	0%, 100% { transform: scale(0.92); opacity: 0.78; }
	50% { transform: scale(1.12); opacity: 1; }
}
@keyframes shimmer-text {
	0%, 100% { opacity: 0.65; }
	50% { opacity: 1; }
}
@keyframes dot-bounce {
	0%, 80%, 100% { transform: translateY(0); opacity: 0.35; }
	40% { transform: translateY(-5rpx); opacity: 1; }
}

/* 结构化 AI 正文与闪烁光标 */
.ai-blocks {
	display: flex;
	flex-direction: column;
	gap: 14rpx;
}
.ai-block {
	font-size: 28rpx;
	line-height: 1.68;
	color: var(--ink);
}
.ai-block.ai-li {
	display: flex;
	align-items: flex-start;
	gap: 10rpx;
	padding-left: 4rpx;
}
.ai-marker {
	font-weight: 700;
	color: var(--pine);
	flex-shrink: 0;
	line-height: 1.68;
}
.ai-line {
	flex: 1;
	min-width: 0;
	word-break: break-word;
}
.ai-span.is-bold {
	font-weight: 700;
	color: #111413;
}
.stream-cursor {
	display: inline-block;
	width: 10rpx;
	height: 28rpx;
	margin-left: 6rpx;
	vertical-align: middle;
	border-radius: 4rpx;
	background: var(--pine);
	animation: cursor-blink 0.9s steps(2, start) infinite;
}
@keyframes cursor-blink {
	0%, 100% { opacity: 1; }
	50% { opacity: 0.15; }
}

.msg-interrupted {
	margin-top: 12rpx;
	font-size: 20rpx;
	color: var(--amber-deep);
}

/* 真实依据折叠卡 */
.evidence-wrap {
	margin-top: 18rpx;
	padding-top: 14rpx;
	border-top: 1rpx solid var(--line);
}
.evidence-toggle {
	display: flex;
	align-items: center;
	justify-content: space-between;
	padding: 8rpx 4rpx;
}
.ev-left {
	display: flex;
	align-items: center;
	gap: 8rpx;
}
.ev-title {
	font-size: 21rpx;
	font-weight: 600;
	color: var(--pine-deep);
}
.ev-arrow {
	font-size: 20rpx;
	color: var(--muted);
}
.evidence-list {
	margin-top: 10rpx;
	display: flex;
	flex-direction: column;
	gap: 10rpx;
}
.evidence-item {
	padding: 12rpx 16rpx;
	border-radius: 14rpx;
	background: #f6f5f0;
}
.ev-item-head {
	display: flex;
	align-items: center;
	justify-content: space-between;
}
.ev-item-name {
	font-size: 22rpx;
	font-weight: 600;
	color: var(--ink);
}
.ev-item-src {
	font-size: 18rpx;
	color: var(--pine-deep);
	background: var(--pine-soft);
	padding: 2rpx 10rpx;
	border-radius: 999rpx;
}
.ev-item-desc {
	display: block;
	margin-top: 4rpx;
	font-size: 20rpx;
	color: var(--muted);
	line-height: 1.45;
}

/* 安全导航动作胶囊 */
.action-chips-row {
	display: flex;
	flex-wrap: wrap;
	gap: 10rpx;
	margin-top: 16rpx;
}
.safe-action-chip {
	display: inline-flex;
	align-items: center;
	gap: 4rpx;
	padding: 10rpx 18rpx;
	border-radius: 999rpx;
	background: var(--pine-soft);
	color: var(--pine-deep);
	font-size: 22rpx;
	font-weight: 600;
}

/* 行内长期记忆确认卡 */
.mem-confirm-card {
	margin-top: 18rpx;
	padding: 18rpx 20rpx;
	border-radius: 18rpx;
	background: #f3f9f5;
	border: 1rpx solid rgba(37, 111, 74, 0.16);
}
.mem-confirm-head {
	display: flex;
	align-items: center;
	gap: 8rpx;
}
.mem-confirm-title {
	font-size: 22rpx;
	font-weight: 700;
	color: var(--pine-deep);
}
.mem-confirm-body {
	display: block;
	margin-top: 8rpx;
	font-size: 24rpx;
	color: var(--ink);
	line-height: 1.45;
}
.mem-confirm-actions {
	display: flex;
	justify-content: flex-end;
	gap: 12rpx;
	margin-top: 14rpx;
}
.mem-btn {
	padding: 10rpx 24rpx;
	border-radius: 999rpx;
	font-size: 22rpx;
	font-weight: 600;
}
.mem-btn--ghost {
	background: #ffffff;
	color: var(--muted);
	border: 1rpx solid var(--line);
}
.mem-btn--primary {
	background: var(--pine);
	color: #ffffff;
}
.mem-resolved-tip {
	display: block;
	margin-top: 10rpx;
	font-size: 20rpx;
	color: var(--pine-deep);
}

.msg-foot {
	margin-top: 12rpx;
}
.msg-foot-text {
	font-size: 19rpx;
	color: var(--faint);
}

.chat-bottom-anchor {
	height: 12rpx;
}

/* 底部输入栏 */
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
	align-items: flex-end;
	gap: 14rpx;
	padding: 14rpx 14rpx 14rpx 24rpx;
	border-radius: 38rpx;
}
.composer-textarea {
	flex: 1;
	min-height: 44rpx;
	max-height: 160rpx;
	padding: 10rpx 0;
	font-size: 26rpx;
	line-height: 1.45;
	color: var(--ink);
}
.composer-btn {
	width: 68rpx;
	height: 68rpx;
	border-radius: 50%;
	background: var(--ink);
	display: flex;
	align-items: center;
	justify-content: center;
	flex-shrink: 0;
	transition: opacity 160ms ease;
}
.composer-btn.is-disabled {
	opacity: 0.36;
}
.composer-btn.is-stop {
	background: var(--clay-deep);
}

/* 记忆与会话抽屉 */
.drawer-mask {
	position: fixed;
	top: 0;
	right: 0;
	bottom: 0;
	left: 0;
	z-index: 120;
	background: rgba(23, 25, 24, 0.34);
	backdrop-filter: blur(8px);
	-webkit-backdrop-filter: blur(8px);
	display: flex;
	align-items: flex-end;
}
.drawer-panel {
	width: 100%;
	max-height: 76vh;
	border-radius: 40rpx 40rpx 0 0;
	padding: 20rpx 30rpx calc(32rpx + env(safe-area-inset-bottom));
	box-sizing: border-box;
	display: flex;
	flex-direction: column;
}
.drawer-handle {
	width: 72rpx;
	height: 8rpx;
	border-radius: 999rpx;
	background: rgba(23, 25, 24, 0.14);
	margin: 0 auto 20rpx;
}
.drawer-tabs {
	display: flex;
	background: #f0efe9;
	padding: 6rpx;
	border-radius: 999rpx;
	margin-bottom: 20rpx;
}
.drawer-tab {
	flex: 1;
	text-align: center;
	padding: 12rpx 0;
	font-size: 24rpx;
	font-weight: 600;
	color: var(--muted);
	border-radius: 999rpx;
}
.drawer-tab.active {
	background: #ffffff;
	color: var(--ink);
	box-shadow: 0 2rpx 8rpx rgba(20, 22, 20, 0.08);
}
.drawer-scroll {
	max-height: 54vh;
}
.drawer-empty {
	padding: 40rpx 20rpx;
	text-align: center;
	font-size: 23rpx;
	color: var(--muted);
	line-height: 1.55;
}
.mem-add-row {
	display: flex;
	gap: 12rpx;
	margin-bottom: 18rpx;
}
.mem-input {
	flex: 1;
	height: 72rpx;
	padding: 0 22rpx;
	border-radius: 999rpx;
	background: #f4f2ec;
	font-size: 24rpx;
	color: var(--ink);
}
.mem-add-btn {
	height: 72rpx;
	padding: 0 28rpx;
	border-radius: 999rpx;
	background: var(--pine);
	color: #ffffff;
	font-size: 24rpx;
	font-weight: 600;
	display: flex;
	align-items: center;
	justify-content: center;
}
.mem-row, .sess-row {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 16rpx;
	padding: 18rpx 16rpx;
	border-bottom: 1rpx solid var(--line);
}
.sess-row.active {
	background: #f4f9f6;
	border-radius: 16rpx;
}
.mem-row-main, .sess-main {
	flex: 1;
	min-width: 0;
	display: flex;
	flex-direction: column;
	gap: 4rpx;
}
.mem-row-content, .sess-title {
	font-size: 25rpx;
	font-weight: 500;
	color: var(--ink);
	line-height: 1.45;
}
.mem-row-content.muted { color: var(--faint); text-decoration: line-through; }
.mem-row-meta, .sess-meta { font-size: 20rpx; color: var(--muted); }
.mem-row-btns { display: flex; align-items: center; gap: 10rpx; }
.mem-mini-btn {
	padding: 8rpx 16rpx;
	border-radius: 999rpx;
	background: #f4f2ec;
	font-size: 21rpx;
	color: var(--ink-2);
}
.mem-mini-btn.is-danger { background: var(--clay-soft); padding: 8rpx 12rpx; }
.sess-new-btn {
	display: flex;
	align-items: center;
	justify-content: center;
	gap: 10rpx;
	padding: 18rpx;
	border-radius: 20rpx;
	background: var(--pine-soft);
	color: var(--pine-deep);
	font-size: 24rpx;
	font-weight: 600;
	margin-bottom: 12rpx;
}
.sess-del { padding: 10rpx; }

.pref-row {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 16rpx;
	padding: 20rpx 6rpx;
	border-bottom: 1rpx solid var(--line);
}
.pref-meta { flex: 1; display: flex; flex-direction: column; gap: 4rpx; }
.pref-title { font-size: 26rpx; font-weight: 600; color: var(--ink); }
.pref-desc { font-size: 21rpx; color: var(--muted); }
.info-box {
	margin-top: 20rpx;
	padding: 18rpx 20rpx;
	border-radius: 18rpx;
	background: #f6f5f0;
	display: flex;
	flex-direction: column;
	gap: 8rpx;
}
.info-line { font-size: 21rpx; color: var(--muted); line-height: 1.5; }
</style>
