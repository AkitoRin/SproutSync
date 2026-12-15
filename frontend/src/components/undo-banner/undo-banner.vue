<template>
	<view v-if="visible" class="undo-wrap" :style="{ top: topOffset }">
		<view class="undo-pill" :key="bannerKey">
			<view class="undo-main">
				<view class="undo-dot"></view>
				<text class="undo-text">{{ message }}</text>
				<view class="undo-actions">
					<text class="undo-btn undo-btn--confirm" @click="$emit('confirm')">确认</text>
					<text class="undo-btn undo-btn--revert" @click="$emit('undo')">撤销</text>
				</view>
			</view>
			<view class="undo-track">
				<view
					class="undo-bar"
					:style="{ animationDuration: durationMs + 'ms' }"
				></view>
			</view>
		</view>
	</view>
</template>

<script>
export default {
	name: 'undo-banner',
	props: {
		visible: { type: Boolean, default: false },
		message: { type: String, default: '更改成功' },
		durationMs: { type: Number, default: 5000 },
		bannerKey: { type: Number, default: 0 }
	},
	data() {
		return {
			statusBarHeight: 24
		}
	},
	computed: {
		topOffset() {
			// #ifdef MP-WEIXIN
			return (this.statusBarHeight + 10) + 'px'
			// #endif
			// #ifdef H5
			return '74px'
			// #endif
			return 'calc(18rpx + env(safe-area-inset-top))'
		}
	},
	mounted() {
		try {
			const info = typeof uni.getWindowInfo === 'function'
				? uni.getWindowInfo()
				: uni.getSystemInfoSync()
			if (info && info.statusBarHeight) {
				this.statusBarHeight = info.statusBarHeight
			}
		} catch (e) {}
	}
}
</script>

<style scoped>
.undo-wrap {
	position: fixed;
	left: 28rpx;
	right: 28rpx;
	z-index: 220;
	display: flex;
	justify-content: center;
	pointer-events: none;
}

.undo-pill {
	pointer-events: auto;
	width: 100%;
	max-width: 680rpx;
	border-radius: 26rpx;
	overflow: hidden;
	background: rgba(24, 27, 25, 0.94);
	backdrop-filter: blur(20px) saturate(160%);
	-webkit-backdrop-filter: blur(20px) saturate(160%);
	border: 1rpx solid rgba(255, 255, 255, 0.14);
	box-shadow: 0 18rpx 42rpx rgba(14, 18, 16, 0.28);
	animation: undo-drop 260ms cubic-bezier(0.22, 1, 0.36, 1) forwards;
}

@keyframes undo-drop {
	0% { transform: translateY(-24rpx) scale(0.96); opacity: 0; }
	100% { transform: translateY(0) scale(1); opacity: 1; }
}

.undo-main {
	display: flex;
	align-items: center;
	gap: 14rpx;
	padding: 22rpx 24rpx 18rpx;
}

.undo-dot {
	width: 14rpx;
	height: 14rpx;
	border-radius: 50%;
	background: #4ade80;
	flex-shrink: 0;
}

.undo-text {
	flex: 1;
	font-size: 25rpx;
	font-weight: 600;
	color: #ffffff;
	line-height: 1.35;
}

.undo-actions {
	display: flex;
	align-items: center;
	gap: 10rpx;
	flex-shrink: 0;
}

.undo-btn {
	font-size: 23rpx;
	font-weight: 600;
	padding: 8rpx 18rpx;
	border-radius: 999rpx;
}

.undo-btn--confirm {
	color: rgba(255, 255, 255, 0.78);
	background: rgba(255, 255, 255, 0.1);
}

.undo-btn--revert {
	color: #171918;
	background: #fbbf24;
}

.undo-track {
	width: 100%;
	height: 6rpx;
	background: rgba(255, 255, 255, 0.12);
}

.undo-bar {
	width: 100%;
	height: 100%;
	background: linear-gradient(90deg, #4ade80 0%, #fbbf24 100%);
	transform-origin: left center;
	animation-name: undo-drain;
	animation-timing-function: linear;
	animation-fill-mode: forwards;
}

@keyframes undo-drain {
	0% { transform: scaleX(1); }
	100% { transform: scaleX(0); }
}

/* #ifdef H5 */
@media (min-width: 768px) {
	.undo-wrap {
		left: 24px;
		right: 24px;
	}
	@media (min-width: 861px) {
		.undo-wrap {
			left: 272px;
		}
	}
	.undo-pill {
		max-width: 460px;
		border-radius: 14px;
		border-width: 1px;
		box-shadow: 0 12px 32px rgba(14, 18, 16, 0.24);
	}
	.undo-main {
		gap: 10px;
		padding: 12px 14px 10px;
	}
	.undo-dot {
		width: 8px;
		height: 8px;
	}
	.undo-text {
		font-size: 13px;
	}
	.undo-actions {
		gap: 8px;
	}
	.undo-btn {
		font-size: 12px;
		padding: 5px 12px;
		cursor: pointer;
	}
	.undo-track {
		height: 3px;
	}
}
/* #endif */
</style>
