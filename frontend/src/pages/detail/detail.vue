<template>
	<!-- #ifdef H5 -->
	<view></view>
	<!-- #endif -->
	<!-- #ifndef H5 -->
	<view class="dewy-canvas tab-page-pad" :class="{ 'reduce-motion': reduceMotion }">
		<view class="ambient-orb ambient-orb--sun orb-1"></view>

		<top-bar>
			<view class="nav-title-col">
				<text class="nav-eyebrow">AUDIT &amp; JOURNAL</text>
				<text class="nav-title">{{ plant.name }}的成长记录</text>
			</view>
		</top-bar>

		<view class="content">
			<!-- 图 2 + 图 3 同款可审计构成柱图 & 多维折线图 -->
			<audit-charts
				v-if="analytics && analytics.daily.length"
				:analytics="analytics"
				:days="days"
				@change-days="onChangeDays"
			/>
			<view v-else class="audit-empty glass-card">{{ isRealMode ? '暂无实时养护数据' : '养护记录加载中…' }}</view>

			<!-- 近期养护记录时间线 -->
			<view class="section-head">
				<text class="section-title">近期养护事件</text>
				<text class="section-badge" :class="{ real: isRealMode }">
					{{ isRealMode ? (diaryList.length ? '实测记录' : '暂无实测记录') : '演示记录' }}
				</text>
			</view>

			<diary-item v-for="item in diaryList" :key="item.id" :item="item" />

			<!-- 折叠详细环境读数 -->
			<data-panel v-if="rawRows.length" :raw="rawRows" :is-real="isRealMode" />
		</view>

		<floating-dock active="diary" :plant-name="plant.name" />
	</view>
	<!-- #endif -->
</template>

<script>
import * as mock from '@/utils/mock.js'
import * as motion from '@/utils/motion.js'
import * as profile from '@/utils/profile.js'
import * as haptics from '@/utils/haptics.js'
import { fetchLiveOverview } from '@/api/live.js'
import { fetchAnalyticsService } from '@/api/services.js'

// #ifdef H5
import { getAuthToken } from '@/api/account.js'
import { navigateWeb } from '@/utils/web-routes.js'
// #endif
import TopBar from '@/components/top-bar/top-bar.vue'
import FloatingDock from '@/components/floating-dock/floating-dock.vue'
import AuditCharts from '@/components/audit-charts/audit-charts.vue'
import DiaryItem from '@/components/diary-item/diary-item.vue'
import DataPanel from '@/components/data-panel/data-panel.vue'

