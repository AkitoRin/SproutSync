<template>
	<view class="dock-shell">
		<view class="dock-glass">
			<!-- 液态玻璃流光扫光层 -->
			<view class="dock-prism-sheen"></view>

			<!-- 左：记录（图三同款螺旋笔记本图标） -->
			<view
				class="dock-item"
				:class="{ active: active === 'diary' }"
				hover-class="dock-tap"
				@click="go('diary', '/pages/detail/detail')"
			>
				<view v-if="active === 'diary'" class="dock-active-pill"></view>
				<view class="dock-ico">
					<ui-icon
						name="notebook"
						:size="38"
						:color="active === 'diary' ? '#171918' : '#7a848e'"
						:stroke-width="active === 'diary' ? 2.05 : 1.75"
					/>
				</view>
				<text class="dock-label">记录</text>
			</view>

			<!-- 中：透明液态水晶浮球（未选中柔和冷灰，选中变翠绿并可爱抖动） -->
			<view
				class="dock-center-wrap"
				:class="{ active: active === 'home' }"
				hover-class="dock-center-tap"
				@click="go('home', '/pages/index/index')"
			>
				<view class="dock-crystal" :class="{ 'is-wiggling': wiggling && !reduceMotion }">
					<view class="crystal-specular"></view>
					<view class="crystal-bottom-glow"></view>
					<view class="crystal-content">
						<view class="sprout-stage" :class="{ 'is-wiggling': wiggling && !reduceMotion }">
							<ui-icon :name="active === 'home' ? 'sprout-color' : 'sprout-gray'" :size="54" />
						</view>
						<text class="dock-center-label">{{ plantName || '沐芽' }}</text>
					</view>
				</view>
			</view>

			<!-- 右：我的（图三同款简洁线框人形图标） -->
			<view
				class="dock-item"
				:class="{ active: active === 'mine' }"
				hover-class="dock-tap"
				@click="go('mine', '/pages/settings/settings')"
			>
				<view v-if="active === 'mine'" class="dock-active-pill"></view>
				<view class="dock-ico">
					<ui-icon
						name="user"
						:size="38"
						:color="active === 'mine' ? '#171918' : '#7a848e'"
						:stroke-width="active === 'mine' ? 2.05 : 1.75"
					/>
				</view>
				<text class="dock-label">我的</text>
			</view>
		</view>
	</view>
</template>

<script>
import UiIcon from '@/components/ui-icon/ui-icon.vue'

export default {
	name: 'floating-dock',
	components: { UiIcon },
	props: {
		active: { type: String, default: 'home' },
		plantName: { type: String, default: '沐芽' },
		animateKey: { type: Number, default: 0 },
		reduceMotion: { type: Boolean, default: false }
	},
	data() {
		return {
			wiggling: false
		}
	},
	watch: {
		active(val) {
			if (val === 'home') {
				this.triggerWiggle()
			}
		},
		animateKey() {
			if (this.active === 'home') {
				this.triggerWiggle()
			}
		}
	},
	mounted() {
		if (this.active === 'home') {
			this.triggerWiggle()
		}
	},
	beforeUnmount() {
		this.clearWiggleTimers()
	},
	methods: {
		clearWiggleTimers() {
			if (this._wiggleStartTimer) {
				clearTimeout(this._wiggleStartTimer)
				this._wiggleStartTimer = null
			}
			if (this._wiggleEndTimer) {
				clearTimeout(this._wiggleEndTimer)
				this._wiggleEndTimer = null
			}
		},
		triggerWiggle() {
			if (this.reduceMotion) return
			this.clearWiggleTimers()
			this.wiggling = false
			this._wiggleStartTimer = setTimeout(() => {
				this.wiggling = true
				this._wiggleEndTimer = setTimeout(() => {
					this.wiggling = false
				}, 720)
			}, 24)
		},
		go(key, url) {
			if (key === this.active) {
				if (key === 'home') this.triggerWiggle()
				return
			}
			uni.switchTab({ url })
		}
	}
}
</script>

<style scoped>
.dock-shell {
	position: fixed;
	left: 0;
	right: 0;
	bottom: 0;
	z-index: 60;
	padding: 0 38rpx calc(24rpx + env(safe-area-inset-bottom));
	pointer-events: none;
	display: flex;
	justify-content: center;
}

