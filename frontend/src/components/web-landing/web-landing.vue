<template>
	<view class="wl-page">
		<!-- 手机微信直接扫开发联调 HTTP 二维码时的友好指引卡（彻底告别 ERR_UNKNOWN_URL_SCHEME） -->
		<view v-if="isMobileScanGuide" class="scan-guide-screen">
			<view class="sg-card">
				<view class="sg-wechat-row">
					<image class="wechat-logo" :src="wechatLogoUri" mode="aspectFit" />
					<text class="sg-brand">沐芽植物志 · 网页登录</text>
				</view>
				<text class="sg-title">请在小程序内完成扫码授权</text>
				<text class="sg-desc">
					当前服务端尚未开启微信官方太阳码直跳，请打开微信内的「沐芽植物志」小程序，进入底部「我的 → 扫一扫登录网页控制台」重新扫描电脑屏幕二维码即可登录。
				</text>
				<view v-if="guideTicket" class="sg-ticket-box">
					<text class="sg-ticket-lbl">本次登录会话标识已识别</text>
					<text class="sg-ticket-val mono">{{ guideTicket.slice(0, 8).toUpperCase() }}</text>
				</view>
			</view>
		</view>

		<!-- 桌面端主站：纯白艺术级产品展示页 + 右上角唤起微信登录浮窗 -->
		<template v-else>
			<!-- 呼吸感极淡彩雾光晕（对标智谱首页中央克制氛围光） -->
			<view class="wl-aura wl-aura--1"></view>
			<view class="wl-aura wl-aura--2"></view>

			<!-- 顶部极简导航栏（无任何开发态“后端在线”杂讯） -->
			<view class="wl-nav">
				<view class="wl-nav-inner">
					<view class="wl-brand" @click="scrollToSection('hero')">
						<view class="wl-brand-mark">
							<ui-icon name="sprout-color" :size="22" unit="px" />
						</view>
						<text class="wl-brand-name">沐芽</text>
					</view>

					<view class="wl-nav-links">
						<text class="wl-link" @click="scrollToSection('hero')">产品概览</text>
						<text class="wl-link" @click="scrollToSection('capabilities')">三板协同</text>
						<text class="wl-link" @click="scrollToSection('capabilities')">安全联锁</text>
						<text class="wl-link" @click="scrollToSection('capabilities')">数据审计</text>
					</view>

					<view class="wl-nav-actions">
						<text class="wl-console-link" @click="onEnterConsoleClick">控制台</text>
						<view class="wl-login-btn" @click="onTopAuthClick">
							<text>{{ hasToken ? '进入工作台' : '登录 / 注册' }}</text>
						</view>
					</view>
				</view>
			</view>

			<!-- 核心艺术主舞台 -->
			<view id="wl-sec-hero" class="wl-hero">
				<text class="wl-h1">不止盆栽，构建可感知的桌面生命舱</text>
				<text class="wl-lead">
					光学与基质微气候实时感知，硬件级开盖安全联锁，微信小程序与桌面控制台同源协同
				</text>

				<!-- 仿智谱胶囊交互引导栏：点击直接唤起微信扫码或进入控制台 -->
				<view class="wl-prompt-bar" @click="onEnterConsoleClick">
					<view class="wl-prompt-dot"></view>
					<text class="wl-prompt-text">{{ activePromptLine }}</text>
					<view class="wl-prompt-go">
						<text class="wl-go-arrow">→</text>
					</view>
				</view>

				<!-- 3D 工业设计主视觉舞台（两版棚拍纯白渲染图无缝切换 + 动态轨道与悬浮遥测微胶囊） -->
				<view class="wl-stage">
					<!-- 极细动态几何光轨 SVG -->
					<image class="wl-orbit-svg" :src="orbitSvgUri" mode="aspectFit" />

					<view class="wl-art-frame">
						<image
							class="wl-hero-img"
							:class="{ 'is-switching': artSwitching }"
							:src="currentHeroArt"
							mode="aspectFit"
						/>
					</view>

					<!-- 3 枚轻盈悬浮呼吸微指标（纯视觉化传达三板核心能力，拒绝大段说明文字） -->
					<view class="float-chip float-chip--left">
						<view class="fc-dot fc-dot--amber"></view>
						<view class="fc-col">
							<text class="fc-val mono">2,450 lx</text>
							<text class="fc-lbl">环形柔光自适应感知</text>
						</view>
					</view>

					<view class="float-chip float-chip--right-top">
						<view class="fc-dot fc-dot--emerald"></view>
						<view class="fc-col">
							<text class="fc-val mono">LID · CLOSED</text>
							<text class="fc-lbl">姿态守护实时联锁</text>
						</view>
					</view>

					<view class="float-chip float-chip--right-bot">
						<view class="fc-dot fc-dot--cobalt"></view>
						<view class="fc-col">
							<text class="fc-val mono">≤ 3.0s · SAFE</text>
							<text class="fc-lbl">板端独立定量限流</text>
						</view>
					</view>
				</view>

				<!-- 双镜头艺术视角切换胶囊 -->
				<view class="wl-lens-switch">
					<view
						class="wl-lens-pill"
						:class="{ 'is-active': heroLens === 'chamber' }"
						@click="switchHeroLens('chamber')"
					>养成舱主机视角</view>
					<view
						class="wl-lens-pill"
						:class="{ 'is-active': heroLens === 'sprout' }"
						@click="switchHeroLens('sprout')"
					>沐芽微生态视角</view>
				</view>
			</view>

			<!-- 下半区：对标智谱极简三联白色艺术特性卡（纯产品宣传与交互演示，不触发登录弹窗） -->
			<view id="wl-sec-capabilities" class="wl-bento-section">
				<text class="wl-sec-title">三板协同架构，从日常陪伴到专业审计</text>

				<view class="wl-bento-grid">
					<view
						class="wl-bento-card"
						:class="{ 'is-active': nfcDemoLinked }"
						@click="toggleNfcDemo"
					>
						<view class="bc-head-row">
							<view class="bc-icon-pill">
								<ui-icon name="nfc" :size="18" unit="px" color="#ffffff" />
							</view>
							<text class="bc-interact-tag">{{ nfcDemoLinked ? '三板已互联' : '点击演示联机' }}</text>
						</view>
						<text class="bc-title">NFC 一触入舱</text>
						<image class="bc-art" :src="activeMeshDiagramUri" mode="aspectFit" />
						<text class="bc-desc">
							手机轻触主控板 B 板载 NFC 即可完成认领，采集板 A 与守护板 C 自动打包关联，双端身份天然合一。
						</text>
					</view>

					<view
						class="wl-bento-card"
						:class="{ 'is-active': guardDemoOpen }"
						@click="toggleGuardDemo"
					>
						<view class="bc-head-row">
							<view class="bc-icon-pill">
								<ui-icon name="shield" :size="18" unit="px" color="#ffffff" />
							</view>
							<text class="bc-interact-tag">{{ guardDemoOpen ? '模拟开盖锁泵中' : '点击切换盖态' }}</text>
						</view>
						<text class="bc-title">硬件级安全联锁</text>
						<image class="bc-art" :src="activeGuardDiagramUri" mode="aspectFit" />
						<text class="bc-desc">
							单次浇水可设 5～60 秒。B 板独立计时，停泵后至少冷却 60 秒，无法确认花盆直立时停止浇水。
						</text>
					</view>

					<view
						class="wl-bento-card"
						:class="{ 'is-active': auditDemo30d }"
						@click="toggleAuditDemo"
					>
						<view class="bc-head-row">
							<view class="bc-icon-pill">
								<ui-icon name="layers" :size="18" unit="px" color="#ffffff" />
							</view>
							<text class="bc-interact-tag">{{ auditDemo30d ? '30 日均值 94 分' : '点击切换周期' }}</text>
						</view>
						<text class="bc-title">可审计三维指数</text>
						<image class="bc-art" :src="activeAuditDiagramUri" mode="aspectFit" />
						<text class="bc-desc">
							按日透明拆解光照、水分与安全守护构成曲线，支持 5 秒防误触规则微调与完整遥测溯源。
						</text>
					</view>
				</view>
			</view>

			<view class="wl-footer">
				<text>版权所有 © 2026 沐芽 · BearPi-HM Nano 智能植物养成舱系统</text>
			</view>

			<!-- ==================== 智谱风浮动「微信登录」模态窗口 ==================== -->
			<view v-if="modalOpen" class="wl-modal-mask" @click="closeLoginModal">
				<view class="wl-modal" @click.stop>
					<!-- 顶部丝绸几何流光波纹艺术头图（无缝渐入纯白底） -->
					<view class="wm-banner">
						<image class="wm-banner-img" :src="modalWaveImg" mode="aspectFill" />
						<view class="wm-banner-fade"></view>
						<view class="wm-banner-brand">
							<ui-icon name="sprout-color" :size="18" unit="px" />
							<text class="wm-banner-name">沐芽</text>
						</view>
						<view class="wm-close" @click="closeLoginModal">
							<text class="wm-close-txt">×</text>
						</view>
					</view>

					<!-- 官方微信双气泡 Logo + 微信登录标题区（严格对齐图七与图二） -->
					<view class="wm-body">
						<view class="wm-wechat-head">
							<image class="wechat-logo" :src="wechatLogoUri" mode="aspectFit" />
							<text class="wm-title">微信登录</text>
						</view>
						<text class="wm-subtitle">
							{{ wxacodeAvailable ? '使用微信扫描二维码登录' : '使用微信「沐芽植物志」小程序扫码登录' }}
						</text>

						<!-- 纯净居中二维码画框 -->
						<view class="wm-qr-wrap">
							<view class="wm-qr-box">
								<image
									v-if="activeQrImage"
									class="wm-qr-img"
									:src="activeQrImage"
									mode="aspectFit"
								/>
								<view v-else class="wm-qr-loading">
									<view class="wm-spin"></view>
								</view>

								<!-- 已扫码态 -->
								<view v-if="qrStatus === 'SCANNED'" class="wm-qr-mask">
									<view class="wm-ok-circle">
										<ui-icon name="check" :size="20" unit="px" color="#ffffff" />
									</view>
									<text class="wm-mask-title">已扫码</text>
									<text class="wm-mask-sub">
										{{ qrScannedNickname ? `${qrScannedNickname} · ` : '' }}请在手机核对确认码并允许登录
									</text>
								</view>

								<!-- 已确认跳转态 -->
								<view v-else-if="qrStatus === 'CONFIRMED'" class="wm-qr-mask">
									<view class="wm-spin"></view>
									<text class="wm-mask-title">登录成功</text>
									<text class="wm-mask-sub">正在进入控制台…</text>
								</view>

								<!-- 失效 / 拒绝 / 异常态 -->
								<view
									v-else-if="qrStatus === 'EXPIRED' || qrStatus === 'REJECTED' || qrStatus === 'ERROR'"
									class="wm-qr-mask"
								>
									<text class="wm-mask-title">
										{{ qrStatus === 'REJECTED' ? '已取消登录' : (qrStatus === 'EXPIRED' ? '二维码已失效' : '连接服务失败') }}
									</text>
									<view class="wm-refresh-btn" @click="initQrSession">
										<ui-icon name="refresh" :size="14" unit="px" color="#ffffff" />
										<text>刷新二维码</text>
									</view>
								</view>
							</view>
						</view>

						<!-- 极简确认码与操作底栏（克制干净，绝不堆砌杂乱文字） -->
						<view v-if="qrConfirmCode && (qrStatus === 'PENDING' || qrStatus === 'SCANNED')" class="wm-code-pill">
							<text class="wm-code-lbl">确认码</text>
							<text class="wm-code-val mono">{{ spacedConfirmCode }}</text>
							<view class="wm-code-refresh" title="刷新二维码" @click="initQrSession">
								<ui-icon name="refresh" :size="13" unit="px" color="#64748b" />
							</view>
						</view>

						<text class="wm-foot-hint">
							{{ wxacodeAvailable
								? '首次扫码将自动拉起小程序完成账号创建'
								: '打开小程序 → 我的 → 扫一扫登录网页控制台' }}
						</text>
					</view>
				</view>
			</view>
		</template>
	</view>
