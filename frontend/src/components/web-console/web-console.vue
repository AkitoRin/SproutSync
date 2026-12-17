<template>
	<view class="ws-root">
		<!-- Telegram 风格顶部 5 秒倒计时确认/撤销条 -->
		<undo-banner
			:visible="undoVisible"
			:message="undoMessage"
			:duration-ms="5000"
			:banner-key="undoBannerKey"
			@confirm="confirmPendingRuleChange"
			@undo="revertPendingRuleChange"
		/>

		<!-- ==================== 门禁：已登录但未绑定控制板 B (/bind) ==================== -->
		<view v-if="viewGate === 'BINDING_REQUIRED'" class="gate-canvas">
			<view class="gate-topbar">
				<view class="brand-lockup" style="cursor:pointer" @click="goProductHome">
					<view class="brand-emblem">
						<ui-icon name="sprout-color" :size="26" unit="px" />
					</view>
					<view class="brand-copy">
						<text class="brand-name">SproutSync</text>
						<text class="brand-sub">AI 植物养成舱 · 桌面管理控制台</text>
					</view>
				</view>
				<view class="gate-user-bar">
					<text class="gate-user-name">当前登录：{{ userNickname }}</text>
					<view class="ws-btn ws-btn--ghost" @click="onLogout">
						<ui-icon name="logout" :size="15" unit="px" color="#111315" />
						<text>退出登录</text>
					</view>
				</view>
			</view>

			<view class="bind-gate-card">
				<view class="bind-gate-ico">
					<ui-icon name="nfc" :size="30" unit="px" color="#256f4a" />
				</view>
				<text class="bind-gate-title">账号已登录，请先在微信小程序绑定控制板 B</text>
				<text class="bind-gate-desc">
					为确保桌面控制台展示的是属于你的专属硬件与实时遥测数据，请先在手机端通过 NFC 碰一碰、扫码或设备码完成控制板 B 认领；同舱的采集板 A 与开盖板 C 将自动打包关联。
				</text>

				<view class="topology-strip">
					<view class="topo-node">
						<text class="topo-tag">NODE A</text>
						<text class="topo-name">光照与土壤采集</text>
					</view>
					<view class="topo-line"></view>
					<view class="topo-node topo-node--hub">
						<text class="topo-tag topo-tag--hub">NODE B · NFC 绑定入口</text>
						<text class="topo-name">主控决策与水泵安全</text>
					</view>
					<view class="topo-line"></view>
					<view class="topo-node">
						<text class="topo-tag">NODE C</text>
						<text class="topo-name">舱盖姿态守护</text>
					</view>
				</view>

				<view class="bind-steps-row">
					<view class="bind-step-box">
						<text class="bs-num mono">1</text>
						<text class="bs-txt">打开微信进入「沐芽植物志」小程序</text>
					</view>
					<view class="bind-step-box">
						<text class="bs-num mono">2</text>
						<text class="bs-txt">在引导页或「我的」点击绑定控制板 B</text>
					</view>
					<view class="bind-step-box">
						<text class="bs-num mono">3</text>
						<text class="bs-txt">手机贴近板 B NFC 或输入认领码完成接入</text>
					</view>
				</view>

				<view class="bind-gate-actions">
					<view class="ws-btn ws-btn--dark" @click="loadConsoleData(true)">
						<ui-icon name="refresh" :size="15" unit="px" color="#ffffff" />
						<text>{{ loadingConsole ? '正在检测绑定状态…' : '我已绑定，立即刷新进入' }}</text>
					</view>
					<text class="bind-poll-hint">页面每 5 秒自动检测一次，绑定后无需手动刷新</text>
				</view>
			</view>
		</view>

		<!-- ==================== 门禁 3：已登录且已绑定 · 正式桌面工作台 ==================== -->
		<view v-else class="workbench">
			<!-- 左侧固定导航栏 -->
			<view class="sidebar">
				<view class="sb-brand" style="cursor:pointer" title="返回产品首页" @click="goProductHome">
					<view class="brand-emblem brand-emblem--sm">
						<ui-icon name="sprout-color" :size="22" unit="px" />
					</view>
					<view class="brand-copy">
						<text class="sb-brand-title">SproutSync</text>
						<text class="sb-brand-sub">养成舱控制台</text>
					</view>
				</view>

				<view class="sb-nav">
					<text class="sb-group">工作台</text>
					<view
						class="sb-item"
						:class="{ 'is-active': activeNav === 'overview' }"
						@click="switchNav('overview')"
					>
						<ui-icon name="grid" :size="16" unit="px" :color="activeNav === 'overview' ? '#ffffff' : '#59615c'" />
						<text>运行总览</text>
					</view>

					<text class="sb-group">设备与数据</text>
					<view
						class="sb-item"
						:class="{ 'is-active': activeNav === 'devices' }"
						@click="switchNav('devices')"
					>
						<ui-icon name="cpu" :size="16" unit="px" :color="activeNav === 'devices' ? '#ffffff' : '#59615c'" />
						<text>三板硬件监测</text>
						<text class="sb-pill mono">{{ onlineBoardCount }}/3</text>
					</view>
					<view
						class="sb-item"
						:class="{ 'is-active': activeNav === 'records' }"
						@click="switchNav('records')"
					>
						<ui-icon name="layers" :size="16" unit="px" :color="activeNav === 'records' ? '#ffffff' : '#59615c'" />
						<text>审计与养护记录</text>
					</view>

					<text class="sb-group">策略与系统</text>
					<view
						class="sb-item"
						:class="{ 'is-active': activeNav === 'rules' }"
						@click="switchNav('rules')"
					>
						<ui-icon name="sliders" :size="16" unit="px" :color="activeNav === 'rules' ? '#ffffff' : '#59615c'" />
						<text>舱体与守护规则</text>
					</view>
					<view
						class="sb-item"
						:class="{ 'is-active': activeNav === 'settings' }"
						@click="switchNav('settings')"
					>
						<ui-icon name="user" :size="16" unit="px" :color="activeNav === 'settings' ? '#ffffff' : '#59615c'" />
						<text>账户与系统设置</text>
					</view>
				</view>

				<!-- 侧栏底部：当前用户与绑定舱卡 -->
				<view class="sb-footer">
					<view class="sb-user-card">
						<view class="sb-avatar">
							<image v-if="userAvatarUrl" class="sb-avatar-img" :src="userAvatarUrl" mode="aspectFill" />
							<ui-icon v-else name="sprout" :size="16" unit="px" color="#ffffff" />
						</view>
						<view class="sb-user-meta">
							<text class="sb-user-name">{{ userNickname }}</text>
							<text class="sb-chamber-code mono">{{ chamberCode }}</text>
						</view>
						<view class="sb-logout-btn" title="退出登录" @click="onLogout">
							<ui-icon name="logout" :size="16" unit="px" color="#6c746f" />
						</view>
					</view>
				</view>
			</view>

			<!-- 右侧主工作区 -->
			<view class="main-shell">
				<!-- 顶部面包屑与状态栏 -->
				<view class="topbar">
					<view class="tb-left">
						<text class="tb-crumb">控制台 / {{ currentNavTitle }}</text>
						<text class="tb-source" :class="isRealChamber ? 'badge-pine' : 'badge-amber'">
							{{ isRealChamber ? '实机舱 REAL' : '演示舱 SIM' }}
						</text>
						<view class="tb-mqtt" :class="{ 'is-ok': mqttConnected }">
							<view class="tb-mqtt-dot"></view>
							<text>{{ mqttConnected ? 'MQTT 已联通' : 'MQTT 待连接' }}</text>
						</view>
					</view>
					<view class="tb-right">
						<text class="tb-sync mono">{{ lastSyncLabel }}</text>
						<view class="ws-btn ws-btn--ghost" @click="loadConsoleData(true)">
							<ui-icon name="refresh" :size="15" unit="px" color="#171918" />
							<text>{{ loadingConsole ? '同步中…' : '刷新数据' }}</text>
						</view>
						<view
							v-if="activeNav === 'rules'"
							class="ws-btn ws-btn--dark"
							:class="{ 'is-disabled': isDefaultRules }"
							@click="onResetAllRules"
						>
							<ui-icon name="rotate" :size="15" unit="px" color="#ffffff" />
							<text>恢复默认规则</text>
						</view>
						<view
							v-else
							class="ws-btn ws-btn--dark"
							@click="switchNav('rules')"
						>
							<ui-icon name="sliders" :size="15" unit="px" color="#ffffff" />
							<text>调整守护规则</text>
						</view>
					</view>
				</view>

				<!-- 移动端小屏顶部切换栏（< 900px 响应显示） -->
				<view class="mobile-nav-strip">
					<view
						v-for="tab in navTabs"
						:key="tab.key"
						class="m-nav-pill"
						:class="{ 'is-active': activeNav === tab.key }"
						@click="switchNav(tab.key)"
					>{{ tab.label }}</view>
				</view>

				<!-- 滚动主内容区 -->
				<view class="main-body">
					<button
						v-if="canOperateHardware && sessionRecoveryNodes.length"
						class="session-recovery-bar"
						:disabled="confirmingSessions"
						@click="onConfirmOnlineSessions"
					>
						<ui-icon name="refresh" :size="18" unit="px" color="#09645b" />
						<text>{{ confirmingSessions ? '正在确认开发板新会话…' : '检测到开发板重新上电，一键确认新会话' }}</text>
						<text class="session-recovery-nodes">板 {{ sessionRecoveryNodes.join('、') }}</text>
					</button>

					<view v-if="activeNav === 'overview'" class="page-head">
						<view>
							<text class="page-title">养成舱运行总览</text>
							<text class="page-sub">
								舱体 {{ chamberCode }} · 当前照料「{{ plantName }}」（{{ plantSpecies }}） ·
								{{ alertsList.length ? `${alertsList.length} 项待关注提示` : '三板硬件与安全守护状态稳定' }}
							</text>
						</view>
						<text class="page-date mono">{{ todayDateLabel }}</text>
					</view>
					<view v-else-if="activeNav === 'devices'" class="page-head">
						<view>
							<text class="page-title">三板硬件实时监测</text>
							<text class="page-sub">
								BearPi-HM Nano (Hi3861) 三板联动诊断 · 严格区分 REAL 实机与 SIM 演示边界，不伪造未接入传感器读数
							</text>
						</view>
						<text class="kpi-badge" :class="isRealChamber ? 'badge-pine' : 'badge-amber'">
							当前通道：{{ chamberSource }}
						</text>
					</view>

					<view v-if="showHardwareControls" class="ws-card hardware-panel">
						<view class="hardware-heading">
							<text class="panel-title">主控板 B 远程执行与守护控制</text>
							<text class="hardware-state">{{ hardwareStateText }}</text>
						</view>
						<view class="hardware-actions">
							<button
								v-for="action in hardwareActions"
								:key="action.key"
								class="ws-btn ws-btn--ghost hardware-btn"
								:class="{ 'hardware-btn--stop': action.key === 'stop' }"
								:disabled="stopBusy || (commandBusy && action.key !== 'stop')"
								@click="onHardwareAction(action.key)"
							>{{ action.label }}</button>
						</view>
						<water-duration v-if="showWaterEditor" :initial="careRules.waterDurationSec"
							@cancel="showWaterEditor = false" @confirm="confirmManualWater" />
						<text v-if="waterFeedback" class="hardware-state" role="status">{{ waterFeedback }}</text>
						<text v-if="commandError" class="hardware-error" role="status">{{ commandError }}</text>
						<view class="hardware-history">
							<text class="hardware-history-title">最近指令与 B 板 ACK</text>
							<text v-if="commandListError" class="hardware-error">{{ commandListError }}</text>
							<text v-else-if="!commandRows.length" class="hardware-empty">{{ commandListLoaded ? '暂无下发记录' : '正在读取指令记录…' }}</text>
							<view v-if="commandRows.length" class="hardware-history-list">
								<view v-for="row in commandRows" :key="row.requestId" class="hardware-history-row">
									<view class="hardware-record">
										<text class="hardware-record-title">{{ row.action }}</text>
										<text class="hardware-record-meta mono" :title="row.requestId">{{ row.issuedAt }} · {{ row.origin }}</text>
									</view>
									<text class="hardware-receipt" :class="'receipt-' + row.status">{{ row.receipt }}</text>
									<text class="hardware-record-meta">{{ row.ack }}</text>
								</view>
							</view>
						</view>
					</view>

					<!-- ============== 视图 1：运行总览 ============== -->
					<template v-if="activeNav === 'overview'">
						<!-- 4 列 KPI 核心指标卡片 -->
						<view class="kpi-grid">
							<view class="ws-card kpi-card">
								<view class="kpi-head">
									<text class="kpi-label">环境 / 补光光照</text>
									<text class="kpi-badge" :class="'badge-' + luxBadge.tone">{{ luxBadge.text }}</text>
								</view>
								<text class="kpi-val mono">{{ luxValueText }}</text>
								<text class="kpi-sub">守护参考线 {{ careRules.luxLowThreshold }} lx · {{ lightOnText }}</text>
							</view>

							<view class="ws-card kpi-card">
								<view class="kpi-head">
									<text class="kpi-label">基质土壤湿度</text>
									<text class="kpi-badge" :class="'badge-' + soilBadge.tone">{{ soilBadge.text }}</text>
								</view>
								<text class="kpi-val mono">{{ soilValueText }}</text>
								<view class="kpi-bar">
									<view class="kpi-bar-fill" :style="{ width: soilBarPct + '%' }"></view>
								</view>
								<text class="kpi-sub">偏干提醒阈值 {{ careRules.soilDryThresholdPct }}%</text>
							</view>

							<view class="ws-card kpi-card">
								<view class="kpi-head">
									<text class="kpi-label">三板在线链路</text>
									<text class="kpi-badge" :class="onlineBoardCount === 3 ? 'badge-pine' : 'badge-amber'">
										{{ onlineBoardCount === 3 ? '全部新鲜' : '部分待报' }}
									</text>
								</view>
								<text class="kpi-val mono">{{ onlineBoardCount }} / 3 节点</text>
								<view class="kpi-dots">
									<text class="node-chip" :class="{ 'is-on': boardCards[0].fresh }">板 A</text>
									<text class="node-chip" :class="{ 'is-on': boardCards[1].fresh }">板 B</text>
									<text class="node-chip" :class="{ 'is-on': boardCards[2].fresh }">板 C</text>
								</view>
							</view>

							<view class="ws-card kpi-card">
								<view class="kpi-head">
									<text class="kpi-label">安全守护与风险</text>
									<text class="kpi-badge" :class="alertsList.length ? 'badge-clay' : 'badge-pine'">
										{{ alertsList.length ? `${alertsList.length} 项提醒` : '运行正常' }}
									</text>
								</view>
								<text class="kpi-val">{{ coverStateText }}</text>
								<text class="kpi-sub">安全态 {{ safetyModeText }} · 水泵 {{ pumpModeText }}</text>
							</view>
						</view>

						<!-- 告警与守护中心（对标高效运营总览结构，使用 SproutSync 画廊语义色） -->
						<view class="ws-card alert-panel">
							<view class="panel-head">
								<view class="panel-title-row">
									<view class="panel-ico" :class="alertsList.length ? 'panel-ico--clay' : 'panel-ico--pine'">
										<ui-icon :name="alertsList.length ? 'bell' : 'shield'" :size="18" unit="px" :color="alertsList.length ? '#c85a32' : '#256f4a'" />
									</view>
									<view>
										<text class="panel-title">告警与安全守护中心</text>
										<text class="panel-sub">实时汇集开盖保护、离线超时、传感器质量与水泵硬保护状态</text>
									</view>
								</view>
								<view class="alert-counters">
									<view class="ac-cell">
										<text class="ac-lbl">当前告警</text>
										<text class="ac-num mono" :class="{ 'is-warn': alertsList.length > 0 }">{{ alertsList.length }} 条</text>
									</view>
									<view class="ac-cell">
										<text class="ac-lbl">自动浇水时长</text>
										<text class="ac-num mono">{{ careRules.waterDurationSec }} 秒</text>
									</view>
									<view class="ac-link" @click="switchNav('devices')">查看三板详情 →</view>
								</view>
							</view>

							<view v-if="alertsList.length" class="alert-list">
								<view v-for="al in alertsList" :key="al.id" class="alert-row">
									<view class="al-dot" :class="'al-dot--' + al.tone"></view>
									<view class="al-body">
										<text class="al-title">{{ al.title }}</text>
										<text class="al-msg">{{ al.message }}</text>
									</view>
									<text class="al-node mono">{{ al.nodeLabel }}</text>
								</view>
							</view>
							<view v-else class="alert-empty">
								<text>当前无未处理告警，控制板 B 本地安全红线与开盖停泵联锁运行正常。</text>
							</view>
						</view>

						<!-- 下半区 2 列：固定高度审计趋势图 + 近期系统事件 -->
						<view class="split-grid">
							<view class="ws-card chart-panel">
								<view class="panel-head">
									<view>
										<text class="panel-title">多维养护审计趋势</text>
										<text class="panel-sub">{{ analytics.formulaNote || '满分 100 = 光照(40) + 水分(40) + 守护(20)' }}</text>
									</view>
									<view class="seg-group">
										<view class="seg-btn" :class="{ 'is-active': historyDays === 7 }" @click="changeHistoryDays(7)">7 天</view>
										<view class="seg-btn" :class="{ 'is-active': historyDays === 30 }" @click="changeHistoryDays(30)">30 天</view>
									</view>
								</view>

								<view class="desk-chart-box">
									<image class="desk-chart-svg" :src="desktopLineChartUri" mode="aspectFit" />
								</view>

								<view class="chart-legend-row">
									<view class="lg-item"><view class="lg-dot" style="background:#0a66d6"></view><text>光照达标 (0–40)</text></view>
									<view class="lg-item"><view class="lg-dot" style="background:#ea7b2a"></view><text>水分舒适 (0–40)</text></view>
									<view class="lg-item"><view class="lg-dot" style="background:#256f4a"></view><text>守护稳定 (0–20)</text></view>
									<text class="lg-meta mono">均值 {{ avgAuditScore }} / 100</text>
								</view>
							</view>

							<view class="ws-card events-panel">
								<view class="panel-head">
									<view>
										<text class="panel-title">近期系统与遥测动态</text>
										<text class="panel-sub">最新上报帧与规则变更流水</text>
									</view>
									<view class="ac-link" @click="switchNav('records')">全部记录 →</view>
								</view>

								<view v-if="recentEventsList.length" class="ev-list">
									<view v-for="ev in recentEventsList.slice(0, 6)" :key="ev.id" class="ev-row">
										<view class="ev-dot" :class="'al-dot--' + ev.tone"></view>
										<view class="ev-body">
											<text class="ev-title">{{ ev.title }}</text>
											<text class="ev-detail">{{ ev.detail }}</text>
										</view>
										<text class="ev-time mono">{{ ev.timeText }}</text>
									</view>
								</view>
								<view v-else class="alert-empty">
									<text>暂无近期事件，等待板端遥测到达后自动记录。</text>
								</view>
							</view>
						</view>
					</template>

					<!-- ============== 视图 2：三板硬件监测 ============== -->
					<template v-else-if="activeNav === 'devices'">
						<view class="board-grid">
							<view v-for="b in boardCards" :key="b.nodeId" class="ws-card board-card">
								<view class="board-head">
									<view class="board-id-badge mono" :class="b.isHub ? 'board-id--hub' : ''">
										{{ b.nodeId }}
									</view>
									<view class="board-meta">
										<text class="board-name">{{ b.title }}</text>
										<text class="board-role">{{ b.role }}</text>
									</view>
									<text class="kpi-badge" :class="b.fresh && !sessionRecoveryNodes.includes(b.nodeId) ? 'badge-pine' : 'badge-amber'">
										{{ sessionRecoveryNodes.includes(b.nodeId) ? '会话待确认' : b.fresh ? '新鲜在线' : '待报/陈旧' }}
									</text>
								</view>

								<view class="board-kv-grid">
									<view v-for="kv in b.metrics" :key="kv.label" class="b-kv">
										<text class="b-kv-lbl">{{ kv.label }}</text>
										<text class="b-kv-val mono">{{ kv.value }}</text>
									</view>
								</view>

								<view class="board-foot mono">
									<text>seq {{ b.seqText }} · boot {{ b.bootIdText }}</text>
									<text>{{ b.receivedAtText }}</text>
								</view>
							</view>
						</view>

						<!-- 原始字段质量审计表 -->
						<view class="ws-card table-card">
							<view class="panel-head">
								<view>
									<text class="panel-title">传感器与执行器原始字段审计表</text>
									<text class="panel-sub">展示当前活跃快照中每个通道的真实值、质量标注（ok / not_installed / stale / invalid）与安全解释</text>
								</view>
							</view>
							<view class="data-table">
								<view class="dt-row dt-head">
									<text class="dt-c1">通道字段</text>
									<text class="dt-c2">所属节点</text>
									<text class="dt-c3">当前读数 / 状态</text>
									<text class="dt-c4">数据质量</text>
									<text class="dt-c5">工程说明</text>
								</view>
								<view v-for="row in telemetryAuditRows" :key="row.key" class="dt-row">
									<text class="dt-c1 dt-strong">{{ row.label }}</text>
									<text class="dt-c2 mono">{{ row.node }}</text>
									<text class="dt-c3 mono">{{ row.value }}</text>
									<view class="dt-c4">
										<text class="kpi-badge" :class="'badge-' + row.tone">{{ row.qualityLabel }}</text>
									</view>
									<text class="dt-c5 dt-muted">{{ row.note }}</text>
								</view>
							</view>
						</view>
					</template>

					<!-- ============== 视图 3：审计与养护记录 ============== -->
					<template v-else-if="activeNav === 'records'">
						<view class="page-head">
							<view>
								<text class="page-title">审计与养护记录</text>
								<text class="page-sub">{{ analytics.rangeText || '按日透明拆解光照、水分与安全守护三项得分' }} · {{ analytics.isLive ? '含实测聚合' : '透明基线模型' }}</text>
							</view>
							<view class="seg-group">
								<view class="seg-btn" :class="{ 'is-active': historyDays === 7 }" @click="changeHistoryDays(7)">近 7 天</view>
								<view class="seg-btn" :class="{ 'is-active': historyDays === 30 }" @click="changeHistoryDays(30)">近 30 天</view>
							</view>
						</view>

						<!-- 2 列并排固定高度图表 -->
						<view class="charts-2col">
							<!-- 左图：可点击交互堆叠构成柱状图 -->
							<view class="ws-card chart-panel">
								<view class="panel-head">
									<view>
										<text class="panel-title">养护指数构成柱图</text>
										<text class="panel-sub">点击任一柱体查看当日 3 维得分明细</text>
									</view>
									<text v-if="activeAuditDay" class="kpi-badge badge-cobalt mono">
										{{ activeAuditDay.date }} · {{ activeAuditDay.total }}/100
									</text>
								</view>

								<view v-if="activeAuditDay" class="day-callout">
									<text class="dc-line mono">
										光照 {{ activeAuditDay.light }}/40 · 水分 {{ activeAuditDay.water }}/40 · 守护 {{ activeAuditDay.guard }}/20
									</text>
									<text class="dc-note">{{ activeAuditDay.note }}</text>
								</view>

								<view class="desk-stack-plot">
									<view class="ds-grid">
										<view class="ds-line"></view>
										<view class="ds-line"></view>
										<view class="ds-line"></view>
										<view class="ds-line"></view>
									</view>
									<view class="ds-cols">
										<view
											v-for="(d, idx) in analyticsDaily"
											:key="d.date"
											class="ds-col"
											:class="{ 'is-selected': idx === selectedDayIdx }"
											@click="selectedDayIdx = idx"
										>
											<view class="ds-bar" :style="{ height: Math.max(8, d.total) + '%' }">
												<view v-if="d.light > 0" class="seg-light" :style="{ flex: d.light }"></view>
												<view v-if="d.water > 0" class="seg-water" :style="{ flex: d.water }"></view>
												<view v-if="d.guard > 0" class="seg-guard" :style="{ flex: d.guard }"></view>
											</view>
										</view>
									</view>
								</view>
								<view class="ds-xaxis mono">
									<text>{{ analyticsFirstLabel }}</text>
									<text>{{ analyticsMidLabel }}</text>
									<text>{{ analyticsLastLabel }}</text>
								</view>
							</view>

							<!-- 右图：固定高度多维折线图 -->
							<view class="ws-card chart-panel">
								<view class="panel-head">
									<view>
										<text class="panel-title">多维得分变化曲线</text>
										<text class="panel-sub">按日对照三项维度波动轨迹</text>
									</view>
									<text class="kpi-badge badge-pine mono">均值 {{ avgAuditScore }}</text>
								</view>

								<view class="desk-chart-box desk-chart-box--tall">
									<image class="desk-chart-svg" :src="desktopLineChartUri" mode="aspectFit" />
								</view>

								<view class="chart-legend-row">
									<view class="lg-item"><view class="lg-dot" style="background:#0a66d6"></view><text>光照 (0–40)</text></view>
									<view class="lg-item"><view class="lg-dot" style="background:#ea7b2a"></view><text>水分 (0–40)</text></view>
									<view class="lg-item"><view class="lg-dot" style="background:#256f4a"></view><text>守护 (0–20)</text></view>
								</view>
							</view>
						</view>

						<!-- 完整审计事件日志表 -->
						<view class="ws-card table-card">
							<view class="panel-head">
								<view>
									<text class="panel-title">事件与遥测审计日志</text>
									<text class="panel-sub">按时间倒序展示最近 {{ historyEventsList.length }} 条硬件与系统事件</text>
								</view>
							</view>
							<view v-if="historyEventsList.length" class="data-table">
								<view class="dt-row dt-head">
									<text class="dt-c2">时间</text>
									<text class="dt-c2">类别 / 节点</text>
									<text class="dt-c1">事件摘要</text>
									<text class="dt-c5">详细信息</text>
								</view>
								<view v-for="ev in historyEventsList" :key="ev.id" class="dt-row">
									<text class="dt-c2 mono">{{ ev.timeText }}</text>
									<view class="dt-c2">
										<text class="kpi-badge" :class="'badge-' + ev.tone">{{ ev.category }}</text>
									</view>
									<text class="dt-c1 dt-strong">{{ ev.title }}</text>
									<text class="dt-c5 dt-muted">{{ ev.detail }}</text>
								</view>
							</view>
							<view v-else class="alert-empty">
								<text>暂无审计事件记录。</text>
							</view>
						</view>
					</template>

					<!-- ============== 视图 4：舱体与守护规则 ============== -->
					<template v-else-if="activeNav === 'rules'">
						<view class="page-head">
							<view>
								<text class="page-title">舱体与自动守护规则</text>
								<text class="page-sub">修改后有 5 秒可撤销。B 板单次浇水最长 60 秒，停泵后至少冷却 1 分钟。</text>
							</view>
						</view>

						<!-- 已绑定控制板 B 概览卡 -->
						<view class="ws-card chamber-banner">
							<view class="cb-left">
								<view class="panel-ico panel-ico--pine">
									<ui-icon name="chamber" :size="18" unit="px" color="#256f4a" />
								</view>
								<view>
									<view class="cb-title-row">
										<text class="cb-code mono">{{ chamberCode }}</text>
										<text class="kpi-badge" :class="isRealChamber ? 'badge-pine' : 'badge-amber'">
											{{ isRealChamber ? '实机舱 REAL' : '演示舱 SIM' }}
										</text>
										<text class="cb-rev mono">绑定版本 v{{ chamberBindingRev }}</text>
									</view>
									<text class="cb-sub">
										以控制板 B 为绑定中枢，同舱已打包关联板 A（环境光照）、板 B（补光与泵控）、板 C（开盖安全守护）
										{{ chamberNfcUid ? ` · NFC UID ${chamberNfcUid}` : '' }}
									</text>
								</view>
							</view>
							<view class="ws-btn ws-btn--danger-ghost" @click="onUnbindChamber">
								<text>解绑养成舱</text>
							</view>
						</view>

						<!-- 守护规则网格（同行右侧「恢复默认」+ 直接步进/快捷档位） -->
						<view class="ws-card rules-panel">
							<view class="panel-head">
								<view>
									<text class="panel-title">养成舱自动守护规则</text>
									<text class="panel-sub">规则版本 rev.{{ careRevision }} · 修改后与微信小程序端实时同步</text>
								</view>
								<view
									class="ws-btn ws-btn--ghost"
									:class="{ 'is-disabled': isDefaultRules }"
									@click="onResetAllRules"
								>
									<ui-icon name="rotate" :size="14" unit="px" :color="isDefaultRules ? '#a1a8a3' : '#171918'" />
									<text>恢复默认</text>
								</view>
							</view>

							<view class="rules-grid">
								<view v-for="spec in ruleSpecs" :key="spec.key" class="rule-card">
									<view class="rc-top">
										<view>
											<text class="rc-title">{{ spec.label }}</text>
											<text class="rc-hint">{{ spec.hint }}</text>
										</view>
										<text
											class="rc-val mono"
											:class="{ 'is-custom': careRules[spec.key] !== spec.defaultVal }"
										>
											{{ formatVal(spec, careRules[spec.key]) }}
										</text>
									</view>

									<text class="rc-note">{{ spec.safetyNote }}</text>

									<water-duration v-if="spec.key === 'waterDurationSec'" :initial="careRules.waterDurationSec"
										confirm-label="保存时长" cancel-label="还原输入" @confirm="setWaterRule" />
									<view v-else class="rc-controls">
										<view class="rc-stepper">
											<view
												class="rc-step-btn"
												:class="{ 'is-disabled': careRules[spec.key] <= spec.min }"
												@click="adjustRuleByStep(spec, -1)"
											>−</view>
											<text class="rc-range mono">
												{{ formatVal(spec, spec.min) }} ~ {{ formatVal(spec, spec.max) }}
											</text>
											<view
												class="rc-step-btn"
												:class="{ 'is-disabled': careRules[spec.key] >= spec.max }"
												@click="adjustRuleByStep(spec, 1)"
											>+</view>
										</view>
										<view class="rc-presets">
											<view
												v-for="pv in spec.presets"
												:key="pv"
												class="rc-preset"
												:class="{ 'is-active': Number(careRules[spec.key]) === pv }"
												@click="setRulePreset(spec, pv)"
											>{{ formatVal(spec, pv) }}</view>
										</view>
									</view>
								</view>
							</view>
						</view>
					</template>

					<!-- ============== 视图 5：账户与系统设置 ============== -->
					<template v-else-if="activeNav === 'settings'">
						<view class="page-head">
							<view>
								<text class="page-title">账户与系统设置</text>
								<text class="page-sub">管理当前多端共享身份、植物档案信息以及后端通信观测链路</text>
							</view>
						</view>

						<view class="settings-grid">
							<!-- 账号会话卡 -->
							<view class="ws-card set-card">
								<text class="panel-title">当前账户与多端会话</text>
								<text class="panel-sub">桌面控制台与微信小程序使用同一用户 ID 与云端数据库记录</text>

								<view class="set-kv-list">
									<view class="set-kv">
										<text class="set-k">用户昵称</text>
										<text class="set-v">{{ userNickname }}</text>
									</view>
									<view class="set-kv">
										<text class="set-k">登录方式</text>
										<text class="kpi-badge badge-pine">{{ authMethodLabel }}</text>
									</view>
									<view class="set-kv">
										<text class="set-k">绑定养成舱</text>
										<text class="set-v mono">{{ chamberCode }} ({{ chamberSource }})</text>
									</view>
									<view class="set-kv">
										<text class="set-k">数据库引擎</text>
										<text class="set-v mono">SQLite WAL</text>
									</view>
								</view>

								<view class="set-actions">
									<view class="ws-btn ws-btn--danger-ghost" @click="onLogout">
										<ui-icon name="logout" :size="15" unit="px" color="#9b3f1e" />
										<text>退出当前桌面会话</text>
									</view>
								</view>
							</view>

							<!-- 植物档案编辑卡 -->
							<view class="ws-card set-card">
								<text class="panel-title">植物档案管理</text>
								<text class="panel-sub">修改后实时同步至小程序「沐芽」主页与历史记录</text>

								<view class="set-form">
									<view class="set-field">
										<text class="set-label">植物昵称</text>
										<input v-model="plantForm.name" class="set-input" maxlength="12" placeholder="例如：沐芽" />
									</view>
									<view class="set-field">
										<text class="set-label">植物品种</text>
										<input v-model="plantForm.species" class="set-input" maxlength="16" placeholder="例如：桌面绿萝" />
									</view>
								</view>

								<view class="set-actions">
									<view class="ws-btn ws-btn--dark" @click="onSavePlantProfile">
										<text>{{ savingPlant ? '保存中…' : '保存植物档案' }}</text>
									</view>
								</view>
							</view>

							<!-- 系统运行与链路状态卡 -->
							<view class="ws-card set-card set-card--wide">
								<text class="panel-title">后端服务与 MQTT 链路诊断</text>
								<text class="panel-sub">只读展示当前后端健康检查、订阅状态与 REAL/SIM 数据隔离原则</text>

								<view class="diag-grid">
									<view class="diag-box">
										<text class="diag-k">MQTT 代理连接</text>
										<text class="diag-v" :class="mqttConnected ? 'text-pine' : 'text-amber'">
											{{ mqttConnected ? '已连接' : '未连接' }}
										</text>
									</view>
									<view class="diag-box">
										<text class="diag-k">Topic 订阅就绪</text>
										<text class="diag-v" :class="subscriptionsReady ? 'text-pine' : 'text-amber'">
											{{ subscriptionsReady ? '已就绪' : '初始化中' }}
										</text>
									</view>
									<view class="diag-box">
										<text class="diag-k">数据隔离边界</text>
										<text class="diag-v mono">{{ chamberSource }}</text>
									</view>
									<view class="diag-box">
										<text class="diag-k">最后刷新时间</text>
										<text class="diag-v mono">{{ lastSyncLabel }}</text>
									</view>
								</view>
							</view>
						</view>
					</template>
				</view>
			</view>
		</view>
	</view>