/* 苹果 iOS 26 风格 Liquid Glass 液态透明流光玻璃胶囊 */
.dock-glass {
	pointer-events: auto;
	width: 100%;
	max-width: 632rpx;
	height: 112rpx;
	border-radius: 999rpx;
	position: relative;
	display: flex;
	align-items: center;
	justify-content: space-around;
	padding: 0 18rpx;
	box-sizing: border-box;
	background: linear-gradient(
		160deg,
		rgba(255, 255, 255, 0.84) 0%,
		rgba(252, 252, 251, 0.72) 50%,
		rgba(255, 255, 255, 0.82) 100%
	);
	backdrop-filter: blur(24px) saturate(125%);
	-webkit-backdrop-filter: blur(24px) saturate(125%);
	border: 1.5rpx solid rgba(255, 255, 255, 0.92);
	box-shadow:
		0 20rpx 46rpx rgba(18, 22, 20, 0.1),
		0 3rpx 10rpx rgba(18, 22, 20, 0.045),
		inset 0 2rpx 3rpx rgba(255, 255, 255, 0.98),
		inset 0 -2rpx 6rpx rgba(255, 255, 255, 0.42);
}

/* 棱镜流光掠过层（纯银白玻璃光泽，不偏色） */
.dock-prism-sheen {
	position: absolute;
	top: 0;
	right: 0;
	bottom: 0;
	left: 0;
	border-radius: 999rpx;
	overflow: hidden;
	pointer-events: none;
	background: linear-gradient(
		112deg,
		rgba(255, 255, 255, 0) 18%,
		rgba(255, 255, 255, 0.5) 48%,
		rgba(255, 255, 255, 0) 78%
	);
	background-size: 240% 100%;
	animation: liquid-sheen 6.5s ease-in-out infinite;
}
@keyframes liquid-sheen {
	0%, 100% { background-position: 120% 0%; opacity: 0.72; }
	50% { background-position: -30% 0%; opacity: 1; }
}

.dock-item {
	flex: 1;
	height: 88rpx;
	display: flex;
	flex-direction: column;
	align-items: center;
	justify-content: center;
	gap: 4rpx;
	position: relative;
	z-index: 2;
	transition: transform 200ms cubic-bezier(0.34, 1.56, 0.64, 1);
}
.dock-tap { transform: scale(0.92); }
.dock-active-pill {
	position: absolute;
	top: 6rpx;
	bottom: 6rpx;
	left: 12rpx;
	right: 12rpx;
	border-radius: 999rpx;
	background: rgba(255, 255, 255, 0.9);
	border: 1rpx solid rgba(255, 255, 255, 0.96);
	box-shadow: 0 4rpx 14rpx rgba(20, 22, 20, 0.065);
	z-index: -1;
}
.dock-ico {
	display: flex;
	align-items: center;
	justify-content: center;
	height: 42rpx;
}
.dock-label {
	font-size: 21rpx;
	font-weight: 500;
	color: #6b747d;
	letter-spacing: 0.5rpx;
}
.dock-item.active .dock-label {
	color: var(--ink);
	font-weight: 700;
}

/* 中央 C 位：图三同款全透明液态水晶圆球，内嵌绿色嫩芽与绿色「沐芽」 */
.dock-center-wrap {
	flex: 1.18;
	height: 100%;
	display: flex;
	align-items: center;
	justify-content: center;
	position: relative;
	z-index: 4;
	transition: transform 240ms cubic-bezier(0.34, 1.56, 0.64, 1);
}
.dock-center-tap { transform: scale(0.94); }