</template>

<script>
import UiIcon from '@/components/ui-icon/ui-icon.vue'
import heroChamberImg from '@/assets/web/hero-chamber.jpg'
import domeSproutImg from '@/assets/web/dome-sprout.jpg'
import modalWaveImg from '@/assets/web/modal-wave.jpg'
import { generateQrSvgDataUri } from '@/utils/qrcode.js'
import {
	getAuthToken,
	createWebQrLogin,
	pollWebQrLogin,
	exchangeWebQr
} from '@/api/account.js'
import {
	getWebPathname,
	getWebSearchParams,
	sanitizeRedirectTarget,
	navigateWeb,
	syncBrowserUrl
} from '@/utils/web-routes.js'

/** 官方微信双气泡矢量图标（翠绿主气泡 + 浅灰白副气泡，高清无锯齿） */
function buildWechatLogoUri() {
	const svg =
		`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 36 32">` +
		`<path d="M13.6 4C6.9 4 1.5 8.5 1.5 14.1c0 3.1 1.7 5.8 4.4 7.7l-1.1 3.4 3.9-2c1.5.5 3.1.8 4.9.8.6 0 1.2 0 1.8-.1-.4-1.1-.6-2.2-.6-3.4 0-5.4 5.1-9.8 11.4-9.8.5 0 1 0 1.5.1C26.5 6.8 20.6 4 13.6 4Z" fill="#07C160"/>` +
		`<circle cx="9.6" cy="11.2" r="1.45" fill="#064e28"/>` +
		`<circle cx="17.2" cy="11.2" r="1.45" fill="#064e28"/>` +
		`<path d="M25.2 12.2c-5.4 0-9.8 3.7-9.8 8.2 0 4.6 4.4 8.3 9.8 8.3 1.3 0 2.6-.2 3.8-.6l3.1 1.6-.9-2.7c2.3-1.6 3.8-3.9 3.8-6.6 0-4.5-4.4-8.2-9.8-8.2Z" fill="#F2F4F7" stroke="#DCDFE6" stroke-width="0.9"/>` +
		`<circle cx="22" cy="18.3" r="1.25" fill="#606873"/>` +
		`<circle cx="28.3" cy="18.3" r="1.25" fill="#606873"/>` +
		`</svg>`
	return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)
}