</template>

<script>
import WaterDuration from '@/components/water-duration/water-duration.vue'
import UiIcon from '@/components/ui-icon/ui-icon.vue'
import UndoBanner from '@/components/undo-banner/undo-banner.vue'
import * as format from '@/utils/format.js'
import * as profile from '@/utils/profile.js'
import { fetchAnalyticsService } from '@/api/services.js'
import {
	getWebPathname,
	resolveTabFromPath,
	navigateWeb,
	syncBrowserUrl
} from '@/utils/web-routes.js'
import {
	DEFAULT_CARE_RULES,
	CARE_RULE_SPECS,
	formatRuleValue,
	isDefaultCareRules,
	stepCareRuleValue,
	getAuthToken,
	getCachedUser,
	getCachedChamber,
	getResolvedAvatarUrl,
	getLocalCareRules,
	saveLocalCareRules,
	clearAuthSession,
	logoutAccount,
	unbindChamberRemote,
	savePlantProfileRemote,
	saveCareProfileRemote,
	resetCareProfileRemote,
	fetchConsoleOverview,
	fetchConsoleHistory,
	confirmOnlineDeviceSessions,
	fetchRecentCommands
} from '@/api/account.js'
import {
	HARDWARE_ACTIONS,
	canOperateBoardB,
	configSyncFeedback,
	formatSessionConfirmation,
	formatCommandAction,
	formatCommandReceipt,
	formatHardwareError,
	waitForCommandReceipt,
	sendHardwareAction
} from '@/utils/hardware.js'