.dock-crystal {
	position: relative;
	width: 136rpx;
	height: 136rpx;
	margin-top: -12rpx;
	border-radius: 50%;
	display: flex;
	align-items: center;
	justify-content: center;
	overflow: hidden;
	background: radial-gradient(
		circle at 32% 24%,
		rgba(255, 255, 255, 0.88) 0%,
		rgba(246, 248, 250, 0.56) 56%,
		rgba(235, 239, 244, 0.64) 100%
	);
	backdrop-filter: blur(26px) saturate(190%);
	-webkit-backdrop-filter: blur(26px) saturate(190%);
	border: 2rpx solid rgba(255, 255, 255, 0.92);
	box-shadow:
		0 12rpx 28rpx rgba(22, 28, 34, 0.11),
		0 2rpx 8rpx rgba(22, 28, 34, 0.05),
		inset 0 4rpx 8rpx rgba(255, 255, 255, 0.96),
		inset 0 -4rpx 10rpx rgba(130, 142, 156, 0.1);
	transform: scale(0.98);
	transition: transform 280ms cubic-bezier(0.34, 1.56, 0.64, 1), box-shadow 280ms ease, background 280ms ease;
}

.dock-center-wrap.active .dock-crystal {
	background: radial-gradient(
		circle at 32% 24%,
		rgba(255, 255, 255, 0.9) 0%,
		rgba(245, 251, 248, 0.58) 55%,
		rgba(229, 245, 236, 0.7) 100%
	);
	backdrop-filter: blur(26px) saturate(215%);
	-webkit-backdrop-filter: blur(26px) saturate(215%);
	border-color: rgba(255, 255, 255, 0.96);
	box-shadow:
		0 18rpx 38rpx rgba(36, 150, 84, 0.2),
		0 4rpx 12rpx rgba(20, 42, 30, 0.08),
		inset 0 4rpx 8rpx rgba(255, 255, 255, 0.98),
		inset 0 -6rpx 14rpx rgba(54, 192, 108, 0.2);
	transform: translateY(-2rpx) scale(1.03);
}

.dock-center-wrap.active .dock-crystal.is-wiggling {
	animation: crystal-pop 540ms cubic-bezier(0.34, 1.56, 0.64, 1);
}

@keyframes crystal-pop {
	0% { transform: translateY(0) scale(0.94); }
	40% { transform: translateY(-4rpx) scale(1.07); }
	72% { transform: translateY(-1rpx) scale(1.01); }
	100% { transform: translateY(-2rpx) scale(1.03); }
}

/* 顶部月牙镜面折射高光 */
.crystal-specular {
	position: absolute;
	top: 10rpx;
	left: 22rpx;
	right: 22rpx;
	height: 36rpx;
	border-radius: 50%;
	background: linear-gradient(180deg, rgba(255, 255, 255, 0.78) 0%, rgba(255, 255, 255, 0) 100%);
	pointer-events: none;
}

.crystal-bottom-glow {
	position: absolute;
	bottom: 8rpx;
	left: 28rpx;
	right: 28rpx;
	height: 22rpx;
	border-radius: 50%;
	background: radial-gradient(ellipse at center, rgba(64, 196, 114, 0.24) 0%, rgba(64, 196, 114, 0) 75%);
	pointer-events: none;
	opacity: 0;
	transition: opacity 280ms ease;
}

.dock-center-wrap.active .crystal-bottom-glow {
	opacity: 1;
}

.crystal-content {
	position: relative;
	z-index: 2;
	display: flex;
	flex-direction: column;
	align-items: center;
	justify-content: center;
	gap: 2rpx;
}

.sprout-stage {
	display: flex;
	align-items: center;
	justify-content: center;
	transform-origin: 50% 88%;
}

.sprout-stage.is-wiggling {
	animation: sprout-wiggle 680ms cubic-bezier(0.22, 1, 0.36, 1);
}

@keyframes sprout-wiggle {
	0% { transform: scale(0.84) rotate(0deg); }
	20% { transform: scale(1.15, 1.1) rotate(-13deg); }
	42% { transform: scale(1.05, 1.1) rotate(11deg); }
	62% { transform: scale(1.03, 0.98) rotate(-7deg); }
	80% { transform: scale(1.01, 1.02) rotate(4deg); }
	100% { transform: scale(1) rotate(0deg); }
}

.dock-center-label {
	font-size: 22rpx;
	font-weight: 500;
	color: #7a848e;
	letter-spacing: 0.8rpx;
	line-height: 1.1;
	transition: color 240ms ease;
}

.dock-center-wrap.active .dock-center-label {
	font-weight: 700;
	color: #249b54;
}
</style>
