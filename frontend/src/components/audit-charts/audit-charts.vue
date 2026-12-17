<template>
	<view class="audit-wrap" @click="auditHelpOpen = false">
		<!-- 图 1：可审计养护构成方形堆叠柱状图（对标图 2 风格） -->
		<view class="audit-card glass-card">
			<view class="card-top">
				<view class="card-title-row">
					<text class="card-title">养护指数审计</text>
					<help-tip
						:text="auditFormulaTip"
						align="left-safe"
						:width="500"
						aria-label="养护指数审计算法说明"
						:open="auditHelpOpen"
						@update:open="auditHelpOpen = $event"
					/>
				</view>
				<view class="range-seg">
					<view
						class="range-btn"
						:class="{ active: days === 7 }"
						@click="$emit('change-days', 7)"
					>7 天</view>
					<view
						class="range-btn"
						:class="{ active: days === 30 }"
						@click="$emit('change-days', 30)"
					>30 天</view>
				</view>
			</view>

			<view class="date-bar">
				<text class="date-range num-tabular">{{ analytics.rangeText }}</text>
				<text class="source-tag" :class="{ live: analytics.isLive }">
					{{ analytics.isLive ? '含实测聚合' : '透明示例模型' }}
				</text>
			</view>

			<!-- 选中日的审计明细条 -->
			<view v-if="activeDay" class="audit-detail">
				<view class="audit-detail-head">
					<text class="audit-day">{{ activeDay.date }}</text>
					<text class="audit-total num-tabular">{{ activeDay.total }} / 100</text>
				</view>
				<view class="audit-breakdown-line num-tabular">
					光照 {{ activeDay.light }}/40 · 水分 {{ activeDay.water }}/40 · 守护 {{ activeDay.guard }}/20
				</view>
				<view class="audit-note">{{ activeDay.note }}</view>
			</view>

			<!-- 方形微圆角堆叠柱状图 + 发丝网格线 -->
			<view class="stack-plot">
				<view class="grid-lines">
					<view class="grid-line"></view>
					<view class="grid-line"></view>
					<view class="grid-line"></view>
					<view class="grid-line"></view>
				</view>
				<view class="stack-cols">
					<view
						v-for="(d, idx) in analytics.daily"
						:key="d.date"
						class="stack-col"
						:class="{ active: idx === selectedIdx }"
						@click="selectIdx(idx)"
					>
						<view class="stack-bar-box" :style="{ height: Math.max(8, d.total) + '%' }">
							<view
								v-if="d.light > 0"
								class="seg seg-light"
								:style="{ flex: d.light }"
							></view>
							<view
								v-if="d.water > 0"
								class="seg seg-water"
								:style="{ flex: d.water }"
							></view>
							<view
								v-if="d.guard > 0"
								class="seg seg-guard"
								:style="{ flex: d.guard }"
							></view>
						</view>
					</view>
				</view>
			</view>

			<!-- X 轴关键日期标签（首 / 中 / 尾） -->
			<view class="x-axis num-tabular">
				<text>{{ firstLabel }}</text>
				<text>{{ midLabel }}</text>
				<text>{{ lastLabel }}</text>
			</view>

			<!-- 图 2 同款竖色条图例 -->
			<view class="legend-grid">
				<view v-for="item in analytics.breakdown" :key="item.key" class="legend-cell">
					<view class="legend-bar" :style="{ background: item.color }"></view>
					<view class="legend-body">
						<text class="legend-name">{{ item.label }}</text>
						<text class="legend-pct num-tabular">{{ item.pct }}</text>
					</view>
				</view>
			</view>
		</view>

		<!-- 图 2：多维环境可审计折线图（对标图 3 风格，高清矢量 SVG） -->
		<view class="audit-card glass-card line-card">
			<view class="card-top">
				<view>
					<view class="card-title">多维趋势追踪</view>
					<view class="card-sub">按日对照三项养护得分变化轨迹</view>
				</view>
				<view class="metric-big">
					<text class="metric-big-label">均值</text>
					<text class="metric-big-val num-tabular">{{ avgTotal }}</text>
				</view>
			</view>

			<view class="svg-chart-wrap">
				<image class="svg-chart-img" :src="lineChartUri" mode="widthFix" />
			</view>

			<!-- 底部圆点图例（图 3 同款） -->
			<view class="dot-legend">
				<view class="dot-item">
					<view class="dot" style="background: #0a66d6"></view>
					<text>光照达标 (0–40)</text>
				</view>
				<view class="dot-item">
					<view class="dot" style="background: #ea7b2a"></view>
					<text>水分舒适 (0–40)</text>
				</view>
				<view class="dot-item">
					<view class="dot" style="background: #2b9e63"></view>
					<text>守护稳定 (0–20)</text>
				</view>
			</view>
		</view>
	</view>