function buildOrbitSvgUri() {
	const svg =
		`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 760 440" fill="none">` +
		`<ellipse cx="380" cy="240" rx="280" ry="96" stroke="#E2E8F0" stroke-width="1" stroke-dasharray="4 6"/>` +
		`<ellipse cx="380" cy="240" rx="348" ry="126" stroke="#F1F5F9" stroke-width="1"/>` +
		`<circle cx="104" cy="224" r="4" fill="#10B981" opacity="0.55"/>` +
		`<circle cx="654" cy="258" r="4" fill="#3B82F6" opacity="0.5"/>` +
		`</svg>`
	return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)
}

function buildMeshDiagramUri(linked = false) {
	const lineStroke = linked ? '#10B981' : '#CBD5E1'
	const lineDash = linked ? '' : 'stroke-dasharray="4 4"'
	const sideFill = linked ? '#ECFDF5' : '#F8FAFC'
	const sideBorder = linked ? '#A7F3D0' : '#E2E8F0'
	const sideText = linked ? '#065F46' : '#334155'
	const hubBg = linked ? '#059669' : '#111315'
	const subTxt = linked ? 'SYNC' : 'NFC'
	const svg =
		`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 280 92" fill="none">` +
		`<line x1="56" y1="46" x2="122" y2="46" stroke="${lineStroke}" stroke-width="${linked ? 2.2 : 1.5}" ${lineDash}/>` +
		`<line x1="158" y1="46" x2="224" y2="46" stroke="${lineStroke}" stroke-width="${linked ? 2.2 : 1.5}" ${lineDash}/>` +
		`<rect x="18" y="24" width="44" height="44" rx="12" fill="${sideFill}" stroke="${sideBorder}"/>` +
		`<text x="40" y="51" text-anchor="middle" fill="${sideText}" font-size="14" font-weight="700" font-family="sans-serif">A</text>` +
		`<rect x="114" y="18" width="52" height="56" rx="14" fill="${hubBg}"/>` +
		`<text x="140" y="45" text-anchor="middle" fill="#FFFFFF" font-size="15" font-weight="700" font-family="sans-serif">B</text>` +
		`<text x="140" y="61" text-anchor="middle" fill="#D1FAE5" font-size="9" font-weight="600" font-family="sans-serif">${subTxt}</text>` +
		`<rect x="218" y="24" width="44" height="44" rx="12" fill="${sideFill}" stroke="${sideBorder}"/>` +
		`<text x="240" y="51" text-anchor="middle" fill="${sideText}" font-size="14" font-weight="700" font-family="sans-serif">C</text>` +
		`</svg>`
	return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)
}

function buildGuardDiagramUri(openLid = false) {
	const leftBg = openLid ? '#FFFBEB' : '#ECFDF5'
	const leftBd = openLid ? '#FDE68A' : '#D1FAE5'
	const leftDot = openLid ? '#D97706' : '#10B981'
	const leftTxtColor = openLid ? '#92400E' : '#065F46'
	const leftLabel = openLid ? '检测开盖' : '限时 ≤ 3.0s'
	const rightBg = openLid ? '#FEF2F2' : '#F8FAFC'
	const rightBd = openLid ? '#FECACA' : '#E2E8F0'
	const rightDot = openLid ? '#DC2626' : '#0F172A'
	const rightTxtColor = openLid ? '#991B1B' : '#334155'
	const rightLabel = openLid ? '已锁死水泵' : '开盖即锁泵'
	const svg =
		`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 280 92" fill="none">` +
		`<rect x="16" y="24" width="118" height="44" rx="22" fill="${leftBg}" stroke="${leftBd}"/>` +
		`<circle cx="38" cy="46" r="5" fill="${leftDot}"/>` +
		`<text x="52" y="50" fill="${leftTxtColor}" font-size="12" font-weight="700" font-family="-apple-system,PingFang SC,sans-serif">${leftLabel}</text>` +
		`<rect x="146" y="24" width="118" height="44" rx="22" fill="${rightBg}" stroke="${rightBd}"/>` +
		`<circle cx="168" cy="46" r="5" fill="${rightDot}"/>` +
		`<text x="182" y="50" fill="${rightTxtColor}" font-size="12" font-weight="700" font-family="-apple-system,PingFang SC,sans-serif">${rightLabel}</text>` +
		`</svg>`
	return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)
}

