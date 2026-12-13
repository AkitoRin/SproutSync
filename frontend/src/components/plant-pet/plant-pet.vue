<template>
	<view class="pet-wrap" :class="{ 'is-lit': lightOn, 'is-maint': stateKey === 'maint' }">
		<!-- 温柔对话气泡（始终浮于光束之上） -->
		<view v-if="bubbleText" class="bubble" :class="{ 'bubble-pop': anim === 'pat' || anim === 'water' }">
			<text class="bubble-text">{{ bubbleText }}</text>
		</view>

		<!-- 整盆舞台：光束、水滴、微光粒子与三层手绘插画统一对齐 -->
		<view class="pet-stage-box">
			<!-- 补光开启时的柔和暖金色光束（从气泡下方干净洒下） -->
			<view v-if="lightOn" class="lamp-halo"></view>
			<view v-if="lightOn" class="lamp-beam"></view>

			<!-- 浇水水滴与涟漪 -->
			<template v-if="anim === 'water'">
				<view class="drop drop-1"></view>
				<view class="drop drop-2"></view>
				<view class="drop drop-3"></view>
				<view class="water-ripple ripple-1"></view>
				<view class="water-ripple ripple-2"></view>
			</template>

			<!-- 摸头微光粒子 -->
			<template v-if="anim === 'pat'">
				<view class="spark spark-1">✦</view>
				<view class="spark spark-2">✦</view>
				<view class="spark spark-3">♡</view>
			</template>

			<view
				:class="petClass"
				hover-class="pet-hover"
				@click="onTap"
				@longpress="onLongPress"
			>
				<view class="pet-pedestal"></view>
				<view class="pet-shadow"></view>

				<view class="stage">
					<image class="layer" src="/static/pet/pot-240.svg" mode="aspectFit" />
					<image class="layer layer-plant" :src="plantSrc" mode="aspectFit" />
					<view class="eyes-wrap">
						<image class="layer-eyes" src="/static/pet/eyes-240.svg" mode="aspectFit" />
					</view>
				</view>

				<!-- 状态微点缀 -->
				<template v-if="stateKey === 'sleeping'">
					<view class="fx-zzz">z</view>
					<view class="fx-zzz fx-zzz2">z</view>
				</template>
				<view v-if="stateKey === 'thirsty'" class="fx-badge fx-badge--sky">
					<ui-icon name="drop" :size="24" color="#3498d8" />
				</view>
				<view v-if="stateKey === 'maint'" class="fx-badge fx-badge--amber">
					<ui-icon name="shield" :size="24" color="#d9822b" />
				</view>
			</view>
		</view>
	</view>
</template>

<script>
import UiIcon from '@/components/ui-icon/ui-icon.vue'

const STAGE_SRC = {
	sprout: '/static/pet/plant-seedling.svg',
	grow: '/static/pet/plant-growing.svg',
	mature: '/static/pet/plant-mature.svg'
}

export default {
	name: 'plant-pet',
	components: { UiIcon },
	props: {
		stateKey: { type: String, default: 'happy' },
		stage: { type: String, default: 'grow' },
		bubbleText: { type: String, default: '' },
		anim: { type: String, default: 'none' },
		tilt: { type: Boolean, default: false },
		lightOn: { type: Boolean, default: false },
		reduceMotion: { type: Boolean, default: false }
	},
	computed: {
		plantSrc() {
			return STAGE_SRC[this.stage] || STAGE_SRC.grow
		},
		petClass() {
			return [
				'pet',
				'stage-' + this.stage,
				{ 'is-tilt': this.tilt },
				{ 'is-pat': this.anim === 'pat' },
				{ 'is-water': this.anim === 'water' },
				{ 'no-motion': this.reduceMotion },
				{ 'is-sleeping': this.stateKey === 'sleeping' }
			]
		}
	},
	methods: {
		onTap() {
			if (this.tilt) {
				this.$emit('straighten')
				return
			}
			this.$emit('pettap')
		},
		onLongPress() {
			this.$emit('longpress')
		}
	}
}
</script>

<style scoped>
.pet-wrap {
	position: relative;
	width: 100%;
	display: flex;
	flex-direction: column;
	align-items: center;
	justify-content: center;
	padding-top: 8rpx;
}

.pet-stage-box {
	position: relative;
	width: 100%;
	display: flex;
	justify-content: center;
	margin-top: -36rpx;
}