</template>

<script>
import HelpTip from '@/components/help-tip/help-tip.vue'

export default {
	name: 'audit-charts',
	components: { HelpTip },
	props: {
		analytics: {
			type: Object,
			default: () => ({
				days: 7,
				isLive: false,
				rangeText: '',
				formulaNote: '',
				daily: [],
				breakdown: []
			})
		},
		days: { type: Number, default: 7 },
		dismissTick: { type: Number, default: 0 }
	},
	data() {
		return {
			selectedIdx: -1,
			auditHelpOpen: false
		}
	},
	watch: {
		dismissTick() {
			this.auditHelpOpen = false
		},
		'analytics.daily': {
			immediate: true,
			handler(list) {
				if (Array.isArray(list) && list.length) {
					this.selectedIdx = list.length - 1
				}
			}
		}
	},
	computed: {
		daily() {
			return Array.isArray(this.analytics && this.analytics.daily) ? this.analytics.daily : []
		},
		activeDay() {
			if (!this.daily.length) return null
			const i = this.selectedIdx >= 0 && this.selectedIdx < this.daily.length
				? this.selectedIdx
				: this.daily.length - 1
			return this.daily[i]
		},
		firstLabel() { return this.daily.length ? this.daily[0].date : '' },
		midLabel() { return this.daily.length > 2 ? this.daily[Math.floor(this.daily.length / 2)].date : '' },
		lastLabel() { return this.daily.length ? this.daily[this.daily.length - 1].date : '' },
		auditFormulaTip() {
			const base = (this.analytics && this.analytics.formulaNote) || '满分 100 = 光照达标(40) + 水分舒适(40) + 守护稳定(20)'
			return `${base}。光照按节点 A（缺失时参考节点 B）当日照度均值与 3000 lx 目标比值折算；水分按有效土壤湿度处于 30%–70% 舒适区的样本占比折算；守护由 B、C 板在线与无故障状态各计 10 分（故障或观察超时单板上限 5 分）。`
		},
		avgTotal() {
			if (!this.daily.length) return '—'
			const sum = this.daily.reduce((a, b) => a + (b.total || 0), 0)
			return Math.round(sum / this.daily.length)
		},
		/** 生成高分辨率无锯齿 SVG 折线图（微信小程序与 H5 100% 通用） */
		lineChartUri() {
			const pts = this.daily
			const W = 640
			const H = 260
			const padL = 52
			const padR = 20
			const padT = 18
			const padB = 38
			const plotW = W - padL - padR
			const plotH = H - padT - padB
			const maxY = 40

			const ticks = [0, 10, 20, 30, 40]
			const gridSvg = ticks.map((t) => {
				const y = (padT + plotH - (t / maxY) * plotH).toFixed(1)
				return `<line x1="${padL}" y1="${y}" x2="${W - padR}" y2="${y}" stroke="#ecebe6" stroke-width="1.2"/>` +
					`<text x="${padL - 12}" y="${Number(y) + 5}" text-anchor="end" fill="#8b928d" font-size="16" font-family="-apple-system,sans-serif">${t}</text>`
			}).join('')

			const makeLine = (key, color) => {
				if (!pts.length) return ''
				const coords = pts.map((p, idx) => {
					const x = pts.length === 1 ? padL + plotW / 2 : padL + (idx / (pts.length - 1)) * plotW
					const val = Math.max(0, Math.min(maxY, Number(p[key] || 0)))
					const y = padT + plotH - (val / maxY) * plotH
					return { x: x.toFixed(1), y: y.toFixed(1) }
				})
				const d = coords.map((c, i) => `${i === 0 ? 'M' : 'L'}${c.x} ${c.y}`).join(' ')
				const circles = coords.map((c) =>
					`<circle cx="${c.x}" cy="${c.y}" r="3.8" fill="#ffffff" stroke="${color}" stroke-width="2.2"/>`
				).join('')
				return `<path d="${d}" fill="none" stroke="${color}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>${circles}`
			}

			let xLabels = ''
			if (pts.length) {
				const idxSet = pts.length >= 3 ? [0, Math.floor(pts.length / 2), pts.length - 1] : [0, pts.length - 1]
				xLabels = idxSet.map((i) => {
					const x = pts.length === 1 ? padL + plotW / 2 : padL + (i / (pts.length - 1)) * plotW
					const anchor = i === 0 ? 'start' : (i === pts.length - 1 ? 'end' : 'middle')
					return `<text x="${x.toFixed(1)}" y="${H - 8}" text-anchor="${anchor}" fill="#767e79" font-size="16" font-family="-apple-system,sans-serif">${pts[i].date}</text>`
				}).join('')
			}

			const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}">${gridSvg}${makeLine('light', '#0a66d6')}${makeLine('water', '#ea7b2a')}${makeLine('guard', '#2b9e63')}${xLabels}</svg>`
			return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)
		}
	},
	methods: {
		selectIdx(idx) {
			this.selectedIdx = idx
		}
	}
}
</script>