function buildAuditDiagramUri(longRange = false) {
	const bars = longRange ? [36, 46, 56, 62] : [26, 40, 48, 54]
	const ys = bars.map((h) => 74 - h)
	const line = longRange
		? 'M174 52 C192 42, 212 36, 232 24 C242 18, 250 15, 256 14'
		: 'M174 60 C192 58, 204 34, 224 30 C236 28, 246 22, 256 18'
	const endY = longRange ? 14 : 18
	const svg =
		`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 280 92" fill="none">` +
		`<rect x="30" y="${ys[0]}" width="16" height="${bars[0]}" rx="4" fill="#DBEAFE"/>` +
		`<rect x="64" y="${ys[1]}" width="16" height="${bars[1]}" rx="4" fill="#93C5FD"/>` +
		`<rect x="98" y="${ys[2]}" width="16" height="${bars[2]}" rx="4" fill="#3B82F6"/>` +
		`<rect x="132" y="${ys[3]}" width="16" height="${bars[3]}" rx="4" fill="#10B981"/>` +
		`<path d="${line}" stroke="#111315" stroke-width="2.4" stroke-linecap="round"/>` +
		`<circle cx="256" cy="${endY}" r="4" fill="#10B981"/>` +
		`</svg>`
	return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)
}

const PROMPT_LINES = [
	'实时查看 A / B / C 三板光学与微气候遥测…',
	'审计近 7 天与 30 天光照、水分、安全守护三维曲线…',
	'配置养成舱守护阈值，支持 5 秒防误触即时撤销…'
]