const NAV_TABS = [
	{ key: 'overview', label: '运行总览' },
	{ key: 'devices', label: '三板硬件监测' },
	{ key: 'records', label: '审计与养护记录' },
	{ key: 'rules', label: '舱体与守护规则' },
	{ key: 'settings', label: '账户与系统设置' }
]

const COMMAND_ORIGINS = { MP: '小程序', WEB: '网页', CARE_PROFILE: '守护规则', SESSION_CONFIRMATION: '会话确认' }
const SAFETY_LABELS = { INIT: '初始化', NORMAL: '正常', MAINT: '维护锁定', FAULT: '故障保护' }

function formatTimeShort(iso) {
	if (!iso) return '—'
	const d = new Date(iso)
	if (isNaN(d.getTime())) return '—'
	const p = (n) => (n < 10 ? '0' + n : '' + n)
	return `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`
}

export default {
	name: 'web-console',
	components: { WaterDuration, UiIcon, UndoBanner },
	props: {
		initialNav: { type: String, default: 'overview' }
	},
	data() {
		const localRules = getLocalCareRules()
		return {
			navTabs: NAV_TABS,
			activeNav: this.initialNav || resolveTabFromPath(getWebPathname()),
			viewGate: 'CONSOLE', // 'BINDING_REQUIRED' | 'CONSOLE'
			loadingConsole: false,
			lastSyncAt: 0,

			// 控制台数据
			overview: null,
			hardwareActions: HARDWARE_ACTIONS,
			showWaterEditor: false,
			waterFeedback: '',
			confirmingSessions: false,
			commandBusy: false,
			stopBusy: false,
			commandError: '',
			commandListError: '',
			commandListLoaded: false,
			recentCommands: [],
			historyPayload: null,
			historyDays: 7,
			analytics: {
				days: 7,
				isLive: false,
				rangeText: '',
				formulaNote: '满分 100 = 光照达标(40) + 水分舒适(40) + 守护稳定(20)',
				daily: [],
				breakdown: []
			},
			selectedDayIdx: -1,

			// 用户 / 舱体 / 植物 / 守护规则
			user: getCachedUser(),
			chamber: getCachedChamber(),
			plantForm: { name: '沐芽', species: '桌面绿萝' },
			savingPlant: false,
			ruleSpecs: CARE_RULE_SPECS,
			careRules: localRules.values,
			careRevision: localRules.revision,

			// 5 秒撤销条状态
			undoVisible: false,
			undoMessage: '更改成功',
			undoBannerKey: 0,
			undoPreviousRules: null,
			undoActionType: 'update'
		}
	},
	computed: {
		currentNavTitle() {
			const hit = this.navTabs.find((t) => t.key === this.activeNav)
			return hit ? hit.label : '运行总览'
		},
		todayDateLabel() {
			const d = new Date()
			const p = (n) => (n < 10 ? '0' + n : '' + n)
			return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
		},
		userNickname() {
			const u = (this.overview && this.overview.user) || this.user
			return (u && u.nickname) || '园艺守护者'
		},
		userAvatarUrl() {
			const u = (this.overview && this.overview.user) || this.user
			return getResolvedAvatarUrl(u)
		},
		authMethodLabel() {
			const m =
				(this.overview && (this.overview.authMethod || (this.overview.session && this.overview.session.authMethod))) ||
				(this.user && this.user.authMethod) ||
				''
			if (m === 'QR_WEB') return '微信 / 小程序扫码登录'
			if (m === 'WECHAT_MINI' || m === 'WECHAT') return '微信一键认证'
			if (m === 'PASSWORD') return '账号密码登录'
			return '已验证会话'
		},
		activeChamber() {
			return (this.overview && this.overview.chamber) || this.chamber
		},
		chamberCode() {
			return (this.activeChamber && this.activeChamber.chamberCode) || '—'
		},
		chamberSource() {
			return (this.activeChamber && this.activeChamber.source) || 'SIM'
		},
		isRealChamber() {
			return this.chamberSource === 'REAL'
		},
		canOperateHardware() {
			return this.overview?.accessState === 'READY' &&
				canOperateBoardB(this.overview.user, this.overview.chamber, this.overview.authMethod)
		},
		showHardwareControls() {
			return this.canOperateHardware && ['overview', 'devices'].includes(this.activeNav)
		},
		hardwareStateText() {
			const board = this.nodesObj.B
			if (!(board?.currentState || board?.state)?.observedFresh) return '等待 B 板实时状态'
			return `守护 ${this.safetyModeText} · 水泵 ${this.pumpModeText} · ${this.lightOnText}`
		},
		sessionRecoveryNodes() {
			if (!this.isRealChamber) return []
			return ['A', 'B', 'C'].filter((id) => {
				const node = this.nodesObj[id]
				return node?.hasFreshCandidate || node?.sessionConflict ||
					node?.latestTelemetry?.sessionConflict || node?.currentState?.sessionConflict
			})
		},
		commandRows() {
			return this.recentCommands.map((record) => {
				const safety = SAFETY_LABELS[record.safetyModeAfter] || record.safetyModeAfter
				return {
					requestId: record.requestId,
					action: formatCommandAction(record),
					status: record.status,
					receipt: formatCommandReceipt(record),
					issuedAt: formatTimeShort(record.issuedAt),
					origin: COMMAND_ORIGINS[record.origin] || record.origin || '—',
					ack: record.ack
						? [`ACK ${formatTimeShort(record.ackedAt)}`, safety && `守护 ${safety}`].filter(Boolean).join(' · ')
						: '尚未收到 B 板 ACK'
				}
			})
		},
		chamberBindingRev() {
			return (this.activeChamber && this.activeChamber.bindingRevision) || 1
		},
		chamberNfcUid() {
			return (this.activeChamber && this.activeChamber.nfcTagUid) || ''
		},
		plantName() {
			const p = this.overview && this.overview.plant
			return (p && (p.plantName || p.name)) || this.plantForm.name || '沐芽'
		},
		plantSpecies() {
			const p = this.overview && this.overview.plant
			return (p && p.species) || this.plantForm.species || '桌面绿萝'
		},
		mqttConnected() {
			const h = (this.overview && (this.overview.health || this.overview.system)) || {}
			return !!h.mqttConnected
		},
		subscriptionsReady() {
			const h = (this.overview && (this.overview.health || this.overview.system)) || {}
			return !!h.subscriptionsReady
		},
		lastSyncLabel() {
			if (!this.lastSyncAt) return '尚未同步'
			const d = new Date(this.lastSyncAt)
			const p = (n) => (n < 10 ? '0' + n : '' + n)
			return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())} 同步`
		},
		isDefaultRules() {
			return isDefaultCareRules(this.careRules)
		},

		/* 精确对接后端 /api/v1/console/overview 返回的 devices.{A,B,C} 结构 */
		nodesObj() {
			const ov = this.overview || {}
			return ov.devices || ov.boards || ov.nodes || {}
		},
		sensorObj() {
			const ov = this.overview || {}
			if (ov.sensor) return ov.sensor
			const nA = this.nodesObj.A || {}
			const nB = this.nodesObj.B || {}
			const nC = this.nodesObj.C || {}
			const a = nA.latestTelemetry || nA.latest || {}
			const b = nB.latestTelemetry || nB.latest || {}
			const bCur = nB.currentState || nB.state || null
			const bData = (bCur && bCur.data) || bCur || {}
			const bFresh = !!(bCur && bCur.observedFresh)
			const c = nC.latestTelemetry || nC.latest || {}
			const cCur = nC.currentState || nC.state || null
			const cData = (cCur && cCur.data) || cCur || {}
			const cFresh = !!(cCur && cCur.observedFresh)
			const qA = nA.quality || a.quality || {}
			const qB = nB.quality || b.quality || {}
			const qC = nC.quality || c.quality || {}
			const imuOk = (cCur && cCur.quality && cCur.quality.imu === 'ok') || qC.imu === 'ok'
			const rawCover = cData.coverState
			const coverState = cFresh && imuOk && (rawCover === 'OPEN' || rawCover === 'CLOSED')
				? rawCover
				: 'UNKNOWN'
			return {
				lux: a.lux != null ? a.lux : null,
				feedbackLux: b.feedbackLux != null ? b.feedbackLux : null,
				soilMoisturePct: a.soilMoisturePct != null ? a.soilMoisturePct : null,
				temperatureC: a.temperatureC != null ? a.temperatureC : null,
				humidityPct: a.humidityPct != null ? a.humidityPct : null,
				lightOn: bFresh ? bData.lightOn === true : false,
				pumpMode: bFresh && bData.pumpMode ? bData.pumpMode : 'IDLE',
				safetyMode: bFresh && bData.safetyMode ? bData.safetyMode : 'INIT',
				faultCode: bFresh ? bData.faultCode : null,
				coverState,
				pitchDeg: c.pitchDeg != null ? c.pitchDeg : null,
				rollDeg: c.rollDeg != null ? c.rollDeg : null,
				quality: {
					lux: qA.lux || qB.feedbackLux || 'not_installed',
					soil: qA.soil || 'not_installed',
					air: qA.air || 'not_installed',
					imu: qC.imu || 'invalid'
				}
			}
		},
		effectiveLux() {
			if (this.sensorObj.lux != null) return Number(this.sensorObj.lux)
			if (this.sensorObj.feedbackLux != null) return Number(this.sensorObj.feedbackLux)
			return null
		},
		luxValueText() {
			return this.effectiveLux == null ? '待采集' : `${Math.round(this.effectiveLux)} lx`
		},
		luxBadge() {
			if (this.effectiveLux == null) return { text: '待接入', tone: 'muted' }
			return this.effectiveLux < Number(this.careRules.luxLowThreshold || 2000)
				? { text: '偏柔和', tone: 'amber' }
				: { text: '光照充足', tone: 'pine' }
		},
		lightOnText() {
			return this.sensorObj.lightOn ? '补光灯已开启' : '自然光监测中'
		},
		soilValueText() {
			if (this.sensorObj.soilMoisturePct == null) return '待接入'
			return `${Math.round(Number(this.sensorObj.soilMoisturePct))}%`
		},
		soilBarPct() {
			if (this.sensorObj.soilMoisturePct == null) return 0
			return Math.max(4, Math.min(100, Math.round(Number(this.sensorObj.soilMoisturePct))))
		},
		soilBadge() {
			if (this.sensorObj.soilMoisturePct == null) return { text: '待接入', tone: 'muted' }
			const v = Number(this.sensorObj.soilMoisturePct)
			if (v < Number(this.careRules.soilDryThresholdPct || 30)) return { text: '偏干待补水', tone: 'cobalt' }
			return { text: '湿润适宜', tone: 'pine' }
		},
		coverStateText() {
			const c = this.sensorObj.coverState
			if (c === 'CLOSED') return '舱盖已闭合'
			if (c === 'OPEN') return '开盖保护中'
			return '盖态待确认'
		},
		safetyModeText() {
			if (this.sensorObj.faultCode === 'MANUAL_STOP') return '急停锁定'
			if (this.sensorObj.faultCode === 'POT_TIPPED') return '倾倒保护'
			return SAFETY_LABELS[this.sensorObj.safetyMode] || SAFETY_LABELS.INIT
		},
		pumpModeText() {
			const p = this.sensorObj.pumpMode
			if (p === 'RUNNING') return '浇水中'
			if (p === 'COOLDOWN') return '冷却保护'
			return '待命'
		},
		boardCards() {
			const nA = this.nodesObj.A || {}
			const nB = this.nodesObj.B || {}
			const nC = this.nodesObj.C || {}
			const latA = nA.latestTelemetry || nA.latest || {}
			const latB = nB.latestTelemetry || nB.latest || {}
			const latC = nC.latestTelemetry || nC.latest || {}
			const curB = nB.currentState || nB.state || null
			const curC = nC.currentState || nC.state || null
			const dataB = (curB && curB.data) || curB || {}
			const dataC = (curC && curC.data) || curC || {}

			const freshA = !!(nA.observedFresh != null ? nA.observedFresh : nA.online)
			const freshB = !!(nB.observedFresh != null ? nB.observedFresh : ((curB && curB.observedFresh) || nB.online))
			const freshC = !!(nC.observedFresh != null ? nC.observedFresh : ((curC && curC.observedFresh) || nC.online))
			const curCover = curC && curC.observedFresh && dataC.coverState ? dataC.coverState : this.sensorObj.coverState

			return [
				{
					nodeId: 'A',
					title: '环境采集板 A',
					role: 'BH1750 光照 · 电容式土壤湿度',
					isHub: false,
					fresh: freshA,
					seqText: latA.seq != null ? `#${latA.seq}` : '—',
					bootIdText: latA.bootId || '—',
					receivedAtText: formatTimeShort(latA.receivedAt),
					metrics: [
						{ label: '环境光照', value: latA.lux != null ? `${Number(latA.lux).toFixed(1)} lx` : '—' },
						{ label: '土壤湿度', value: latA.soilMoisturePct != null ? `${Math.round(latA.soilMoisturePct)}%` : (latA.soilRaw != null ? `原始 ADC ${latA.soilRaw}` : '待标定') }
					]
				},
				{
					nodeId: 'B',
					title: '主控决策板 B',
					role: 'NFC 绑定中枢 · 补光与水泵安全',
					isHub: true,
					fresh: freshB,
					seqText: latB.seq != null ? `#${latB.seq}` : (curB && curB.seq != null ? `#${curB.seq}` : '—'),
					bootIdText: latB.bootId || (curB && curB.bootId) || '—',
					receivedAtText: formatTimeShort(latB.receivedAt || (curB && curB.receivedAt)),
					metrics: [
						{ label: '补光区光照', value: latB.feedbackLux != null ? `${Number(latB.feedbackLux).toFixed(1)} lx` : '—' },
						{ label: '安全状态机', value: (curB && curB.observedFresh && dataB.safetyMode) ? dataB.safetyMode : this.sensorObj.safetyMode },
						{ label: '水泵状态', value: (curB && curB.observedFresh && dataB.pumpMode) ? dataB.pumpMode : this.sensorObj.pumpMode },
						{ label: '补光输出', value: (curB && curB.observedFresh ? dataB.lightOn === true : this.sensorObj.lightOn) ? 'ON' : 'OFF' }
					]
				},
				{
					nodeId: 'C',
					title: '维护守护板 C',
					role: 'MPU6050 姿态检测 · 开盖防误浇',
					isHub: false,
					fresh: freshC,
					seqText: latC.seq != null ? `#${latC.seq}` : (curC && curC.seq != null ? `#${curC.seq}` : '—'),
					bootIdText: latC.bootId || (curC && curC.bootId) || '—',
					receivedAtText: formatTimeShort(latC.receivedAt || (curC && curC.receivedAt)),
					metrics: [
						{ label: '舱盖判定', value: curCover || 'UNKNOWN' },
						{ label: '俯仰角 Pitch', value: latC.pitchDeg != null ? `${Number(latC.pitchDeg).toFixed(2)}°` : '—' },
						{ label: '横滚角 Roll', value: latC.rollDeg != null ? `${Number(latC.rollDeg).toFixed(2)}°` : '—' },
						{ label: '联锁策略', value: curCover === 'CLOSED' ? '允许自动' : '保守锁泵' }
					]
				}
			]
		},
		onlineBoardCount() {
			return this.boardCards.filter((b) => b.fresh).length
		},
		alertsList() {
			const raw = (this.overview && this.overview.alerts) || []
			if (Array.isArray(raw) && raw.length) {
				return raw.map((a, idx) => {
					const lvl = String(a.level || a.severity || '').toLowerCase()
					const tone = lvl === 'danger' || lvl === 'critical' || lvl === 'error'
						? 'clay'
						: (lvl === 'warning' || lvl === 'warn' ? 'amber' : 'cobalt')
					const n = a.node || a.nodeId
					return {
						id: a.id || `al-${idx}`,
						title: a.title || a.code || '系统告警',
						message: a.detail || a.message || '',
						nodeLabel: n ? `板 ${n}` : '系统',
						tone
					}
				})
			}
			// 若后端未返回告警但有明确的硬件保守态，仍给出直观提示
			const derived = []
			if (this.sensorObj.coverState === 'OPEN') {
				derived.push({ id: 'd-cover-open', title: '舱盖已打开，水泵已联锁暂停', message: '板 C 检测到开盖，系统自动暂停水泵以防溅水。', nodeLabel: '板 C', tone: 'clay' })
			} else if (this.sensorObj.coverState === 'UNKNOWN') {
				derived.push({ id: 'd-cover-unk', title: '舱盖状态待确认（保守锁泵）', message: '未收到新鲜盖态心跳，按安全规范保守禁止自动浇水。', nodeLabel: '板 C', tone: 'amber' })
			}
			if (this.sensorObj.safetyMode === 'FAULT') {
				derived.push({ id: 'd-fault', title: '控制板 B 进入故障保护态', message: '请检查板端串口日志与传感器连接。', nodeLabel: '板 B', tone: 'clay' })
			}
			return derived
		},
		telemetryAuditRows() {
			const s = this.sensorObj
			const q = s.quality || {}
			const mapTone = (qual) => (qual === 'ok' ? 'pine' : (qual === 'not_installed' ? 'muted' : 'amber'))
			return [
				{
					key: 'lux',
					label: s.lux != null ? '环境光照 (lux)' : '补光区参考光照 (feedbackLux)',
					node: s.lux != null ? 'NODE A' : 'NODE B',
					value: this.luxValueText,
					qualityLabel: format.qualityLabel(q.lux || 'not_installed'),
					tone: mapTone(q.lux || 'not_installed'),
					note: `阈值 ${this.careRules.luxLowThreshold} lx`
				},
				{
					key: 'soil',
					label: '土壤湿度 (soilMoisturePct)',
					node: 'NODE A',
					value: this.soilValueText,
					qualityLabel: format.qualityLabel(q.soil || 'not_installed'),
					tone: mapTone(q.soil || 'not_installed'),
					note: `偏干线 ${this.careRules.soilDryThresholdPct}%`
				},
				{
					key: 'cover',
					label: '舱盖状态与倾角 (coverState / pitch / roll)',
					node: 'NODE C',
					value: `${s.coverState || 'UNKNOWN'}${s.pitchDeg != null ? ` (${Number(s.pitchDeg).toFixed(1)}° / ${Number(s.rollDeg || 0).toFixed(1)}°)` : ''}`,
					qualityLabel: s.coverState === 'UNKNOWN' ? '待确认' : '正常',
					tone: s.coverState === 'CLOSED' ? 'pine' : (s.coverState === 'OPEN' ? 'clay' : 'amber'),
					note: 'OPEN / UNKNOWN 均硬锁定水泵'
				},
				{
					key: 'pump',
					label: '执行器安全状态 (safetyMode / pumpMode)',
					node: 'NODE B',
					value: `${s.safetyMode || 'INIT'} / ${s.pumpMode || 'IDLE'}`,
					qualityLabel: s.safetyMode === 'FAULT' ? '故障保护' : '本地红线在线',
					tone: s.safetyMode === 'FAULT' ? 'clay' : 'pine',
					note: `自动浇水 ${this.careRules.waterDurationSec}s · 冷却 ≥ ${Math.round(this.careRules.waterCooldownSec / 60)} min`
				}
			]
		},
		recentEventsList() {
			const raw = (this.overview && this.overview.recentEvents) || []
			return this.normalizeEventList(raw)
		},
		historyEventsList() {
			const raw = (this.historyPayload && this.historyPayload.events) || (this.overview && this.overview.recentEvents) || []
			return this.normalizeEventList(raw)
		},
		analyticsDaily() {
			return Array.isArray(this.analytics && this.analytics.daily) ? this.analytics.daily : []
		},
		activeAuditDay() {
			if (!this.analyticsDaily.length) return null
			const i = this.selectedDayIdx >= 0 && this.selectedDayIdx < this.analyticsDaily.length
				? this.selectedDayIdx
				: this.analyticsDaily.length - 1
			return this.analyticsDaily[i]
		},
		analyticsFirstLabel() { return this.analyticsDaily.length ? this.analyticsDaily[0].date : '' },
		analyticsMidLabel() { return this.analyticsDaily.length > 2 ? this.analyticsDaily[Math.floor(this.analyticsDaily.length / 2)].date : '' },
		analyticsLastLabel() { return this.analyticsDaily.length ? this.analyticsDaily[this.analyticsDaily.length - 1].date : '' },
		avgAuditScore() {
			if (!this.analyticsDaily.length) return '—'
			const sum = this.analyticsDaily.reduce((acc, d) => acc + Number(d.total || 0), 0)
			return Math.round(sum / this.analyticsDaily.length)
		},
		/** 桌面端固定纵横比高清 SVG 折线图（严格防止宽屏纵向拉爆） */
		desktopLineChartUri() {
			const pts = this.analyticsDaily
			const W = 680
			const H = 220
			const padL = 44
			const padR = 18
			const padT = 16
			const padB = 30
			const plotW = W - padL - padR
			const plotH = H - padT - padB
			const maxY = 40

			const ticks = [0, 10, 20, 30, 40]
			const gridSvg = ticks.map((t) => {
				const y = (padT + plotH - (t / maxY) * plotH).toFixed(1)
				return `<line x1="${padL}" y1="${y}" x2="${W - padR}" y2="${y}" stroke="#ecebe6" stroke-width="1"/>` +
					`<text x="${padL - 10}" y="${Number(y) + 4}" text-anchor="end" fill="#8b928d" font-size="12" font-family="-apple-system,sans-serif">${t}</text>`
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
				const dots = coords.map((c) =>
					`<circle cx="${c.x}" cy="${c.y}" r="3.4" fill="#ffffff" stroke="${color}" stroke-width="2"/>`
				).join('')
				return `<path d="${d}" fill="none" stroke="${color}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>${dots}`
			}

			let xLabels = ''
			if (pts.length) {
				const idxSet = pts.length >= 3 ? [0, Math.floor(pts.length / 2), pts.length - 1] : [0, pts.length - 1]
				xLabels = idxSet.map((i) => {
					const x = pts.length === 1 ? padL + plotW / 2 : padL + (i / (pts.length - 1)) * plotW
					const anchor = i === 0 ? 'start' : (i === pts.length - 1 ? 'end' : 'middle')
					return `<text x="${x.toFixed(1)}" y="${H - 8}" text-anchor="${anchor}" fill="#767e79" font-size="12" font-family="-apple-system,sans-serif">${pts[i].date}</text>`
				}).join('')
			}

			const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}">${gridSvg}${makeLine('light', '#0a66d6')}${makeLine('water', '#ea7b2a')}${makeLine('guard', '#256f4a')}${xLabels}</svg>`
			return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)
		}
	},
	watch: {
		showHardwareControls(visible) {
			if (visible) this.startCommandPolling()
			else this.stopCommandPolling()
		}
	},
	mounted() {
		this._consoleActive = true
		this._qrPollTimer = null
		this._qrTickTimer = null
		this._bindPollTimer = null
		this._consolePollTimer = null
		this._undoTimer = null
		this.bootstrap()
	},
	beforeUnmount() {
		this.stopAllTimers()
		if (this.undoVisible) this.confirmPendingRuleChange()
	},
	beforeDestroy() {
		this.stopAllTimers()
		if (this.undoVisible) this.confirmPendingRuleChange()
	},
	methods: {
		formatVal(spec, val) {
			return formatRuleValue(spec, val)
		},
		normalizeEventList(raw) {
			if (!Array.isArray(raw)) return []
			return raw.map((item, i) => {
				const kind = item.kind || ''
				const node = item.nodeId || item.node || ''
				const d = (item.data && typeof item.data === 'object') ? item.data : {}
				let title = item.title || item.summary || ''
				let detail = item.detail || item.message || ''
				let category = item.category || (node ? `板 ${node}` : '系统')
				let tone = 'cobalt'

				if (kind === 'event') {
					const code = item.eventCode || 'EVENT'
					const potTilt = node === 'C' && ['POT_TIPPED', 'POT_UPRIGHT'].includes(code)
					if (potTilt) title = code === 'POT_TIPPED' ? '花盆倾倒' : '花盆已直立'
					title = title || `板 ${node || '?'} 事件 · ${code}`
					const parts = []
					if (potTilt && Number.isFinite(d.pitchDeg) && Number.isFinite(d.rollDeg)) {
						parts.push(`俯仰 ${d.pitchDeg.toFixed(1)}° · 横滚 ${d.rollDeg.toFixed(1)}°`)
					}
					if (d.faultCode && d.faultCode !== 'NONE') parts.push(`故障码 ${d.faultCode}`)
					if (d.reason) parts.push(String(d.reason))
					if (d.coverState) parts.push(`舱盖 ${d.coverState}`)
					if (d.durationSec != null) parts.push(`时长 ${d.durationSec}s`)
					detail = detail || (parts.length ? parts.join(' · ') : `seq #${item.seq ?? '—'} · boot ${item.bootId || '—'}`)
					category = `事件 · 板 ${node || '?'}`
					tone = /FAULT|ERR|FAIL/i.test(code) || (d.faultCode && d.faultCode !== 'NONE') ? 'clay' : 'amber'
					if (potTilt) tone = code === 'POT_TIPPED' ? 'clay' : 'pine'
				} else if (kind === 'state') {
					title = title || `板 ${node || '?'} 状态快照 #${item.seq ?? '—'}`
					const parts = []
					if (d.safetyMode) parts.push(`安全态 ${d.safetyMode}`)
					if (d.pumpMode) parts.push(`水泵 ${d.pumpMode}`)
					if (d.lightOn != null) parts.push(`补光 ${d.lightOn ? '开' : '关'}`)
					if (d.coverState) parts.push(`舱盖 ${d.coverState}`)
					if (d.faultCode && d.faultCode !== 'NONE') parts.push(`故障 ${d.faultCode}`)
					detail = detail || (parts.length ? parts.join(' · ') : `boot ${item.bootId || '—'}`)
					category = `状态 · 板 ${node || '?'}`
					tone = (d.safetyMode === 'FAULT' || d.coverState === 'OPEN') ? 'clay' : 'pine'
				} else if (kind === 'telemetry') {
					title = title || `板 ${node || '?'} 遥测上报 #${item.seq ?? '—'}`
					const parts = []
					if (d.lux != null) parts.push(`光照 ${Math.round(d.lux)} lx`)
					if (d.feedbackLux != null) parts.push(`参考光照 ${Math.round(d.feedbackLux)} lx`)
					if (d.soilMoisturePct != null) parts.push(`土壤 ${Math.round(d.soilMoisturePct)}%`)
					if (d.pitchDeg != null) parts.push(`倾角 ${Number(d.pitchDeg).toFixed(1)}°/${Number(d.rollDeg || 0).toFixed(1)}°`)
					detail = detail || (parts.length ? parts.join(' · ') : `boot ${item.bootId || '—'}`)
					category = `遥测 · 板 ${node || '?'}`
					tone = node === 'B' ? 'pine' : 'cobalt'
				} else {
					const sev = String(item.level || item.severity || '').toLowerCase()
					tone = sev === 'danger' || sev === 'critical' || sev === 'error' ? 'clay'
						: (sev === 'warning' || sev === 'warn' ? 'amber' : 'cobalt')
					title = title || '系统记录'
				}

				return {
					id: item.id || `ev-${i}-${item.receivedAt || item.at || ''}`,
					title,
					detail,
					category,
					timeText: formatTimeShort(item.receivedAt || item.timestamp || item.at || item.createdAt),
					tone
				}
			})
		},
		stopQrTimers() {
			if (this._qrPollTimer) { clearInterval(this._qrPollTimer); this._qrPollTimer = null }
			if (this._qrTickTimer) { clearInterval(this._qrTickTimer); this._qrTickTimer = null }
		},
		stopBindTimer() {
			if (this._bindPollTimer) { clearInterval(this._bindPollTimer); this._bindPollTimer = null }
		},
		stopConsoleTimer() {
			if (this._consolePollTimer) { clearInterval(this._consolePollTimer); this._consolePollTimer = null }
		},
		clearUndoTimer() {
			if (this._undoTimer) { clearTimeout(this._undoTimer); this._undoTimer = null }
		},
		stopAllTimers() {
			this._consoleActive = false
			this._consoleRequest = null
			this.stopQrTimers()
			this.stopBindTimer()
			this.stopConsoleTimer()
			this.stopCommandPolling()
			this.clearUndoTimer()
		},
		startCommandPolling() {
			if (!this._consoleActive || this._commandPollTimer) return
			this.loadRecentCommands()
			this._commandPollTimer = setInterval(() => this.loadRecentCommands(), 2000)
		},
		stopCommandPolling() {
			clearInterval(this._commandPollTimer)
			this._commandPollTimer = null
			this._commandListRequest = null
		},
		async loadRecentCommands(force = false) {
			if (!this._consoleActive || !this.showHardwareControls || (this._commandListRequest && !force)) return
			const request = {}
			this._commandListRequest = request
			try {
				const res = await fetchRecentCommands()
				if (this._commandListRequest !== request) return
				const hasNewAck = this.commandListLoaded && !force && res.commands.some((record) =>
					record.ack && !this.recentCommands.some((previous) =>
						previous.requestId === record.requestId && previous.ackSeq === record.ackSeq &&
						previous.ackBootId === record.ackBootId && previous.status === record.status
					)
				)
				this.recentCommands = res.commands
				this.commandListLoaded = true
				this.commandListError = ''
				if (hasNewAck) this.loadConsoleData(false, true)
			} catch (error) {
				if (this._commandListRequest !== request) return
				if (error.statusCode === 401) this.redirectToLogin()
				else this.commandListError = formatHardwareError(error, '指令记录读取失败')
			} finally {
				if (this._commandListRequest === request) this._commandListRequest = null
			}
		},
		confirmManualWater(seconds) {
			this.onHardwareAction('water', seconds)
		},
		async onHardwareAction(key, seconds) {
			const emergencyStop = key === 'stop'
			if (!this._consoleActive || !this.showHardwareControls || this.stopBusy || (this.commandBusy && !emergencyStop)) return
			if (!getAuthToken()) {
				this.redirectToLogin()
				return
			}
			if (key === 'water' && seconds === undefined) {
				this.showWaterEditor = true
				this.waterFeedback = ''
				return
			}
			this.showWaterEditor = false
			const busyKey = emergencyStop ? 'stopBusy' : 'commandBusy'
			this[busyKey] = true
			this.commandError = ''
			try {
				const record = await sendHardwareAction(key, { origin: 'WEB', durationMs: key === 'water' ? seconds * 1000 : undefined })
				if (!this._consoleActive) return
				if (!this.recentCommands.some((item) => item.requestId === record.requestId)) {
					this.recentCommands = [record, ...this.recentCommands].slice(0, 20)
				}
				if (key === 'water') {
					const final = await waitForCommandReceipt(record, () => this._consoleActive, progress => {
						this.waterFeedback = progress
					})
					if (this._consoleActive) this.waterFeedback = formatCommandReceipt(final)
				}
			} catch (error) {
				if (!this._consoleActive) return
				if (error.statusCode === 401) this.redirectToLogin()
				else this.commandError = formatHardwareError(error, '指令未确认')
			} finally {
				this[busyKey] = false
				this.loadRecentCommands(true)
				this.loadConsoleData(false, true)
			}
		},
		async onConfirmOnlineSessions() {
			if (!this._consoleActive || !this.canOperateHardware || this.confirmingSessions || !this.sessionRecoveryNodes.length) return
			if (!getAuthToken()) {
				this.redirectToLogin()
				return
			}
			this.confirmingSessions = true
			try {
				const res = await confirmOnlineDeviceSessions()
				const feedback = res.results.some(r => r.confirmed && r.nodeId === 'B') ? await configSyncFeedback(res) : ''
				if (!this._consoleActive) return
				uni.showToast({ title: [formatSessionConfirmation(res.results), feedback].filter(Boolean).join(' · '), icon: 'none', duration: 2400 })
				this.loadConsoleData(false, true)
				this.loadRecentCommands(true)
			} catch (error) {
				if (!this._consoleActive) return
				if (error.statusCode === 401) this.redirectToLogin()
				else uni.showToast({ title: formatHardwareError(error, '确认新会话失败'), icon: 'none', duration: 2400 })
			} finally {
				this.confirmingSessions = false
			}
		},

		async bootstrap() {
			if (!getAuthToken()) {
				this.redirectToLogin()
				return
			}
			await this.loadConsoleData(false)
		},
		goProductHome() {
			navigateWeb('/')
		},
		redirectToLogin() {
			this.stopAllTimers()
			const cur = getWebPathname()
			const target = cur && cur !== '/' && cur !== '/login' ? cur : `/console/${this.activeNav || 'overview'}`
			navigateWeb(`/login?redirect=${encodeURIComponent(target)}`, { replace: true })
		},

		/* ==================== 控制台数据与门禁切换 ==================== */
		async loadConsoleData(showToast, force = false) {
			if (!this._consoleActive || (this.loadingConsole && !force)) return
			const request = {}
			this._consoleRequest = request
			this.loadingConsole = true
			try {
				const ov = await fetchConsoleOverview()
				if (this._consoleRequest !== request) return
				this.backendAlive = true
				this.overview = ov
				this.lastSyncAt = Date.now()
				if (ov.user) this.user = ov.user
				this.chamber = ov.chamber || null

				if (ov.plant) {
					const name = ov.plant.plantName || ov.plant.name || '沐芽'
					const species = ov.plant.species || '桌面绿萝'
					this.plantForm = { name, species }
					profile.saveProfile({ name, species, daysTogether: ov.plant.daysTogether || 12 })
				}
				if (ov.careProfile && ov.careProfile.values && !this.undoVisible) {
					this.careRules = Object.assign({}, DEFAULT_CARE_RULES, ov.careProfile.values)
					this.careRevision = Number(ov.careProfile.revision || 1)
					saveLocalCareRules(this.careRules, this.careRevision)
				}

				if (ov.analytics7d && Array.isArray(ov.analytics7d.daily) && this.historyDays === 7) {
					this.analytics = Object.assign({ isLive: this.chamberSource === 'REAL' }, ov.analytics7d)
					this.selectedDayIdx = ov.analytics7d.daily.length - 1
				}

				if (ov.accessState === 'BINDING_REQUIRED' || !ov.chamber) {
					this.enterBindingGate()
				} else {
					this.enterConsoleWorkbench()
					if (!force) await this.loadHistoryData()
					if (showToast && this._consoleRequest === request) {
						uni.showToast({ title: '已同步最新控制台数据', icon: 'none', duration: 1300 })
					}
				}
			} catch (e) {
				if (this._consoleRequest !== request) return
				if (e && e.statusCode === 401) {
					clearAuthSession()
					this.user = null
					this.chamber = null
					this.redirectToLogin()
				} else if (showToast) {
					uni.showToast({ title: (e && e.message) || '刷新失败', icon: 'none', duration: 1800 })
				}
			} finally {
				if (this._consoleRequest === request) this.loadingConsole = false
			}
		},
		enterBindingGate() {
			this.stopQrTimers()
			this.stopConsoleTimer()
			this.viewGate = 'BINDING_REQUIRED'
			syncBrowserUrl('/bind', { replace: true })
			if (!this._bindPollTimer) {
				this._bindPollTimer = setInterval(() => {
					this.loadConsoleData(false)
				}, 5000)
			}
		},
		enterConsoleWorkbench() {
			this.stopQrTimers()
			this.stopBindTimer()
			this.viewGate = 'CONSOLE'
			const curPath = getWebPathname()
			if (curPath === '/bind' || curPath === '/console' || curPath === '/pages/console/console') {
				syncBrowserUrl(`/console/${this.activeNav || 'overview'}`, { replace: true })
			}
			if (!this._consolePollTimer) {
				this._consolePollTimer = setInterval(() => {
					if (this.viewGate === 'CONSOLE' && !this.undoVisible) {
						this.loadConsoleData(false)
					}
				}, 10000)
			}
		},
		async loadHistoryData() {
			try {
				const res = await fetchConsoleHistory({ days: this.historyDays, limit: 40 })
				this.historyPayload = res
				if (res && res.analytics && Array.isArray(res.analytics.daily)) {
					this.analytics = Object.assign({ isLive: (res.source || this.chamberSource) === 'REAL' }, res.analytics)
					this.selectedDayIdx = res.analytics.daily.length - 1
					return
				}
			} catch (e) {
				// 若控制台历史接口暂不可用，降级复用公共聚合服务
			}
			const fallback = await fetchAnalyticsService({
				days: this.historyDays,
				source: this.chamberSource
			})
			this.analytics = fallback
			this.selectedDayIdx = Array.isArray(fallback.daily) ? fallback.daily.length - 1 : -1
		},
		switchNav(navKey) {
			if (this.activeNav === navKey) return
			if (this.undoVisible) this.confirmPendingRuleChange()
			this.activeNav = navKey
			syncBrowserUrl(`/console/${navKey}`)
			if (navKey === 'records' || navKey === 'overview') {
				this.loadHistoryData()
			}
		},
		changeHistoryDays(d) {
			if (this.historyDays === d) return
			this.historyDays = d
			this.loadHistoryData()
		},

		/* ==================== 守护规则编辑 + 5 秒撤销缓冲 ==================== */
		adjustRuleByStep(spec, dir) {
			const next = stepCareRuleValue(spec, this.careRules[spec.key], dir)
			if (next == null) return
			this.stageRuleChange(
				Object.assign({}, this.careRules, { [spec.key]: next }),
				'update',
				`已更新「${spec.label}」为 ${formatRuleValue(spec, next)}`
			)
		},
		setWaterRule(seconds) {
			this.setRulePreset(this.ruleSpecs.find(spec => spec.key === 'waterDurationSec'), seconds)
		},
		setRulePreset(spec, pv) {
			if (Number(this.careRules[spec.key]) === pv) return
			this.stageRuleChange(
				Object.assign({}, this.careRules, { [spec.key]: pv }),
				'update',
				`已更新「${spec.label}」为 ${formatRuleValue(spec, pv)}`
			)
		},
		onResetAllRules() {
			if (this.isDefaultRules) {
				uni.showToast({ title: '当前已是推荐默认设置', icon: 'none' })
				return
			}
			this.stageRuleChange(Object.assign({}, DEFAULT_CARE_RULES), 'reset', '已恢复默认守护规则')
		},
		stageRuleChange(nextRules, actionType, message) {
			if (!this.undoVisible) {
				this.undoPreviousRules = Object.assign({}, this.careRules)
			}
			this.clearUndoTimer()
			this.careRules = nextRules
			this.undoActionType = actionType
			this.undoMessage = message || '更改成功'
			this.undoBannerKey += 1
			this.undoVisible = true
			this._undoTimer = setTimeout(() => {
				this.confirmPendingRuleChange()
			}, 5000)
		},
		revertPendingRuleChange() {
			this.clearUndoTimer()
			if (this.undoPreviousRules) {
				this.careRules = Object.assign({}, this.undoPreviousRules)
			}
			this.undoPreviousRules = null
			this.undoVisible = false
			uni.showToast({ title: '已撤销更改，保留原规则', icon: 'none', duration: 1500 })
		},
		async confirmPendingRuleChange() {
			if (!this.undoVisible) return
			this.clearUndoTimer()
			const targetRules = Object.assign({}, this.careRules)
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
				const feedback = await configSyncFeedback(res)
				if (feedback) uni.showToast({ title: feedback, icon: 'none' })
			} catch (e) {
				if (e && e.statusCode === 409) {
					const fresh = getLocalCareRules()
					this.careRules = fresh.values
					this.careRevision = fresh.revision
					uni.showToast({ title: '规则已被小程序端更新，已同步最新值', icon: 'none', duration: 2200 })
				} else {
					uni.showToast({ title: (e && e.message) || '规则保存失败', icon: 'none', duration: 2000 })
				}
			}
		},

		/* ==================== 解绑 / 植物档案 / 退出 ==================== */
		onUnbindChamber() {
			if (!this.activeChamber) return
			uni.showModal({
				title: '解绑当前养成舱',
				content: `解绑 ${this.chamberCode} 后，桌面端将回到待绑定门禁页，你可随时在小程序重新绑定控制板 B。`,
				success: async (res) => {
					if (!res.confirm) return
					try {
						await unbindChamberRemote(this.chamberBindingRev)
						this.chamber = null
						await this.loadConsoleData(false)
					} catch (e) {
						uni.showToast({ title: (e && e.message) || '解绑失败', icon: 'none', duration: 2000 })
					}
				}
			})
		},
		async onSavePlantProfile() {
			if (this.savingPlant) return
			this.savingPlant = true
			try {
				const plantName = String(this.plantForm.name || '').trim() || '沐芽'
				const species = String(this.plantForm.species || '').trim() || '桌面绿萝'
				await savePlantProfileRemote({ plantName, species })
				this.plantForm = { name: plantName, species }
				if (this.overview && this.overview.plant) {
					this.overview.plant.plantName = plantName
					this.overview.plant.species = species
				}
				uni.showToast({ title: '植物档案已同步', icon: 'success' })
			} catch (e) {
				uni.showToast({ title: (e && e.message) || '保存失败', icon: 'none' })
			} finally {
				this.savingPlant = false
			}
		},
		async onLogout() {
			this.stopAllTimers()
			await logoutAccount()
			this.user = null
			this.chamber = null
			this.overview = null
			navigateWeb('/login', { replace: true })
		}
	}
}
</script>

