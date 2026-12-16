<template>
	<view
		class="help-tip"
		:class="[
			alignClass,
			{ 'is-open': open, 'is-dismissed': hoverDismissed }
		]"
		:hover-stop-propagation="true"
		role="button"
		tabindex="0"
		:aria-label="ariaLabel"
		:aria-expanded="open"
		@touchstart.stop="onTouchStart"
		@mouseenter="onMouseEnter"
		@mouseleave="onMouseLeave"
		@longpress.stop="onLongPress"
		@click.stop="onTap"
	>
		<view class="help-dot">
			<text class="help-glyph">?</text>
		</view>
		<view class="help-bubble-wrap">
			<view class="help-popover" :style="popoverStyle">
				<text class="help-popover-text">{{ text }}</text>
			</view>
			<view class="help-arrow"></view>
		</view>
	</view>
</template>

<script>
export default {
	name: 'help-tip',
	props: {
		text: { type: String, required: true },
		open: { type: Boolean, default: false },
		align: { type: String, default: 'center' }, // 'center' | 'left-safe' | 'right-safe'
		width: { type: Number, default: 460 },
		ariaLabel: { type: String, default: '查看说明' }
	},
	emits: ['update:open'],
	data() {
		return {
			hoverDismissed: false,
			_longPressed: false
		}
	},
	computed: {
		alignClass() {
			return 'align-' + this.align
		},
		popoverStyle() {
			const w = Number(this.width || 460)
			if (this.align === 'left-safe') {
				return { width: w + 'rpx', left: '-120rpx' }
			}
			if (this.align === 'right-safe') {
				return { width: w + 'rpx', right: '-40rpx' }
			}
			return { width: w + 'rpx', left: '50%', marginLeft: '-' + Math.round(w / 2) + 'rpx' }
		}
	},
	watch: {
		open(val) {
			if (!val) {
				this.triggerTempHoverDismiss()
			}
		}
	},
	beforeUnmount() {
		clearTimeout(this._dismissResetTimer)
	},
	methods: {
		triggerTempHoverDismiss() {
			this.hoverDismissed = true
			clearTimeout(this._dismissResetTimer)
			this._dismissResetTimer = setTimeout(() => {
				this.hoverDismissed = false
			}, 1200)
		},
		onTouchStart() {
			this._longPressed = false
			this.hoverDismissed = false
		},
		onMouseEnter() {
			clearTimeout(this._dismissResetTimer)
			this.hoverDismissed = false
		},
		onMouseLeave() {
			clearTimeout(this._dismissResetTimer)
			this.hoverDismissed = false
		},
		onLongPress() {
			this._longPressed = true
			clearTimeout(this._dismissResetTimer)
			this.hoverDismissed = false
			this.$emit('update:open', true)
		},
		onTap() {
			if (this._longPressed) {
				this._longPressed = false
				return
			}
			const next = !this.open
			if (next) {
				clearTimeout(this._dismissResetTimer)
				this.hoverDismissed = false
			} else {
				this.triggerTempHoverDismiss()
			}
			this.$emit('update:open', next)
		}
	}
}
</script>

<style scoped>
.help-tip {
	position: relative;
	display: inline-flex;
	align-items: center;
	justify-content: center;
	width: 38rpx;
	height: 36rpx;
	margin: 0;
	flex-shrink: 0;
	z-index: 30;
}

.help-dot {
	width: 26rpx;
	height: 26rpx;
	box-sizing: border-box;
	border: 1.5rpx solid #9aa29d;
	border-radius: 50%;
	display: flex;
	align-items: center;
	justify-content: center;
	background: rgba(255, 255, 255, 0.72);
	transform: translateY(-1rpx);
}

.help-glyph {
	font-size: 18rpx;
	font-weight: 700;
	color: #6b736e;
	line-height: 1;
	display: block;
}

.help-bubble-wrap {
	position: absolute;
	left: 50%;
	bottom: calc(100% + 6rpx);
	width: 0;
	height: 0;
	overflow: visible;
	pointer-events: none;
	opacity: 0;
	transform: translateY(8rpx) scale(0.96);
	transition: opacity 160ms ease 0ms, transform 160ms ease 0ms;
	z-index: 120;
}

.help-popover {
	position: absolute;
	bottom: 9rpx;
	box-sizing: border-box;
	padding: 16rpx 20rpx;
	border-radius: 16rpx;
	background: rgba(82, 88, 85, 0.95);
	box-shadow: 0 12rpx 28rpx rgba(18, 22, 20, 0.18);
	backdrop-filter: blur(12px);
	-webkit-backdrop-filter: blur(12px);
}

.help-popover-text {
	display: block;
	font-size: 21rpx;
	font-weight: 500;
	color: #ffffff;
	line-height: 1.5;
	text-align: left;
	white-space: normal;
	word-break: break-word;
}

.help-arrow {
	position: absolute;
	left: -9rpx;
	bottom: 0;
	width: 0;
	height: 0;
	border-left: 9rpx solid transparent;
	border-right: 9rpx solid transparent;
	border-top: 9rpx solid rgba(82, 88, 85, 0.95);
}

.help-tip.is-open .help-bubble-wrap,
.help-tip:not(.is-open):not(.is-dismissed):hover .help-bubble-wrap {
	opacity: 1;
	transform: translateY(0) scale(1);
}

.help-tip:not(.is-open):not(.is-dismissed):hover .help-bubble-wrap {
	transition-delay: 280ms;
}

.help-tip.is-open .help-bubble-wrap {
	transition-delay: 0ms;
}

/* #ifdef H5 */
.help-tip {
	cursor: pointer;
}
/* #endif */
</style>