export default {
	name: 'detail-page',
	components: {
		TopBar,
		FloatingDock,
		AuditCharts,
		DiaryItem,
		DataPanel
	},
	// #ifdef H5
	created() {
		if (!getAuthToken()) {
			navigateWeb('/login?redirect=%2Fconsole%2Frecords', { replace: true })
		} else {
			navigateWeb('/console/records', { replace: true })
		}
	},
	// #endif
	data() {
		return {
			plant: profile.DEFAULT_PROFILE,
			days: 7,
			analytics: null,
			reduceMotion: false,
			dataMode: 'demo',
			liveOverview: null
		}
	},
	computed: {
		isRealMode() {
			return this.dataMode === 'real'
		},
		diaryList() {
			if (!this.isRealMode) {
				const name = this.plant.name || '沐芽'
				return mock.DIARY.map((item) => ({
					...item,
					text: item.text.replace(/沐芽/g, name)
				}))
			}
			const liveEntries = []
			const b = this.liveOverview?.nodes?.B?.latest
			const c = this.liveOverview?.nodes?.C
			if (b && b.feedbackLux != null) {
				liveEntries.push({
					id: 'live-b-' + b.seq,
					date: this.formatShortTime(b.receivedAt),
					text: `养成舱记录到补光区参考光照 ${Math.round(b.feedbackLux)} lx，通信稳定。`,
					mood: b.feedbackLux < 2000 ? 'lowLight' : 'happy',
					tag: '实测'
				})
			}
			if (c && c.latest) {
				const coverText = c.rawCover === 'CLOSED'
					? '舱盖合好'
					: c.rawCover === 'OPEN'
						? '检测到开盖照料'
						: '舱盖状态待确认'
				liveEntries.push({
					id: 'live-c-' + c.latest.seq,
					date: this.formatShortTime(c.latest.receivedAt),
					text: `${coverText}（当前倾角 ${Number(c.latest.pitchDeg || 0).toFixed(1)}°）。`,
					mood: c.rawCover === 'CLOSED' ? 'happy' : 'maint',
					tag: '实测'
				})
			}
			return liveEntries
		},
		rawRows() {
			if (this.isRealMode) {
				const s = this.liveOverview?.sensor
				if (!s) return []
				const q = s.quality || {}
				const coverText = s.coverState === 'CLOSED' ? '已闭合' : (s.coverState === 'OPEN' ? '已打开' : '待确认')
				return [
					{
						label: s.lux != null ? '环境光照' : '补光区参考光照',
						value: s.lux != null
							? `${Number(s.lux).toFixed(1)} lx`
							: (s.feedbackLux != null ? `${Number(s.feedbackLux).toFixed(1)} lx` : '—'),
						quality: q.lux || 'invalid'
					},
					{
						label: '土壤湿度',
						value: s.soilMoisturePct != null ? `${Math.round(s.soilMoisturePct)} %` : '—',
						quality: q.soil || 'not_installed'
					},
					{
						label: '舱盖状态',
						value: coverText,
						quality: s.coverState === 'UNKNOWN' ? 'stale' : 'ok'
					},
					{
						label: '舱盖倾角',
						value: s.pitchDeg != null ? `${Number(s.pitchDeg).toFixed(2)}° / ${Number(s.rollDeg || 0).toFixed(2)}°` : '—',
						quality: q.imu || 'invalid'
					},
					{
						label: '空气温湿度',
						value: s.temperatureC != null ? `${s.temperatureC}°C / ${s.humidityPct}%` : '—',
						quality: q.air || 'not_installed'
					}
				]
			}
			return mock.RAW_DATA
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
		motion.sync(this)
		this.plant = profile.getProfile()
		const prefs = profile.getConnectionPrefs()
		const dataMode = prefs.dataMode || 'demo'
		if (this.dataMode !== dataMode) this.analytics = null
		this.dataMode = dataMode
		this.loadAll()
	},
	methods: {
		async loadAll() {
			if (this.dataMode === 'real') {
				try {
					this.liveOverview = await fetchLiveOverview({ source: 'REAL', limit: 12 })
				} catch (e) {
					this.liveOverview = null
				}
			} else {
				this.liveOverview = null
			}
			await this.loadAnalytics()
		},
		async loadAnalytics() {
			const { days, isRealMode } = this
			const analytics = await fetchAnalyticsService({ days, source: isRealMode ? 'REAL' : 'SIM' })
			if (this.days === days && this.isRealMode === isRealMode) this.analytics = analytics
		},
		onChangeDays(d) {
			if (this.days === d) return
			haptics.tapLight()
			this.days = d
			this.loadAnalytics()
		},
		formatShortTime(iso) {
			if (!iso) return '--:--'
			const d = new Date(iso)
			if (isNaN(d.getTime())) return '--:--'
			const p = (n) => (n < 10 ? '0' + n : '' + n)
			return `${p(d.getHours())}:${p(d.getMinutes())}`
		}
	}
}
</script>

<style scoped>
.orb-1 { width: 380rpx; height: 380rpx; top: -110rpx; right: -120rpx; }

.nav-title-col { display: flex; flex-direction: column; }
.nav-eyebrow { font-size: 18rpx; letter-spacing: 3rpx; color: var(--muted); font-weight: 600; }
.nav-title { font-size: 38rpx; font-weight: 700; color: var(--ink); margin-top: 2rpx; }

.content {
	position: relative;
	z-index: 4;
	padding: 20rpx 30rpx 0;
}

.section-head {
	display: flex;
	align-items: center;
	justify-content: space-between;
	margin: 34rpx 4rpx 16rpx;
}
.section-title { font-size: 28rpx; font-weight: 700; color: var(--ink); }
.section-badge {
	font-size: 20rpx;
	font-weight: 600;
	color: var(--muted);
	background: #efeee8;
	padding: 4rpx 14rpx;
	border-radius: 999rpx;
}
.section-badge.real { color: var(--pine-deep); background: var(--pine-soft); }
.audit-empty { padding: 26rpx; color: var(--muted); font-size: 24rpx; }
</style>