<style scoped>
/* ============================================================
   SproutSync Botanical Atelier · 桌面管理控制台专属样式（px 精排）
   ============================================================ */
.ws-root {
	min-height: 100vh;
	background: #f8fafc;
	color: #0f172a;
	font-family: -apple-system, BlinkMacSystemFont, 'SF Pro Text', 'PingFang SC', 'Helvetica Neue', sans-serif;
	font-size: 14px;
	line-height: 1.5;
	box-sizing: border-box;
}

/* 通用卡片与按钮（升级为净白高冷瓷质感） */
.ws-card {
	background: #ffffff;
	border: 1px solid #eaecf0;
	border-radius: 16px;
	box-shadow: 0 1px 3px rgba(15, 23, 42, 0.03), 0 4px 16px rgba(15, 23, 42, 0.02);
	box-sizing: border-box;
}
.ws-btn {
	display: inline-flex;
	align-items: center;
	justify-content: center;
	gap: 7px;
	height: 36px;
	padding: 0 16px;
	border-radius: 999px;
	font-size: 13px;
	font-weight: 600;
	cursor: pointer;
	user-select: none;
	transition: opacity 160ms ease, transform 160ms ease, background-color 160ms ease;
	box-sizing: border-box;
}
.ws-btn:hover { opacity: 0.92; }
.ws-btn:active { transform: scale(0.98); }
.ws-btn.is-disabled { opacity: 0.42; pointer-events: none; }
.ws-btn--dark {
	background: #111315;
	color: #ffffff;
	box-shadow: 0 4px 12px rgba(17, 19, 21, 0.14);
}
.ws-btn--ghost {
	background: #ffffff;
	color: #0f172a;
	border: 1px solid #dce1e8;
}
.ws-btn--danger-ghost {
	background: #fef2f2;
	color: #b91c1c;
	border: 1px solid #fecaca;
}