<style scoped>
.audit-wrap {
	display: flex;
	flex-direction: column;
	gap: 20rpx;
}

.audit-card {
	padding: 28rpx 26rpx 26rpx;
}

.card-top {
	position: relative;
	z-index: 5;
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 16rpx;
}
.card-title-row {
	display: inline-flex;
	align-items: center;
	gap: 8rpx;
	min-width: 0;
}
.card-title {
	display: block;
	font-size: 30rpx;
	font-weight: 700;
	color: var(--ink);
	line-height: 32rpx;
}
.card-sub {
	font-size: 21rpx;
	color: var(--muted);
	margin-top: 4rpx;
}

.range-seg {
	display: flex;
	padding: 4rpx;
	border-radius: 999rpx;
	background: #f0efe9;
	flex-shrink: 0;
}
.range-btn {
	padding: 8rpx 20rpx;
	border-radius: 999rpx;
	font-size: 21rpx;
	font-weight: 600;
	color: var(--muted);
}
.range-btn.active {
	background: #ffffff;
	color: var(--ink);
	box-shadow: 0 2rpx 8rpx rgba(20, 22, 20, 0.08);
}

.date-bar {
	display: flex;
	align-items: center;
	justify-content: space-between;
	margin-top: 16rpx;
}
.date-range {
	font-size: 23rpx;
	font-weight: 600;
	color: var(--ink-2);
}
.source-tag {
	font-size: 19rpx;
	font-weight: 600;
	color: var(--muted);
	background: #f2f1ec;
	padding: 4rpx 14rpx;
	border-radius: 999rpx;
}
.source-tag.live {
	color: var(--pine-deep);
	background: var(--pine-soft);
}