export default {
	name: 'web-landing',
	components: { UiIcon },
	props: {
		initialModalOpen: { type: Boolean, default: false }
	},
	data() {
		return {
			heroChamberImg,
			domeSproutImg,
			modalWaveImg,
			wechatLogoUri: buildWechatLogoUri(),
			orbitSvgUri: buildOrbitSvgUri(),

			hasToken: !!getAuthToken(),
			heroLens: 'chamber',
			artSwitching: false,
			promptIdx: 0,

			nfcDemoLinked: false,
			guardDemoOpen: false,
			auditDemo30d: false,

			isMobileScanGuide: false,
			guideTicket: '',

			modalOpen: this.initialModalOpen,
			redirectTarget: '/console/overview',

			qrTicket: '',
			qrPollSecret: '',
			qrConfirmCode: '',
			qrExpiresAt: 0,
			wxacodeDataUrl: '',
			wxacodeAvailable: false,
			svgQrDataUri: '',
			qrStatus: 'LOADING',
			qrScannedNickname: ''
		}
	},
	computed: {
		currentHeroArt() {
			return this.heroLens === 'chamber' ? this.heroChamberImg : this.domeSproutImg
		},
		activePromptLine() {
			return PROMPT_LINES[this.promptIdx % PROMPT_LINES.length]
		},
		activeMeshDiagramUri() {
			return buildMeshDiagramUri(this.nfcDemoLinked)
		},
		activeGuardDiagramUri() {
			return buildGuardDiagramUri(this.guardDemoOpen)
		},
		activeAuditDiagramUri() {
			return buildAuditDiagramUri(this.auditDemo30d)
		},
		activeQrImage() {
			if (this.wxacodeAvailable && this.wxacodeDataUrl) {
				return this.wxacodeDataUrl
			}
			return this.svgQrDataUri
		},
		spacedConfirmCode() {
			return String(this.qrConfirmCode || '').split('').join(' ')
		}
	},
	mounted() {
		this._qrPollTimer = null
		this._qrExpireTimer = null
		this._promptTimer = setInterval(() => {
			this.promptIdx = (this.promptIdx + 1) % PROMPT_LINES.length
		}, 3800)

		this.hasToken = !!getAuthToken()
		const params = getWebSearchParams()
		const pathname = getWebPathname()

		if (params.get('scan_guide') === '1') {
			this.isMobileScanGuide = true
			this.guideTicket = params.get('ticket') || ''
			return
		}

		this.redirectTarget = sanitizeRedirectTarget(params.get('redirect'))
		const wantsLogin =
			this.initialModalOpen ||
			pathname === '/login' ||
			pathname === '/pages/login/login' ||
			params.has('redirect')

		if (wantsLogin) {
			if (this.hasToken) {
				navigateWeb(this.redirectTarget, { replace: true })
				return
			}
			this.openLoginModal({ syncUrl: false })
		}
	},
	beforeUnmount() {
		this.cleanupTimers()
	},
	beforeDestroy() {
		this.cleanupTimers()
	},
	methods: {
		cleanupTimers() {
			this.stopQrTimers()
			if (this._promptTimer) {
				clearInterval(this._promptTimer)
				this._promptTimer = null
			}
		},
		stopQrTimers() {
			if (this._qrPollTimer) { clearInterval(this._qrPollTimer); this._qrPollTimer = null }
			if (this._qrExpireTimer) { clearInterval(this._qrExpireTimer); this._qrExpireTimer = null }
		},
		switchHeroLens(lens) {
			if (this.heroLens === lens) return
			this.artSwitching = true
			setTimeout(() => {
				this.heroLens = lens
				this.artSwitching = false
			}, 150)
		},
		toggleNfcDemo() {
			this.nfcDemoLinked = !this.nfcDemoLinked
		},
		toggleGuardDemo() {
			this.guardDemoOpen = !this.guardDemoOpen
		},
		toggleAuditDemo() {
			this.auditDemo30d = !this.auditDemo30d
		},
		scrollToSection(sec) {
			// #ifdef H5
			if (typeof document !== 'undefined') {
				const el = document.getElementById('wl-sec-' + sec)
				if (el && el.scrollIntoView) {
					el.scrollIntoView({ behavior: 'smooth', block: 'start' })
				}
			}
			// #endif
		},
		onTopAuthClick() {
			this.hasToken = !!getAuthToken()
			if (this.hasToken) {
				navigateWeb('/console/overview')
				return
			}
			this.openLoginModal()
		},
		onEnterConsoleClick() {
			this.hasToken = !!getAuthToken()
			if (this.hasToken) {
				navigateWeb('/console/overview')
				return
			}
			this.redirectTarget = '/console/overview'
			this.openLoginModal()
		},
		openLoginModal({ syncUrl = true } = {}) {
			this.modalOpen = true
			if (syncUrl) {
				const q = this.redirectTarget && this.redirectTarget !== '/console/overview'
					? `?redirect=${encodeURIComponent(this.redirectTarget)}`
					: ''
				syncBrowserUrl('/login' + q)
			}
			this.initQrSession()
		},
		closeLoginModal() {
			this.modalOpen = false
			this.stopQrTimers()
			syncBrowserUrl('/')
		},

		/** 构建标准 HTTP(S) 二维码内容，既支持小程序内 scanCode 解析 ticket，又绝不触发微信原生扫一扫 ERR_UNKNOWN_URL_SCHEME */
		buildSafeHttpQrContent(ticket) {
			// #ifdef H5
			if (typeof window !== 'undefined' && window.location && window.location.origin) {
				return `${window.location.origin}/login?scan_guide=1&ticket=${encodeURIComponent(ticket)}`
			}
			// #endif
			return `https://sproutsync.local/login?scan_guide=1&ticket=${encodeURIComponent(ticket)}`
		},

		async initQrSession() {
			this.stopQrTimers()
			this.qrStatus = 'LOADING'
			this.qrScannedNickname = ''
			try {
				const res = await createWebQrLogin()
				this.qrTicket = res.ticket || ''
				this.qrPollSecret = res.pollSecret || ''
				this.qrConfirmCode = res.confirmCode || ''
				this.wxacodeDataUrl = res.wxacodeDataUrl || ''
				this.wxacodeAvailable =
					typeof res.wxacodeDataUrl === 'string' && res.wxacodeDataUrl.startsWith('data:image/')
				this.svgQrDataUri = generateQrSvgDataUri(this.buildSafeHttpQrContent(this.qrTicket))
				this.qrExpiresAt = res.expiresAt ? new Date(res.expiresAt).getTime() : Date.now() + 120000
				this.qrStatus = 'PENDING'

				this._qrExpireTimer = setInterval(() => {
					if (Date.now() >= this.qrExpiresAt && (this.qrStatus === 'PENDING' || this.qrStatus === 'SCANNED')) {
						this.qrStatus = 'EXPIRED'
						this.stopQrTimers()
					}
				}, 1000)

				this._qrPollTimer = setInterval(() => {
					this.pollQrOnce()
				}, 2000)
			} catch (e) {
				this.qrStatus = 'ERROR'
			}
		},
		async pollQrOnce() {
			if (!this.modalOpen || !this.qrTicket || !this.qrPollSecret) return
			if (this.qrStatus !== 'PENDING' && this.qrStatus !== 'SCANNED') return
			try {
				const res = await pollWebQrLogin({
					ticket: this.qrTicket,
					pollSecret: this.qrPollSecret
				})
				const st = res && (res.consumed ? 'CONSUMED' : (res.state || res.status))
				if (!st) return
				if (res.scannedByNickname) this.qrScannedNickname = res.scannedByNickname
				if (st === 'SCANNED') {
					this.qrStatus = 'SCANNED'
				} else if (st === 'CONFIRMED') {
					this.qrStatus = 'CONFIRMED'
					this.stopQrTimers()
					await exchangeWebQr({
						ticket: this.qrTicket,
						pollSecret: this.qrPollSecret
					})
					this.hasToken = true
					navigateWeb(this.redirectTarget || '/console/overview', { replace: true })
				} else if (st === 'REJECTED') {
					this.qrStatus = 'REJECTED'
					this.stopQrTimers()
				} else if (st === 'EXPIRED' || st === 'CONSUMED') {
					this.qrStatus = 'EXPIRED'
					this.stopQrTimers()
				}
			} catch (e) {}
		}
	}
}
</script>

<style scoped>
/* ============================================================
   SproutSync · 纯白旗舰产品主页 + 智谱风浮动微信登录窗口
   ============================================================ */
.wl-page {
	min-height: 100vh;
	background: #ffffff;
	color: #0f172a;
	font-family: -apple-system, BlinkMacSystemFont, 'SF Pro Display', 'PingFang SC', 'Helvetica Neue', sans-serif;
	position: relative;
	overflow-x: hidden;
	box-sizing: border-box;
}

/* 中央极轻柔呼吸彩雾氛围光（纯白基底上的空气感） */
.wl-aura {
	position: absolute;
	border-radius: 50%;
	pointer-events: none;
	filter: blur(72px);
	z-index: 0;
}
.wl-aura--1 {
	width: 560px;
	height: 320px;
	top: 120px;
	left: 50%;
	transform: translateX(-56%);
	background: radial-gradient(circle, rgba(224, 242, 254, 0.55) 0%, rgba(236, 253, 245, 0.35) 52%, rgba(255, 255, 255, 0) 75%);
	animation: aura-breathe 10s ease-in-out infinite alternate;
}
.wl-aura--2 {
	width: 440px;
	height: 280px;
	top: 170px;
	left: 50%;
	transform: translateX(-20%);
	background: radial-gradient(circle, rgba(243, 232, 255, 0.38) 0%, rgba(254, 243, 199, 0.22) 55%, rgba(255, 255, 255, 0) 76%);
	animation: aura-breathe 13s ease-in-out infinite alternate-reverse;
}
@keyframes aura-breathe {
	0% { opacity: 0.72; transform: translateX(-52%) translateY(0) scale(0.98); }
	100% { opacity: 1; transform: translateX(-46%) translateY(10px) scale(1.05); }
}