/* 语义徽章 */
.kpi-badge,
.tb-source {
	display: inline-flex;
	align-items: center;
	padding: 3px 10px;
	border-radius: 999px;
	font-size: 12px;
	font-weight: 600;
	white-space: nowrap;
}
.badge-pine { background: #ecfdf5; color: #065f46; }
.badge-cobalt { background: #eff6ff; color: #1d4ed8; }
.badge-amber { background: #fffbeb; color: #b45309; }
.badge-clay { background: #fef2f2; color: #b91c1c; }
.badge-muted { background: #f1f5f9; color: #64748b; }

.ws-spin {
	width: 28px;
	height: 28px;
	border-radius: 50%;
	border: 3px solid rgba(23, 25, 24, 0.12);
	border-top-color: #171918;
	animation: ws-rotate 750ms linear infinite;
}
@keyframes ws-rotate {
	0% { transform: rotate(0deg); }
	100% { transform: rotate(360deg); }
}

/* ==================== 门禁 1 & 2 画布 ==================== */
.gate-canvas {
	min-height: 100vh;
	padding: 28px 40px 48px;
	display: flex;
	flex-direction: column;
	background: #ffffff;
	box-sizing: border-box;
}
.gate-topbar {
	max-width: 1120px;
	width: 100%;
	margin: 0 auto 36px;
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 16px;
}
.brand-lockup {
	display: flex;
	align-items: center;
	gap: 12px;
}
.brand-emblem {
	width: 44px;
	height: 44px;
	border-radius: 13px;
	background: #ffffff;
	border: 1px solid rgba(23, 25, 24, 0.08);
	box-shadow: 0 4px 14px rgba(23, 25, 24, 0.06);
	display: flex;
	align-items: center;
	justify-content: center;
	flex-shrink: 0;
}
.brand-emblem--sm {
	width: 36px;
	height: 36px;
	border-radius: 11px;
}
.brand-copy { display: flex; flex-direction: column; }
.brand-name { font-size: 18px; font-weight: 700; color: #171918; letter-spacing: -0.2px; }
.brand-sub { font-size: 12px; color: #767e79; }

.sys-pill {
	display: inline-flex;
	align-items: center;
	gap: 8px;
	padding: 6px 14px;
	border-radius: 999px;
	background: #ffffff;
	border: 1px solid rgba(23, 25, 24, 0.08);
	font-size: 12px;
	font-weight: 600;
	color: #5c6660;
}
.sys-dot { width: 8px; height: 8px; border-radius: 50%; background: #d97706; }
.sys-dot--ok { background: #256f4a; }
.gate-user-bar { display: flex; align-items: center; gap: 12px; }
.gate-user-name { font-size: 13px; font-weight: 600; color: #434a46; }

/* 扫码登录双栏主卡 */
.login-grid {
	max-width: 1020px;
	width: 100%;
	margin: auto;
	display: grid;
	grid-template-columns: 1.15fr 0.85fr;
	gap: 44px;
	align-items: center;
}
.login-editorial { display: flex; flex-direction: column; }
.ed-eyebrow {
	font-size: 11px;
	font-weight: 700;
	letter-spacing: 2.2px;
	color: #256f4a;
}
.ed-title {
	margin-top: 10px;
	font-size: 32px;
	font-weight: 700;
	line-height: 1.24;
	color: #171918;
	letter-spacing: -0.4px;
}
.ed-desc {
	margin-top: 14px;
	font-size: 14px;
	line-height: 1.65;
	color: #5a635e;
}
.step-list {
	margin-top: 28px;
	display: flex;
	flex-direction: column;
	gap: 16px;
}
.step-item {
	display: flex;
	align-items: flex-start;
	gap: 14px;
	padding: 14px 16px;
	border-radius: 14px;
	background: rgba(255, 255, 255, 0.72);
	border: 1px solid rgba(23, 25, 24, 0.06);
}
.step-num {
	width: 28px;
	height: 28px;
	border-radius: 8px;
	background: #171918;
	color: #ffffff;
	font-size: 12px;
	font-weight: 700;
	display: flex;
	align-items: center;
	justify-content: center;
	flex-shrink: 0;
}
.step-body { display: flex; flex-direction: column; gap: 2px; }
.step-title { font-size: 14px; font-weight: 700; color: #171918; }
.step-sub { font-size: 12px; color: #6d7570; line-height: 1.5; }
.ed-foot-tags {
	margin-top: 22px;
	display: flex;
	flex-wrap: wrap;
	gap: 8px;
}
.ed-tag {
	padding: 5px 12px;
	border-radius: 999px;
	background: #eae8e1;
	color: #434a46;
	font-size: 12px;
	font-weight: 600;
}
.ed-tag--hub {
	background: #eaf4ee;
	color: #1a5336;
}

/* 右侧二维码卡 */
.qr-card {
	background: #ffffff;
	border: 1px solid rgba(23, 25, 24, 0.08);
	border-radius: 22px;
	padding: 30px 28px 24px;
	box-shadow: 0 18px 48px rgba(23, 25, 24, 0.08);
	display: flex;
	flex-direction: column;
	align-items: center;
	text-align: center;
}
.qr-card-head { margin-bottom: 20px; }
.qr-title { display: block; font-size: 20px; font-weight: 700; color: #171918; }
.qr-sub { display: block; margin-top: 6px; font-size: 13px; color: #6c746f; line-height: 1.5; }

.qr-stage { display: flex; justify-content: center; width: 100%; }
.qr-frame {
	position: relative;
	width: 236px;
	height: 236px;
	padding: 12px;
	border-radius: 18px;
	background: #ffffff;
	border: 1px solid rgba(23, 25, 24, 0.1);
	box-shadow: 0 6px 20px rgba(23, 25, 24, 0.05);
	display: flex;
	align-items: center;
	justify-content: center;
	box-sizing: border-box;
	overflow: hidden;
}
.qr-img { width: 210px; height: 210px; display: block; }
.qr-placeholder {
	display: flex;
	flex-direction: column;
	align-items: center;
	gap: 10px;
}
.qr-loading-txt { font-size: 12px; color: #767e79; }

.qr-overlay {
	position: absolute;
	top: 0;
	right: 0;
	bottom: 0;
	left: 0;
	background: rgba(255, 255, 255, 0.94);
	backdrop-filter: blur(6px);
	display: flex;
	flex-direction: column;
	align-items: center;
	justify-content: center;
	padding: 18px;
	gap: 8px;
}
.qr-ov-badge {
	width: 44px;
	height: 44px;
	border-radius: 50%;
	display: flex;
	align-items: center;
	justify-content: center;
}
.qr-ov-badge--pine { background: #256f4a; }
.qr-ov-title { font-size: 15px; font-weight: 700; color: #171918; }
.qr-ov-sub { font-size: 12px; color: #6c746f; line-height: 1.45; }
.qr-retry-btn { margin-top: 6px; }

.confirm-strip {
	margin-top: 20px;
	width: 100%;
	padding: 12px 16px;
	border-radius: 14px;
	background: #f8fafc;
	border: 1px solid rgba(23, 25, 24, 0.06);
	display: flex;
	align-items: center;
	justify-content: space-between;
	box-sizing: border-box;
}
.confirm-left { display: flex; flex-direction: column; align-items: flex-start; }
.confirm-lbl { font-size: 11px; color: #767e79; }
.confirm-code { font-size: 24px; font-weight: 700; color: #171918; letter-spacing: 2px; line-height: 1.25; }
.confirm-right { display: flex; flex-direction: column; align-items: flex-end; }
.confirm-ttl { font-size: 14px; font-weight: 700; color: #256f4a; }
.confirm-hint { font-size: 11px; color: #767e79; }

.qr-progress-track {
	margin-top: 10px;
	width: 100%;
	height: 4px;
	border-radius: 999px;
	background: #f1f5f9;
	overflow: hidden;
}
.qr-progress-fill {
	height: 100%;
	background: #256f4a;
	transition: width 900ms linear;
}
.qr-foot {
	margin-top: 16px;
	width: 100%;
	display: flex;
	align-items: center;
	justify-content: space-between;
	font-size: 12px;
	color: #6c746f;
}
.qr-foot-link {
	display: inline-flex;
	align-items: center;
	gap: 5px;
	cursor: pointer;
	font-weight: 600;
	color: #434a46;
}
.qr-foot-link:hover { color: #171918; }
.qr-foot-note { font-size: 12px; color: #8c948f; }

/* 门禁 2：待绑定板 B 卡 */
.bind-gate-card {
	max-width: 760px;
	width: 100%;
	margin: auto;
	background: #ffffff;
	border: 1px solid rgba(23, 25, 24, 0.08);
	border-radius: 22px;
	padding: 38px 36px;
	box-shadow: 0 18px 48px rgba(23, 25, 24, 0.07);
	display: flex;
	flex-direction: column;
	align-items: center;
	text-align: center;
	box-sizing: border-box;
}
.bind-gate-ico {
	width: 68px;
	height: 68px;
	border-radius: 20px;
	background: #eaf4ee;
	display: flex;
	align-items: center;
	justify-content: center;
	margin-bottom: 18px;
}
.bind-gate-title { font-size: 24px; font-weight: 700; color: #171918; }
.bind-gate-desc { margin-top: 10px; max-width: 580px; font-size: 14px; color: #606964; line-height: 1.65; }

.topology-strip {
	margin-top: 26px;
	width: 100%;
	display: flex;
	align-items: center;
	justify-content: center;
	gap: 10px;
}
.topo-node {
	flex: 1;
	padding: 14px 12px;
	border-radius: 14px;
	background: #f8fafc;
	border: 1px solid rgba(23, 25, 24, 0.07);
	display: flex;
	flex-direction: column;
	gap: 4px;
}
.topo-node--hub {
	background: #eaf4ee;
	border-color: rgba(37, 111, 74, 0.25);
}
.topo-tag { font-size: 11px; font-weight: 700; color: #767e79; letter-spacing: 0.8px; }
.topo-tag--hub { color: #1a5336; }
.topo-name { font-size: 13px; font-weight: 700; color: #171918; }
.topo-line { width: 22px; height: 2px; background: rgba(23, 25, 24, 0.16); flex-shrink: 0; }

.bind-steps-row {
	margin-top: 20px;
	width: 100%;
	display: grid;
	grid-template-columns: repeat(3, 1fr);
	gap: 12px;
}
.bind-step-box {
	padding: 14px 12px;
	border-radius: 12px;
	background: #f8fafc;
	border: 1px solid rgba(23, 25, 24, 0.06);
	display: flex;
	flex-direction: column;
	align-items: center;
	gap: 6px;
}
.bs-num {
	width: 24px;
	height: 24px;
	border-radius: 50%;
	background: #171918;
	color: #ffffff;
	font-size: 12px;
	font-weight: 700;
	display: flex;
	align-items: center;
	justify-content: center;
}
.bs-txt { font-size: 12px; color: #434a46; line-height: 1.45; }
.bind-gate-actions {
	margin-top: 26px;
	display: flex;
	flex-direction: column;
	align-items: center;
	gap: 10px;
}
.bind-poll-hint { font-size: 12px; color: #767e79; }

/* ==================== 正式工作台（左固定侧栏 + 右主区） ==================== */
.workbench {
	display: flex;
	min-height: 100vh;
}
.sidebar {
	width: 248px;
	flex-shrink: 0;
	background: #ffffff;
	border-right: 1px solid #eaecf0;
	display: flex;
	flex-direction: column;
	position: sticky;
	top: 0;
	height: 100vh;
	box-sizing: border-box;
}
.sb-brand {
	padding: 20px 18px 16px;
	display: flex;
	align-items: center;
	gap: 11px;
	border-bottom: 1px solid rgba(23, 25, 24, 0.06);
}
.sb-brand-title { font-size: 16px; font-weight: 700; color: #171918; }
.sb-brand-sub { font-size: 11px; color: #767e79; }

.sb-nav {
	flex: 1;
	padding: 14px 12px;
	overflow-y: auto;
	display: flex;
	flex-direction: column;
	gap: 4px;
}
.sb-group {
	margin: 14px 10px 6px;
	font-size: 11px;
	font-weight: 700;
	letter-spacing: 1px;
	color: #8c948f;
}
.sb-group:first-child { margin-top: 4px; }
.sb-item {
	display: flex;
	align-items: center;
	gap: 10px;
	padding: 10px 12px;
	border-radius: 12px;
	font-size: 13px;
	font-weight: 600;
	color: #434a46;
	cursor: pointer;
	transition: background-color 140ms ease, color 140ms ease;
}
.sb-item:hover { background: rgba(23, 25, 24, 0.045); color: #171918; }
.sb-item.is-active {
	background: #171918;
	color: #ffffff;
	box-shadow: 0 6px 16px rgba(23, 25, 24, 0.14);
}
.sb-pill {
	margin-left: auto;
	padding: 2px 8px;
	border-radius: 999px;
	font-size: 11px;
	background: rgba(23, 25, 24, 0.07);
	color: #434a46;
}
.sb-item.is-active .sb-pill {
	background: rgba(255, 255, 255, 0.2);
	color: #ffffff;
}

.sb-footer {
	padding: 12px;
	border-top: 1px solid rgba(23, 25, 24, 0.06);
}
.sb-user-card {
	display: flex;
	align-items: center;
	gap: 10px;
	padding: 10px;
	border-radius: 12px;
	background: #ffffff;
	border: 1px solid rgba(23, 25, 24, 0.07);
}
.sb-avatar {
	width: 34px;
	height: 34px;
	border-radius: 50%;
	overflow: hidden;
	background: #171918;
	display: flex;
	align-items: center;
	justify-content: center;
	flex-shrink: 0;
}
.sb-avatar-img {
	width: 100%;
	height: 100%;
	display: block;
}
.sb-user-meta { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.sb-user-name { font-size: 13px; font-weight: 700; color: #171918; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sb-chamber-code { font-size: 11px; color: #767e79; }
.sb-logout-btn {
	width: 30px;
	height: 30px;
	border-radius: 8px;
	display: flex;
	align-items: center;
	justify-content: center;
	cursor: pointer;
}
.sb-logout-btn:hover { background: #f1f5f9; }

/* 右侧主区 */
.main-shell {
	flex: 1;
	min-width: 0;
	display: flex;
	flex-direction: column;
}
.topbar {
	height: 62px;
	padding: 0 32px;
	background: rgba(255, 255, 255, 0.9);
	backdrop-filter: blur(12px);
	border-bottom: 1px solid #eaecf0;
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 16px;
	position: sticky;
	top: 0;
	z-index: 20;
	box-sizing: border-box;
}
.tb-left,
.tb-right {
	display: flex;
	align-items: center;
	gap: 12px;
}
.tb-crumb { font-size: 13px; font-weight: 600; color: #5c6660; }
.tb-mqtt {
	display: inline-flex;
	align-items: center;
	gap: 6px;
	font-size: 12px;
	color: #767e79;
}
.tb-mqtt-dot { width: 7px; height: 7px; border-radius: 50%; background: #d97706; }
.tb-mqtt.is-ok .tb-mqtt-dot { background: #256f4a; }
.tb-sync { font-size: 12px; color: #767e79; }

.mobile-nav-strip {
	display: none;
	gap: 8px;
	padding: 10px 16px;
	overflow-x: auto;
	background: #f8fafc;
	border-bottom: 1px solid rgba(23, 25, 24, 0.07);
}
.m-nav-pill {
	padding: 6px 14px;
	border-radius: 999px;
	font-size: 12px;
	font-weight: 600;
	background: #f1f5f9;
	color: #434a46;
	white-space: nowrap;
}
.m-nav-pill.is-active { background: #171918; color: #ffffff; }

.main-body {
	width: 100%;
	max-width: 1320px;
	margin: 0 auto;
	padding: 26px 32px 52px;
	box-sizing: border-box;
	display: flex;
	flex-direction: column;
	gap: 20px;
}
.page-head {
	display: flex;
	align-items: flex-end;
	justify-content: space-between;
	gap: 16px;
}
.page-title { display: block; font-size: 24px; font-weight: 700; color: #171918; letter-spacing: -0.3px; }
.page-sub { display: block; margin-top: 4px; font-size: 13px; color: #6c746f; }
.page-date { font-size: 13px; color: #767e79; }

.session-recovery-bar {
	display: flex;
	align-items: center;
	flex-wrap: wrap;
	gap: 10px;
	width: 100%;
	margin: 0;
	padding: 12px 16px;
	border: 1px solid #9fd8cc;
	border-radius: 12px;
	background: #e4f7f2;
	color: #09645b;
	text-align: left;
	font-size: 14px;
	font-weight: 600;
	line-height: 1.5;
}
.session-recovery-nodes { margin-left: auto; font-size: 12px; }
.session-recovery-bar::after, .hardware-btn::after { border: 0; }
.hardware-panel { padding: 20px; }
.hardware-heading, .hardware-actions {
	display: flex;
	align-items: center;
	flex-wrap: wrap;
	gap: 10px;
}
.hardware-heading { justify-content: space-between; }
.hardware-actions { margin: 14px 0 16px; }
.hardware-btn { width: auto; margin: 0; line-height: 1.4; }
.hardware-btn--stop { color: #a33724; border-color: #e8bdb3; }
.hardware-state, .hardware-empty, .hardware-record-meta { font-size: 12px; color: #59615c; }
.hardware-error { display: block; font-size: 13px; color: #a33724; }
.hardware-history { padding-top: 14px; border-top: 1px solid #eaecf0; }
.hardware-history-title { display: block; margin-bottom: 6px; font-size: 13px; font-weight: 700; }
.hardware-history-list { max-height: 280px; overflow-y: auto; }
.hardware-history-row {
	display: grid;
	grid-template-columns: minmax(122px, 1fr) minmax(170px, 2fr) minmax(130px, 1fr);
	align-items: center;
	gap: 10px 16px;
	padding: 9px 0;
	border-bottom: 1px solid #eff1f3;
}
.hardware-history-row:last-child { border-bottom: 0; }
.hardware-record-title, .hardware-record-meta { display: block; }
.hardware-record-title { font-size: 13px; font-weight: 600; }
.hardware-receipt { font-size: 13px; color: #475467; }
.receipt-completed { color: #256f4a; }
.receipt-rejected, .receipt-failed { color: #a33724; }
@media (max-width: 650px) {
	.hardware-history-row { grid-template-columns: 1fr; row-gap: 3px; }
}

/* 4 列 KPI */
.kpi-grid {
	display: grid;
	grid-template-columns: repeat(4, 1fr);
	gap: 16px;
}
.kpi-card {
	padding: 18px 20px;
	display: flex;
	flex-direction: column;
	gap: 8px;
}
.kpi-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.kpi-label { font-size: 13px; font-weight: 600; color: #6c746f; }
.kpi-val { font-size: 26px; font-weight: 700; color: #171918; line-height: 1.2; }
.kpi-sub { font-size: 12px; color: #767e79; }
.kpi-bar {
	width: 100%;
	height: 6px;
	border-radius: 999px;
	background: #f1f5f9;
	overflow: hidden;
}
.kpi-bar-fill { height: 100%; background: #0a66d6; border-radius: 999px; }
.kpi-dots { display: flex; gap: 6px; margin-top: 2px; }
.node-chip {
	padding: 2px 9px;
	border-radius: 999px;
	font-size: 11px;
	font-weight: 600;
	background: #f1f5f9;
	color: #8c948f;
}
.node-chip.is-on { background: #eaf4ee; color: #1a5336; }

/* 告警中心 */
.alert-panel,
.chart-panel,
.events-panel,
.table-card,
.rules-panel,
.set-card {
	padding: 20px 22px;
}
.panel-head {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 16px;
	margin-bottom: 16px;
}
.panel-title-row { display: flex; align-items: center; gap: 12px; }
.panel-ico {
	width: 40px;
	height: 40px;
	border-radius: 12px;
	display: flex;
	align-items: center;
	justify-content: center;
	flex-shrink: 0;
}
.panel-ico--pine { background: #eaf4ee; }
.panel-ico--clay { background: #fceee8; }
.panel-title { display: block; font-size: 16px; font-weight: 700; color: #171918; }
.panel-sub { display: block; margin-top: 2px; font-size: 12px; color: #767e79; }

.alert-counters { display: flex; align-items: center; gap: 22px; }
.ac-cell { display: flex; flex-direction: column; align-items: flex-end; }
.ac-lbl { font-size: 11px; color: #767e79; }
.ac-num { font-size: 16px; font-weight: 700; color: #171918; }
.ac-num.is-warn { color: #c85a32; }
.ac-link { font-size: 13px; font-weight: 600; color: #171918; cursor: pointer; white-space: nowrap; }
.ac-link:hover { text-decoration: underline; }

.alert-list { display: flex; flex-direction: column; gap: 10px; }
.alert-row {
	display: flex;
	align-items: center;
	gap: 12px;
	padding: 12px 14px;
	border-radius: 12px;
	background: #f8fafc;
	border: 1px solid rgba(23, 25, 24, 0.06);
}
.al-dot { width: 9px; height: 9px; border-radius: 50%; flex-shrink: 0; }
.al-dot--clay { background: #c85a32; }
.al-dot--amber { background: #d97706; }
.al-dot--cobalt { background: #0a66d6; }
.al-dot--pine { background: #256f4a; }
.al-body { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.al-title { font-size: 13px; font-weight: 700; color: #171918; }
.al-msg { font-size: 12px; color: #6c746f; }
.al-node { font-size: 12px; font-weight: 600; color: #5c6660; background: #f1f5f9; padding: 3px 10px; border-radius: 999px; }
.alert-empty {
	padding: 16px 14px;
	border-radius: 12px;
	background: #f8fafc;
	color: #5a635e;
	font-size: 13px;
}

/* 总览下区双列 + 固定高度 SVG 图表 */
.split-grid {
	display: grid;
	grid-template-columns: 1.4fr 1fr;
	gap: 16px;
}
.charts-2col {
	display: grid;
	grid-template-columns: 1fr 1fr;
	gap: 16px;
}
.seg-group {
	display: inline-flex;
	padding: 3px;
	border-radius: 999px;
	background: #f1f5f9;
}
.seg-btn {
	padding: 5px 14px;
	border-radius: 999px;
	font-size: 12px;
	font-weight: 600;
	color: #6c746f;
	cursor: pointer;
}
.seg-btn.is-active {
	background: #ffffff;
	color: #171918;
	box-shadow: 0 1px 4px rgba(23, 25, 24, 0.08);
}

.desk-chart-box {
	width: 100%;
	height: 220px;
	display: flex;
	align-items: center;
	justify-content: center;
	overflow: hidden;
}
.desk-chart-box--tall { height: 240px; }
.desk-chart-svg {
	width: 100%;
	height: 100%;
	max-height: 240px;
	display: block;
}
.chart-legend-row {
	margin-top: 12px;
	padding-top: 12px;
	border-top: 1px solid rgba(23, 25, 24, 0.06);
	display: flex;
	align-items: center;
	flex-wrap: wrap;
	gap: 18px;
	font-size: 12px;
	color: #5c6660;
}
.lg-item { display: inline-flex; align-items: center; gap: 6px; }
.lg-dot { width: 9px; height: 9px; border-radius: 50%; }
.lg-meta { margin-left: auto; font-weight: 700; color: #171918; }

/* 近期事件流 */
.ev-list { display: flex; flex-direction: column; }
.ev-row {
	display: flex;
	align-items: flex-start;
	gap: 10px;
	padding: 11px 0;
	border-bottom: 1px solid rgba(23, 25, 24, 0.06);
}
.ev-row:last-child { border-bottom: none; }
.ev-dot { width: 8px; height: 8px; border-radius: 50%; margin-top: 6px; flex-shrink: 0; }
.ev-body { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.ev-title { font-size: 13px; font-weight: 600; color: #171918; }
.ev-detail { font-size: 12px; color: #6c746f; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ev-time { font-size: 11px; color: #8c948f; white-space: nowrap; }

/* 三板硬件监测 */
.board-grid {
	display: grid;
	grid-template-columns: repeat(3, 1fr);
	gap: 16px;
}
.board-card {
	padding: 20px;
	display: flex;
	flex-direction: column;
	gap: 16px;
}
.board-head { display: flex; align-items: center; gap: 12px; }
.board-id-badge {
	width: 38px;
	height: 38px;
	border-radius: 11px;
	background: #f1f5f9;
	color: #171918;
	font-size: 16px;
	font-weight: 700;
	display: flex;
	align-items: center;
	justify-content: center;
	flex-shrink: 0;
}
.board-id--hub { background: #171918; color: #ffffff; }
.board-meta { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.board-name { font-size: 15px; font-weight: 700; color: #171918; }
.board-role { font-size: 12px; color: #767e79; }

.board-kv-grid {
	display: grid;
	grid-template-columns: repeat(2, 1fr);
	gap: 10px;
}
.b-kv {
	padding: 10px 12px;
	border-radius: 10px;
	background: #f8fafc;
	display: flex;
	flex-direction: column;
	gap: 2px;
}
.b-kv-lbl { font-size: 11px; color: #767e79; }
.b-kv-val { font-size: 15px; font-weight: 700; color: #171918; }
.board-foot {
	padding-top: 12px;
	border-top: 1px solid rgba(23, 25, 24, 0.06);
	display: flex;
	justify-content: space-between;
	font-size: 11px;
	color: #8c948f;
}

/* 数据审计表 */
.data-table { display: flex; flex-direction: column; }
.dt-row {
	display: grid;
	grid-template-columns: 1.5fr 0.7fr 1.1fr 0.8fr 1.5fr;
	gap: 12px;
	align-items: center;
	padding: 12px 10px;
	border-bottom: 1px solid rgba(23, 25, 24, 0.06);
	font-size: 13px;
}
.dt-head {
	background: #f8fafc;
	border-radius: 10px;
	border-bottom: none;
	font-size: 12px;
	font-weight: 700;
	color: #6c746f;
}
.dt-strong { font-weight: 600; color: #171918; }
.dt-muted { color: #6c746f; font-size: 12px; }

/* 记录页：固定高度堆叠柱状图 */
.day-callout {
	padding: 10px 14px;
	border-radius: 12px;
	background: #f8fafc;
	margin-bottom: 14px;
	display: flex;
	flex-direction: column;
	gap: 2px;
}
.dc-line { font-size: 13px; font-weight: 600; color: #171918; }
.dc-note { font-size: 12px; color: #6c746f; }

.desk-stack-plot {
	position: relative;
	height: 196px;
}
.ds-grid {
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
.ds-line { width: 100%; height: 1px; background: #ecebe6; }
.ds-cols {
	position: relative;
	z-index: 2;
	height: 100%;
	display: flex;
	align-items: flex-end;
	gap: 8px;
	padding: 0 4px;
}
.ds-col {
	flex: 1;
	height: 100%;
	display: flex;
	align-items: flex-end;
	justify-content: center;
	opacity: 0.78;
	cursor: pointer;
	transition: opacity 150ms ease, transform 150ms ease;
}
.ds-col:hover,
.ds-col.is-selected {
	opacity: 1;
	transform: translateY(-2px);
}
.ds-bar {
	width: 100%;
	max-width: 34px;
	border-radius: 6px 6px 2px 2px;
	overflow: hidden;
	display: flex;
	flex-direction: column;
}
.seg-light { background: #0a66d6; }
.seg-water { background: #ea7b2a; }
.seg-guard { background: #256f4a; }
.ds-xaxis {
	display: flex;
	justify-content: space-between;
	margin-top: 8px;
	font-size: 11px;
	color: #767e79;
}

/* 舱体与规则页 */
.chamber-banner {
	padding: 20px 22px;
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 16px;
}
.cb-left { display: flex; align-items: center; gap: 14px; }
.cb-title-row { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.cb-code { font-size: 18px; font-weight: 700; color: #171918; }
.cb-rev { font-size: 12px; color: #767e79; }
.cb-sub { display: block; margin-top: 4px; font-size: 13px; color: #6c746f; }

.rules-grid {
	display: grid;
	grid-template-columns: repeat(2, 1fr);
	gap: 16px;
}
.rule-card {
	padding: 18px;
	border-radius: 14px;
	background: #f8fafc;
	border: 1px solid rgba(23, 25, 24, 0.07);
	display: flex;
	flex-direction: column;
	gap: 12px;
}
.rc-top { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; }
.rc-title { display: block; font-size: 15px; font-weight: 700; color: #171918; }
.rc-hint { display: block; margin-top: 2px; font-size: 12px; color: #767e79; }
.rc-val {
	padding: 5px 12px;
	border-radius: 999px;
	background: #ffffff;
	border: 1px solid rgba(23, 25, 24, 0.1);
	font-size: 15px;
	font-weight: 700;
	color: #171918;
	white-space: nowrap;
}
.rc-val.is-custom { background: #ebf3fe; border-color: rgba(10, 102, 214, 0.22); color: #084da3; }
.rc-note { font-size: 12px; color: #5c6660; line-height: 1.5; }
.rc-controls {
	display: flex;
	align-items: center;
	justify-content: space-between;
	flex-wrap: wrap;
	gap: 10px;
	padding-top: 10px;
	border-top: 1px solid rgba(23, 25, 24, 0.06);
}
.rc-stepper { display: flex; align-items: center; gap: 10px; }
.rc-step-btn {
	width: 30px;
	height: 30px;
	border-radius: 50%;
	background: #ffffff;
	border: 1px solid rgba(23, 25, 24, 0.14);
	display: flex;
	align-items: center;
	justify-content: center;
	font-size: 16px;
	font-weight: 700;
	cursor: pointer;
}
.rc-step-btn.is-disabled { opacity: 0.35; pointer-events: none; }
.rc-range { font-size: 11px; color: #767e79; }
.rc-presets { display: flex; gap: 6px; flex-wrap: wrap; }
.rc-preset {
	padding: 4px 10px;
	border-radius: 999px;
	background: #f1f5f9;
	font-size: 12px;
	font-weight: 600;
	color: #434a46;
	cursor: pointer;
}
.rc-preset.is-active { background: #171918; color: #ffffff; }

/* 设置页 */
.settings-grid {
	display: grid;
	grid-template-columns: repeat(2, 1fr);
	gap: 16px;
}
.set-card--wide { grid-column: 1 / -1; }
.set-kv-list {
	margin-top: 16px;
	display: flex;
	flex-direction: column;
}
.set-kv {
	display: flex;
	align-items: center;
	justify-content: space-between;
	padding: 12px 0;
	border-bottom: 1px solid rgba(23, 25, 24, 0.06);
}
.set-kv:last-child { border-bottom: none; }
.set-k { font-size: 13px; color: #767e79; }
.set-v { font-size: 13px; font-weight: 600; color: #171918; }
.set-form { margin-top: 16px; display: flex; flex-direction: column; gap: 14px; }
.set-field { display: flex; flex-direction: column; gap: 6px; }
.set-label { font-size: 12px; font-weight: 600; color: #5c6660; }
.set-input {
	height: 40px;
	padding: 0 14px;
	border-radius: 10px;
	background: #f8fafc;
	border: 1px solid rgba(23, 25, 24, 0.1);
	font-size: 14px;
	color: #171918;
	box-sizing: border-box;
}
.set-actions { margin-top: 18px; display: flex; justify-content: flex-end; }
.diag-grid {
	margin-top: 16px;
	display: grid;
	grid-template-columns: repeat(4, 1fr);
	gap: 12px;
}
.diag-box {
	padding: 14px 16px;
	border-radius: 12px;
	background: #f8fafc;
	border: 1px solid rgba(23, 25, 24, 0.06);
	display: flex;
	flex-direction: column;
	gap: 4px;
}
.diag-k { font-size: 12px; color: #767e79; }
.diag-v { font-size: 16px; font-weight: 700; color: #171918; }
.text-pine { color: #256f4a; }
.text-amber { color: #a35404; }

/* ==================== 响应式折叠（< 960px 平板/窄屏） ==================== */
@media (max-width: 1080px) {
	.kpi-grid { grid-template-columns: repeat(2, 1fr); }
	.board-grid { grid-template-columns: 1fr; }
	.split-grid,
	.charts-2col,
	.rules-grid,
	.settings-grid,
	.login-grid { grid-template-columns: 1fr; }
	.diag-grid { grid-template-columns: repeat(2, 1fr); }
}
@media (max-width: 860px) {
	.sidebar { display: none; }
	.mobile-nav-strip { display: flex; }
	.topbar { padding: 0 16px; }
	.main-body { padding: 18px 16px 36px; }
	.gate-canvas { padding: 20px 16px 32px; }
	.bind-steps-row { grid-template-columns: 1fr; }
	.topology-strip { flex-direction: column; }
	.topo-line { width: 2px; height: 14px; }
	.dt-row { grid-template-columns: 1.2fr 0.7fr 1fr 0.8fr; }
	.dt-c5 { display: none; }
}
</style>