.audit-detail {
	margin-top: 18rpx;
	padding: 18rpx 20rpx;
	border-radius: 18rpx;
	background: #f7f6f2;
	border: 1rpx solid var(--line);
}
.audit-detail-head {
	display: flex;
	align-items: center;
	justify-content: space-between;
}
.audit-day {
	font-size: 24rpx;
	font-weight: 700;
	color: var(--ink);
}
.audit-total {
	font-size: 26rpx;
	font-weight: 700;
	color: var(--cobalt);
}
.audit-breakdown-line {
	font-size: 21rpx;
	font-weight: 600;
	color: var(--ink-2);
	margin-top: 6rpx;
}
.audit-note {
	font-size: 21rpx;
	color: var(--muted);
	margin-top: 4rpx;
}

/* 方形堆叠柱状图（仿图 2） */
.stack-plot {
	position: relative;
	height: 230rpx;
	margin-top: 24rpx;
}
.grid-lines {
	position: absolute;
	top: 0;
	right: 0;
	bottom: 0;
	left: 0;
	display: flex;
	flex-direction: column;
	justify-content: space-between;
	pointer-events: none;
}
.grid-line {
	width: 100%;
	height: 1rpx;
	background: #ecebe6;
}
.stack-cols {
	position: relative;
	z-index: 2;
	height: 100%;
	display: flex;
	align-items: flex-end;
	justify-content: space-around;
	gap: 14rpx;
	padding: 0 6rpx;
}
.stack-col {
	flex: 1;
	height: 100%;
	display: flex;
	align-items: flex-end;
	justify-content: center;
	opacity: 0.78;
	transition: opacity 180ms ease, transform 180ms ease;
}
.stack-col.active {
	opacity: 1;
	transform: translateY(-2rpx);
}
.stack-bar-box {
	width: 100%;
	max-width: 54rpx;
	border-radius: 10rpx 10rpx 3rpx 3rpx;
	overflow: hidden;
	display: flex;
	flex-direction: column;
}
.seg-light { background: #0a66d6; }
.seg-water { background: #ea7b2a; }
.seg-guard { background: #2b9e63; }

.x-axis {
	display: flex;
	justify-content: space-between;
	font-size: 20rpx;
	color: var(--muted);
	margin-top: 12rpx;
	padding: 0 4rpx;
}

/* 图 2 同款竖色条图例 */
.legend-grid {
	display: grid;
	grid-template-columns: repeat(3, 1fr);
	gap: 14rpx;
	margin-top: 24rpx;
	padding-top: 20rpx;
	border-top: 1rpx solid var(--line);
}
.legend-cell {
	display: flex;
	align-items: stretch;
	gap: 12rpx;
}
.legend-bar {
	width: 6rpx;
	border-radius: 999rpx;
	flex-shrink: 0;
}
.legend-body {
	display: flex;
	flex-direction: column;
	gap: 2rpx;
}
.legend-name {
	font-size: 21rpx;
	color: var(--muted);
}
.legend-pct {
	font-size: 28rpx;
	font-weight: 700;
	color: var(--ink);
}

/* 图 3 同款折线图卡片 */
.metric-big {
	display: flex;
	flex-direction: column;
	align-items: flex-end;
}
.metric-big-label {
	font-size: 19rpx;
	color: var(--muted);
}
.metric-big-val {
	font-size: 40rpx;
	font-weight: 700;
	color: var(--ink);
	line-height: 1.1;
}
.svg-chart-wrap {
	margin-top: 18rpx;
	width: 100%;
}
.svg-chart-img {
	width: 100%;
	display: block;
}
.dot-legend {
	display: flex;
	flex-wrap: wrap;
	gap: 22rpx;
	margin-top: 14rpx;
	padding-top: 14rpx;
	border-top: 1rpx solid var(--line);
}
.dot-item {
	display: flex;
	align-items: center;
	gap: 8rpx;
	font-size: 20rpx;
	color: var(--ink-2);
}
.dot {
	width: 14rpx;
	height: 14rpx;
	border-radius: 50%;
}
</style>