/* 顶部极简毛玻璃白导航 */
.wl-nav {
	position: sticky;
	top: 0;
	z-index: 40;
	height: 68px;
	background: rgba(255, 255, 255, 0.86);
	backdrop-filter: blur(16px);
	-webkit-backdrop-filter: blur(16px);
	border-bottom: 1px solid rgba(15, 23, 42, 0.045);
}
.wl-nav-inner {
	max-width: 1240px;
	height: 100%;
	margin: 0 auto;
	padding: 0 32px;
	display: flex;
	align-items: center;
	justify-content: space-between;
	box-sizing: border-box;
}
.wl-brand {
	display: flex;
	align-items: center;
	gap: 9px;
	cursor: pointer;
}
.wl-brand-mark {
	width: 34px;
	height: 34px;
	border-radius: 10px;
	background: #f8fafc;
	border: 1px solid rgba(15, 23, 42, 0.07);
	display: flex;
	align-items: center;
	justify-content: center;
}
.wl-brand-name {
	font-size: 18px;
	font-weight: 700;
	color: #0f172a;
	letter-spacing: 0.4px;
}

.wl-nav-links {
	display: flex;
	align-items: center;
	gap: 34px;
}
.wl-link {
	font-size: 14px;
	font-weight: 500;
	color: #475569;
	cursor: pointer;
	transition: color 150ms ease;
}
.wl-link:hover { color: #0f172a; }

.wl-nav-actions {
	display: flex;
	align-items: center;
	gap: 20px;
}
.wl-console-link {
	font-size: 14px;
	font-weight: 500;
	color: #334155;
	cursor: pointer;
}
.wl-console-link:hover { color: #0f172a; }
.wl-login-btn {
	height: 36px;
	padding: 0 18px;
	border-radius: 999px;
	background: #111315;
	color: #ffffff;
	font-size: 13px;
	font-weight: 600;
	display: inline-flex;
	align-items: center;
	justify-content: center;
	cursor: pointer;
	transition: transform 160ms ease, background-color 160ms ease, box-shadow 160ms ease;
	box-shadow: 0 4px 14px rgba(17, 19, 21, 0.14);
}
.wl-login-btn:hover {
	background: #22262a;
	transform: translateY(-1px);
}

/* 主视觉英雄区 */
.wl-hero {
	position: relative;
	z-index: 2;
	max-width: 1120px;
	margin: 0 auto;
	padding: 58px 24px 28px;
	display: flex;
	flex-direction: column;
	align-items: center;
	text-align: center;
}
.wl-h1 {
	font-size: 42px;
	font-weight: 700;
	color: #0f172a;
	letter-spacing: -0.9px;
	line-height: 1.22;
}
.wl-lead {
	margin-top: 14px;
	font-size: 15px;
	color: #64748b;
	max-width: 620px;
	line-height: 1.6;
}

/* 仿智谱中央灵动胶囊框 */
.wl-prompt-bar {
	margin-top: 28px;
	width: 100%;
	max-width: 500px;
	height: 52px;
	padding: 0 8px 0 20px;
	border-radius: 999px;
	background: rgba(255, 255, 255, 0.92);
	border: 1px solid rgba(15, 23, 42, 0.08);
	box-shadow: 0 10px 32px rgba(15, 23, 42, 0.055);
	display: flex;
	align-items: center;
	gap: 12px;
	cursor: pointer;
	transition: border-color 180ms ease, box-shadow 180ms ease, transform 180ms ease;
	box-sizing: border-box;
}
.wl-prompt-bar:hover {
	border-color: rgba(15, 23, 42, 0.18);
	box-shadow: 0 14px 36px rgba(15, 23, 42, 0.085);
	transform: translateY(-1px);
}
.wl-prompt-dot {
	width: 8px;
	height: 8px;
	border-radius: 50%;
	background: #10b981;
	box-shadow: 0 0 0 4px rgba(16, 185, 129, 0.15);
	flex-shrink: 0;
}
.wl-prompt-text {
	flex: 1;
	text-align: left;
	font-size: 14px;
	color: #475569;
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
}
.wl-prompt-go {
	width: 36px;
	height: 36px;
	border-radius: 50%;
	background: #111315;
	color: #ffffff;
	display: flex;
	align-items: center;
	justify-content: center;
	flex-shrink: 0;
}
.wl-go-arrow { font-size: 15px; font-weight: 700; line-height: 1; }

/* 3D 植物舱艺术中心舞台 */
.wl-stage {
	position: relative;
	margin-top: 18px;
	width: 100%;
	max-width: 780px;
	height: 380px;
	display: flex;
	align-items: center;
	justify-content: center;
}
.wl-orbit-svg {
	position: absolute;
	width: 740px;
	height: 400px;
	pointer-events: none;
	opacity: 0.85;
}
.wl-art-frame {
	position: relative;
	z-index: 2;
	width: 440px;
	height: 356px;
	display: flex;
	align-items: center;
	justify-content: center;
}
.wl-hero-img {
	width: 100%;
	height: 100%;
	mix-blend-mode: multiply;
	filter: brightness(1.025) contrast(1.03);
	-webkit-mask-image: radial-gradient(ellipse 68% 72% at 50% 50%, #000000 66%, transparent 98%);
	mask-image: radial-gradient(ellipse 68% 72% at 50% 50%, #000000 66%, transparent 98%);
	transition: opacity 220ms ease, transform 420ms cubic-bezier(0.22, 1, 0.36, 1);
	animation: chamber-levitate 6s ease-in-out infinite;
}
.wl-hero-img.is-switching {
	opacity: 0.25;
	transform: scale(0.96);
}
@keyframes chamber-levitate {
	0%, 100% { transform: translateY(0px); }
	50% { transform: translateY(-7px); }
}

/* 悬浮玻璃遥测微胶囊 */
.float-chip {
	position: absolute;
	z-index: 4;
	padding: 10px 16px;
	border-radius: 16px;
	background: rgba(255, 255, 255, 0.88);
	backdrop-filter: blur(14px);
	-webkit-backdrop-filter: blur(14px);
	border: 1px solid rgba(15, 23, 42, 0.07);
	box-shadow: 0 12px 30px rgba(15, 23, 42, 0.06);
	display: flex;
	align-items: center;
	gap: 11px;
	text-align: left;
}
.float-chip--left {
	left: 34px;
	top: 104px;
	animation: chip-float 5.2s ease-in-out infinite;
}
.float-chip--right-top {
	right: 36px;
	top: 72px;
	animation: chip-float 6.1s ease-in-out 0.8s infinite;
}
.float-chip--right-bot {
	right: 48px;
	bottom: 58px;
	animation: chip-float 5.6s ease-in-out 1.5s infinite;
}
@keyframes chip-float {
	0%, 100% { transform: translateY(0); }
	50% { transform: translateY(-8px); }
}
.fc-dot { width: 8px; height: 8px; border-radius: 50%; flex-shrink: 0; }
.fc-dot--amber { background: #f59e0b; box-shadow: 0 0 0 4px rgba(245, 158, 11, 0.15); }
.fc-dot--emerald { background: #10b981; box-shadow: 0 0 0 4px rgba(16, 185, 129, 0.15); }
.fc-dot--cobalt { background: #2563eb; box-shadow: 0 0 0 4px rgba(37, 99, 235, 0.15); }
.fc-col { display: flex; flex-direction: column; }
.fc-val { font-size: 13px; font-weight: 700; color: #0f172a; line-height: 1.2; }
.fc-lbl { font-size: 11px; color: #64748b; margin-top: 2px; }

/* 艺术视角切换胶囊 */
.wl-lens-switch {
	display: inline-flex;
	padding: 4px;
	border-radius: 999px;
	background: #f1f5f9;
	gap: 4px;
}
.wl-lens-pill {
	padding: 6px 16px;
	border-radius: 999px;
	font-size: 12px;
	font-weight: 600;
	color: #64748b;
	cursor: pointer;
	transition: background-color 160ms ease, color 160ms ease;
}
.wl-lens-pill.is-active {
	background: #ffffff;
	color: #0f172a;
	box-shadow: 0 2px 8px rgba(15, 23, 42, 0.06);
}

/* 三联极简白卡（对标智谱图一卡片质感） */
.wl-bento-section {
	position: relative;
	z-index: 2;
	max-width: 1120px;
	margin: 34px auto 0;
	padding: 0 28px 56px;
	box-sizing: border-box;
}
.wl-sec-title {
	display: block;
	text-align: center;
	font-size: 26px;
	font-weight: 700;
	color: #0f172a;
	letter-spacing: -0.4px;
	margin-bottom: 28px;
}
.wl-bento-grid {
	display: grid;
	grid-template-columns: repeat(3, 1fr);
	gap: 20px;
}
.wl-bento-card {
	padding: 28px 26px;
	border-radius: 20px;
	background: #ffffff;
	border: 1px solid #eef0f4;
	box-shadow: 0 4px 24px rgba(15, 23, 42, 0.03);
	display: flex;
	flex-direction: column;
	cursor: pointer;
	transition: transform 200ms ease, box-shadow 200ms ease, border-color 200ms ease;
}
.wl-bento-card:hover {
	transform: translateY(-3px);
	border-color: #dce2ec;
	box-shadow: 0 14px 36px rgba(15, 23, 42, 0.065);
}
.wl-bento-card.is-active {
	border-color: #cbd5e1;
	box-shadow: 0 12px 32px rgba(15, 23, 42, 0.06);
}
.bc-head-row {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 10px;
}
.bc-interact-tag {
	font-size: 11px;
	font-weight: 600;
	color: #64748b;
	background: #f8fafc;
	border: 1px solid #eef2f6;
	padding: 3px 10px;
	border-radius: 999px;
}
.wl-bento-card.is-active .bc-interact-tag {
	color: #065f46;
	background: #ecfdf5;
	border-color: #d1fae5;
}
.bc-icon-pill {
	width: 36px;
	height: 36px;
	border-radius: 50%;
	background: #1f2329;
	display: flex;
	align-items: center;
	justify-content: center;
}
.bc-title {
	margin-top: 16px;
	font-size: 19px;
	font-weight: 700;
	color: #0f172a;
}
.bc-art {
	width: 100%;
	height: 88px;
	margin: 14px 0;
}
.bc-desc {
	font-size: 13px;
	color: #64748b;
	line-height: 1.65;
}

.wl-footer {
	padding: 26px 24px 30px;
	text-align: center;
	font-size: 13px;
	color: #94a3b8;
	letter-spacing: 0.2px;
	border-top: 1px solid #f1f5f9;
}

/* ==================== 智谱风「微信登录」浮动模态窗 ==================== */
.wl-modal-mask {
	position: fixed;
	top: 0;
	right: 0;
	bottom: 0;
	left: 0;
	z-index: 160;
	background: rgba(15, 23, 42, 0.44);
	backdrop-filter: blur(5px);
	-webkit-backdrop-filter: blur(5px);
	display: flex;
	align-items: center;
	justify-content: center;
	padding: 20px;
	animation: mask-fade 180ms ease forwards;
}
@keyframes mask-fade {
	0% { opacity: 0; }
	100% { opacity: 1; }
}

.wl-modal {
	width: 100%;
	max-width: 392px;
	border-radius: 20px;
	background: #ffffff;
	box-shadow: 0 28px 80px rgba(15, 23, 42, 0.25);
	overflow: hidden;
	animation: modal-pop 240ms cubic-bezier(0.16, 1, 0.3, 1) forwards;
}
@keyframes modal-pop {
	0% { opacity: 0; transform: translateY(14px) scale(0.96); }
	100% { opacity: 1; transform: translateY(0) scale(1); }
}

.wm-banner {
	position: relative;
	width: 100%;
	height: 98px;
	background: #ffffff;
	display: flex;
	align-items: center;
	justify-content: center;
}
.wm-banner-img {
	position: absolute;
	top: 0;
	left: 0;
	width: 100%;
	height: 100%;
}
.wm-banner-fade {
	position: absolute;
	left: 0;
	right: 0;
	bottom: 0;
	height: 38px;
	background: linear-gradient(180deg, rgba(255, 255, 255, 0) 0%, #ffffff 100%);
	pointer-events: none;
	z-index: 1;
}
.wm-banner-brand {
	position: relative;
	z-index: 2;
	display: inline-flex;
	align-items: center;
	gap: 7px;
	padding: 5px 14px;
	border-radius: 999px;
	background: rgba(255, 255, 255, 0.82);
	backdrop-filter: blur(8px);
	border: 1px solid rgba(15, 23, 42, 0.06);
}
.wm-banner-name {
	font-size: 14px;
	font-weight: 700;
	color: #0f172a;
	letter-spacing: -0.2px;
}
.wm-close {
	position: absolute;
	top: 14px;
	right: 14px;
	z-index: 3;
	width: 30px;
	height: 30px;
	border-radius: 50%;
	display: flex;
	align-items: center;
	justify-content: center;
	cursor: pointer;
	color: #475569;
	transition: background-color 150ms ease;
}
.wm-close:hover { background: rgba(15, 23, 42, 0.07); }
.wm-close-txt { font-size: 22px; line-height: 1; }

.wm-body {
	padding: 6px 32px 30px;
	display: flex;
	flex-direction: column;
	align-items: center;
	text-align: center;
}
.wm-wechat-head {
	display: inline-flex;
	align-items: center;
	gap: 10px;
}
.wechat-logo {
	width: 28px;
	height: 25px;
	display: block;
}
.wm-title {
	font-size: 20px;
	font-weight: 600;
	color: #111315;
}
.wm-subtitle {
	margin-top: 6px;
	font-size: 13px;
	color: #8c939d;
}

.wm-qr-wrap {
	margin-top: 20px;
	display: flex;
	justify-content: center;
}
.wm-qr-box {
	position: relative;
	width: 208px;
	height: 208px;
	padding: 10px;
	border-radius: 14px;
	background: #ffffff;
	border: 1px solid #eef0f4;
	display: flex;
	align-items: center;
	justify-content: center;
	box-sizing: border-box;
	overflow: hidden;
}
.wm-qr-img {
	width: 186px;
	height: 186px;
	display: block;
}
.wm-qr-loading {
	display: flex;
	align-items: center;
	justify-content: center;
}
.wm-spin {
	width: 26px;
	height: 26px;
	border-radius: 50%;
	border: 2.5px solid #e2e8f0;
	border-top-color: #07c160;
	animation: wm-rot 720ms linear infinite;
}
@keyframes wm-rot {
	0% { transform: rotate(0deg); }
	100% { transform: rotate(360deg); }
}

.wm-qr-mask {
	position: absolute;
	top: 0;
	right: 0;
	bottom: 0;
	left: 0;
	background: rgba(255, 255, 255, 0.95);
	backdrop-filter: blur(4px);
	display: flex;
	flex-direction: column;
	align-items: center;
	justify-content: center;
	padding: 16px;
	gap: 8px;
}
.wm-ok-circle {
	width: 40px;
	height: 40px;
	border-radius: 50%;
	background: #07c160;
	display: flex;
	align-items: center;
	justify-content: center;
}
.wm-mask-title { font-size: 15px; font-weight: 700; color: #0f172a; }
.wm-mask-sub { font-size: 12px; color: #64748b; line-height: 1.45; }
.wm-refresh-btn {
	margin-top: 4px;
	height: 34px;
	padding: 0 16px;
	border-radius: 999px;
	background: #111315;
	color: #ffffff;
	font-size: 12px;
	font-weight: 600;
	display: inline-flex;
	align-items: center;
	gap: 6px;
	cursor: pointer;
}

.wm-code-pill {
	margin-top: 16px;
	padding: 6px 14px;
	border-radius: 999px;
	background: #f8fafc;
	border: 1px solid #eef0f4;
	display: inline-flex;
	align-items: center;
	gap: 10px;
}
.wm-code-lbl { font-size: 11px; color: #94a3b8; }
.wm-code-val { font-size: 14px; font-weight: 700; color: #0f172a; letter-spacing: 1px; }
.wm-code-refresh {
	display: flex;
	align-items: center;
	justify-content: center;
	cursor: pointer;
	padding-left: 4px;
}

.wm-foot-hint {
	margin-top: 14px;
	font-size: 12px;
	color: #94a3b8;
}

/* 手机微信扫开发联调码时的友好提示页 */
.scan-guide-screen {
	min-height: 100vh;
	padding: 28px 20px;
	background: #f8fafc;
	display: flex;
	align-items: center;
	justify-content: center;
	box-sizing: border-box;
}
.sg-card {
	width: 100%;
	max-width: 360px;
	padding: 28px 24px;
	border-radius: 20px;
	background: #ffffff;
	border: 1px solid #eef0f4;
	box-shadow: 0 10px 30px rgba(15, 23, 42, 0.06);
	text-align: center;
}
.sg-wechat-row {
	display: inline-flex;
	align-items: center;
	gap: 8px;
	margin-bottom: 14px;
}
.sg-brand { font-size: 14px; font-weight: 600; color: #334155; }
.sg-title { display: block; font-size: 19px; font-weight: 700; color: #0f172a; }
.sg-desc { display: block; margin-top: 10px; font-size: 13px; color: #64748b; line-height: 1.65; }
.sg-ticket-box {
	margin-top: 18px;
	padding: 10px 14px;
	border-radius: 12px;
	background: #f8fafc;
	display: flex;
	align-items: center;
	justify-content: space-between;
}
.sg-ticket-lbl { font-size: 12px; color: #64748b; }
.sg-ticket-val { font-size: 13px; font-weight: 700; color: #0f172a; }

/* 窄屏自适应 */
@media (max-width: 900px) {
	.wl-nav-links { display: none; }
	.wl-h1 { font-size: 30px; }
	.float-chip { display: none; }
	.wl-stage { height: 300px; }
	.wl-art-frame { width: 320px; height: 270px; }
	.wl-bento-grid { grid-template-columns: 1fr; }
}
</style>