/* 补光暖光束（干净起始于植物顶冠上方，不侵入气泡） */
.lamp-beam {
	position: absolute;
	top: 52rpx;
	left: 50%;
	transform: translateX(-50%);
	width: 340rpx;
	height: 356rpx;
	background: linear-gradient(180deg, rgba(255, 224, 140, 0.44) 0%, rgba(255, 232, 165, 0.16) 60%, rgba(255, 232, 165, 0) 100%);
	clip-path: polygon(34% 0%, 66% 0%, 96% 100%, 4% 100%);
	pointer-events: none;
	z-index: 1;
	animation: beam-breathe 4s ease-in-out infinite;
}
.lamp-halo {
	position: absolute;
	top: 46rpx;
	left: 50%;
	transform: translateX(-50%);
	width: 112rpx;
	height: 12rpx;
	border-radius: 999rpx;
	background: linear-gradient(90deg, rgba(255, 214, 110, 0.2), #ffd97a, rgba(255, 214, 110, 0.2));
	box-shadow: 0 0 22rpx rgba(242, 178, 62, 0.65);
	pointer-events: none;
	z-index: 2;
}
@keyframes beam-breathe {
	0%, 100% { opacity: 0.78; }
	50% { opacity: 1; }
}

/* 气泡 */
.bubble {
	position: relative;
	z-index: 12;
	max-width: 560rpx;
	margin-bottom: 6rpx;
	background: rgba(255, 255, 255, 0.88);
	backdrop-filter: blur(18px);
	-webkit-backdrop-filter: blur(18px);
	border: 1rpx solid rgba(255, 255, 255, 0.96);
	border-radius: 30rpx 30rpx 30rpx 10rpx;
	padding: 16rpx 26rpx;
	box-shadow: 0 10rpx 24rpx rgba(22, 58, 39, 0.08), inset 0 2rpx 0 #ffffff;
	transition: transform 240ms cubic-bezier(0.34, 1.56, 0.64, 1);
}
.bubble-pop {
	transform: scale(1.03);
}
.bubble-text {
	font-size: 25rpx;
	color: var(--ink);
	font-weight: 500;
	line-height: 1.45;
}

/* 整盆容器（保持 240:360 比例） */
.pet {
	position: relative;
	z-index: 6;
	width: 268rpx;
	height: 402rpx;
	transform-origin: 50% 92%;
	transition: transform 320ms cubic-bezier(0.34, 1.56, 0.64, 1);
	--eye-y: 0rpx;
}
.pet.stage-sprout { --eye-y: 35rpx; }
.pet.stage-mature { --eye-y: -34rpx; }
.pet-hover { opacity: 0.96; }

/* 玻璃托盘柔光底座 */
.pet-pedestal {
	position: absolute;
	bottom: -6rpx;
	left: 50%;
	transform: translateX(-50%);
	width: 310rpx;
	height: 46rpx;
	border-radius: 50%;
	background: radial-gradient(ellipse at center, rgba(31, 157, 98, 0.14) 0%, rgba(31, 157, 98, 0.03) 65%, rgba(31, 157, 98, 0) 100%);
	z-index: 0;
}

.stage,
.layer,
.eyes-wrap,
.layer-eyes {
	position: absolute;
	left: 0;
	top: 0;
	width: 100%;
	height: 100%;
}

.layer-plant {
	transform-origin: 50% 81.7%;
	animation: breathe 4.8s ease-in-out infinite;
}
.eyes-wrap {
	transform-origin: 50% 53.9%;
	transform: translateY(var(--eye-y));
}
.layer-eyes {
	transform-origin: 50% 53.9%;
	animation: bob-eyes 4.8s ease-in-out infinite;
}

@keyframes breathe {
	0%, 100% { transform: scaleY(1); }
	50% { transform: scaleY(1.015); }
}
@keyframes bob-eyes {
	0%, 100% { transform: translateY(0); }
	50% { transform: translateY(-1.5rpx); }
}

/* 摸头弹性压扁 */
.pet.is-pat .layer-plant {
	animation: pat-plant 560ms cubic-bezier(0.34, 1.56, 0.64, 1) both;
}
.pet.is-pat .layer-eyes {
	animation: pat-eyes 620ms cubic-bezier(0.34, 1.6, 0.62, 1) both 50ms;
}
@keyframes pat-plant {
	0% { transform: scaleY(1) scaleX(1); }
	30% { transform: scaleY(0.93) scaleX(1.055); }
	64% { transform: scaleY(1.028) scaleX(0.988); }
	100% { transform: scaleY(1) scaleX(1); }
}
@keyframes pat-eyes {
	0% { transform: scaleY(1); }
	40% { transform: scaleY(0.82); }
	100% { transform: scaleY(1); }
}

/* 浇水轻晃欢喜 */
.pet.is-water .layer-plant {
	animation: water-wiggle 760ms ease-in-out infinite;
}
@keyframes water-wiggle {
	0%, 100% { transform: rotate(0deg) scaleY(1); }
	25% { transform: rotate(-2.4deg) scaleY(1.02); }
	75% { transform: rotate(2.4deg) scaleY(1.02); }
}

/* 休眠半闭眼 */
.pet.is-sleeping .layer-eyes {
	animation: sleep-eyes 3.4s ease-in-out infinite;
}
@keyframes sleep-eyes {
	0%, 100% { transform: scaleY(0.42); }
	50% { transform: scaleY(0.32); }
}

/* 倾倒 */
.pet.is-tilt { animation: tilt 700ms cubic-bezier(0.34, 1.56, 0.64, 1) forwards; }
.pet.is-tilt .layer-plant,
.pet.is-tilt .layer-eyes { animation: none; }
.pet.is-tilt .pet-shadow { animation: tilt-shadow 700ms ease forwards; }
@keyframes tilt {
	0% { transform: rotate(0deg); }
	55% { transform: rotate(22deg); }
	75% { transform: rotate(15deg); }
	100% { transform: rotate(18deg); }
}
@keyframes tilt-shadow {
	0%, 100% { transform: translateX(-50%) scale(1); }
	50% { transform: translateX(-30%) scale(1.15); }
}

/* 无障碍降级 */
.pet.no-motion,
.pet.no-motion .layer,
.pet.no-motion .layer-eyes,
.pet.no-motion .pet-shadow,
.pet.is-tilt.no-motion {
	animation: none !important;
	transition: none !important;
}
.pet.no-motion .eyes-wrap { transform: translateY(var(--eye-y)) !important; }
.pet.no-motion .layer-eyes { transform: none !important; }

.pet-shadow {
	position: absolute;
	bottom: 4rpx;
	left: 50%;
	transform: translateX(-50%);
	width: 220rpx;
	height: 22rpx;
	border-radius: 50%;
	background: rgba(34, 68, 48, 0.12);
	z-index: 1;
	animation: shadow-breathe 4.8s ease-in-out infinite;
}
@keyframes shadow-breathe {
	0%, 100% { transform: translateX(-50%) scale(1); opacity: 0.12; }
	50% { transform: translateX(-50%) scale(0.94); opacity: 0.17; }
}

/* 状态轻徽章 */
.fx-badge {
	position: absolute;
	right: 30rpx;
	top: 102rpx;
	width: 48rpx;
	height: 48rpx;
	border-radius: 50%;
	display: flex;
	align-items: center;
	justify-content: center;
	background: rgba(255, 255, 255, 0.9);
	box-shadow: 0 6rpx 16rpx rgba(22, 58, 39, 0.12);
	z-index: 20;
	animation: badge-bob 2.4s ease-in-out infinite;
}
.fx-badge--sky { border: 1rpx solid rgba(52, 152, 216, 0.28); }
.fx-badge--amber { border: 1rpx solid rgba(217, 130, 43, 0.3); }
@keyframes badge-bob {
	0%, 100% { transform: translateY(0); }
	50% { transform: translateY(-8rpx); }
}

.fx-zzz {
	position: absolute;
	right: 52rpx;
	top: 72rpx;
	font-size: 28rpx;
	font-weight: 600;
	color: var(--muted);
	animation: zzz-float 3s ease-in-out infinite;
	z-index: 20;
}
.fx-zzz2 {
	right: 34rpx;
	top: 46rpx;
	font-size: 20rpx;
	animation-delay: 0.8s;
}
@keyframes zzz-float {
	0%, 100% { transform: translateY(0); opacity: 0.35; }
	50% { transform: translateY(-10rpx); opacity: 0.9; }
}

/* 摸头微光粒子 */
.spark {
	position: absolute;
	z-index: 25;
	pointer-events: none;
	font-size: 24rpx;
	color: var(--jade);
	animation: spark-rise 680ms ease-out forwards;
}
.spark-1 { top: 150rpx; left: 210rpx; color: var(--amber); }
.spark-2 { top: 130rpx; right: 200rpx; color: var(--jade-bright); animation-delay: 80ms; }
.spark-3 { top: 175rpx; right: 245rpx; color: var(--peach); animation-delay: 140ms; font-size: 22rpx; }
@keyframes spark-rise {
	0% { transform: translateY(16rpx) scale(0.5); opacity: 0; }
	35% { opacity: 1; }
	100% { transform: translateY(-44rpx) scale(1.1); opacity: 0; }
}

/* 浇水水滴与盆口水波涟漪 */
.drop {
	position: absolute;
	top: 66rpx;
	width: 16rpx;
	height: 24rpx;
	border-radius: 50% 50% 50% 50% / 60% 60% 40% 40%;
	background: linear-gradient(180deg, #8bd3f5, #3498d8);
	box-shadow: 0 4rpx 10rpx rgba(52, 152, 216, 0.35);
	z-index: 30;
	animation: droplet 820ms ease-in infinite;
}
.drop-1 { left: calc(50% - 42rpx); }
.drop-2 { left: calc(50% - 6rpx); animation-delay: 180ms; }
.drop-3 { left: calc(50% + 32rpx); animation-delay: 360ms; }
@keyframes droplet {
	0% { transform: translateY(-20rpx) scale(0.6); opacity: 0; }
	25% { opacity: 1; }
	100% { transform: translateY(200rpx) scale(1); opacity: 0; }
}

.water-ripple {
	position: absolute;
	bottom: 92rpx;
	left: 50%;
	transform: translateX(-50%);
	width: 140rpx;
	height: 24rpx;
	border-radius: 50%;
	border: 2rpx solid rgba(52, 152, 216, 0.55);
	z-index: 25;
	pointer-events: none;
	animation: ripple-out 1.1s ease-out infinite;
}
.ripple-2 { animation-delay: 480ms; }
@keyframes ripple-out {
	0% { transform: translateX(-50%) scale(0.5); opacity: 0.85; }
	100% { transform: translateX(-50%) scale(1.45); opacity: 0; }
}
</style>
