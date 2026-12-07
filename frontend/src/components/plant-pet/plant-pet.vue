<template>
	<view class="pet-wrap">
		<!-- 浇水水滴 -->
		<template v-if="anim === 'water'">
			<view class="drop drop-1"></view>
			<view class="drop drop-2"></view>
			<view class="drop drop-3"></view>
		</template>

		<!-- 气泡 -->
		<view v-if="bubbleText" class="bubble">{{ bubbleText }}</view>

		<!-- 整盆：倾倒作用于此 -->
		<view
			:class="petClass"
			hover-class="pet-hover"
			@click="onTap"
			@longpress="onLongPress"
		>
			<view class="pet-shadow"></view>

			<!-- 三层：花盆(共用) → 植物(随阶段) → 眼睛(共用 + 竖向偏移)
			     植物 SVG 内包含茎、叶、嘴、腮红；茎就是脸，无独立头部节点 -->
			<view class="stage">
				<image class="layer" src="/static/pet/pot-240.svg" mode="aspectFit" />
				<image class="layer layer-plant" :src="plantSrc" mode="aspectFit" />
				<view class="eyes-wrap">
					<image class="layer-eyes" src="/static/pet/eyes-240.svg" mode="aspectFit" />
				</view>
			</view>

			<!-- 状态点缀 -->
			<template v-if="stateKey === 'sleeping'">
				<view class="fx-zzz">z</view>
				<view class="fx-zzz fx-zzz2">z</view>
			</template>
			<view v-if="stateKey === 'thirsty'" class="fx-sweat">💧</view>
			<view v-if="stateKey === 'maint'" class="fx-maint">!</view>
		</view>
	</view>
</template>

<script>
/**
 * 盆栽虚拟形象 —— 三阶段 SVG 插画
 *
 * 造型规范（务必守住）：
 *   · 角色没有独立头部，茎干本身就是脸和身体
 *   · 茎顶为平顶 + 小圆角（不是半球），茎干上窄下宽、中段微弯
 *   · 眼睛 / 微笑 / 腮红直接画在茎干正面中上区域
 *   · 成长靠茎高、叶片数量与冠幅体现，不靠放大脸部
 *
 * 资源：pot-240.svg（三阶段共用，保证花盆与基线完全一致）
 *       plant-{seedling|growing|mature}.svg（茎 + 叶 + 嘴 + 腮红）
 *       eyes-240.svg（三阶段共用，CSS 竖向偏移适配不同茎高）
 */
const STAGE_SRC = {
	sprout: '/static/pet/plant-seedling.svg',
	grow: '/static/pet/plant-growing.svg',
	mature: '/static/pet/plant-mature.svg'
}

export default {
	name: 'plant-pet',
	props: {
		stateKey: { type: String, default: 'happy' },
		stage: { type: String, default: 'grow' }, // sprout | grow | mature
		bubbleText: { type: String, default: '' },
		anim: { type: String, default: 'none' }, // none | pat | water
		tilt: { type: Boolean, default: false },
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
				{ 'no-motion': this.reduceMotion },
				{ 'is-sleeping': this.stateKey === 'sleeping' }
			]
		}
	},
	methods: {
		/** 倾倒时点击 = 扶起；正常时点击 = 摸头 */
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
}

/* 气泡 */
.bubble {
	max-width: 560rpx;
	margin-bottom: 10rpx;
	background: var(--glass-strong);
	border: 1rpx solid var(--line);
	border-radius: 36rpx 36rpx 36rpx 10rpx;
	padding: 18rpx 28rpx;
	font-size: 26rpx;
	color: var(--mint-deep);
	text-align: center;
	box-shadow: var(--shadow-sm);
}

/* 整盆容器：宽高比 = SVG 240:360 = 0.667 */
.pet {
	position: relative;
	width: 280rpx;
	height: 420rpx;
	transform-origin: 50% 92%;
	transition: transform 320ms cubic-bezier(0.34, 1.56, 0.64, 1);
	/* 眼睛竖向偏移：基准眼位 y=194（成长期） */
	--eye-y: 0rpx;
}
/* 幼苗：眼位下移 */
.pet.stage-sprout { --eye-y: 37rpx; }
/* 茂盛：眼位上移 */
.pet.stage-mature { --eye-y: -36rpx; }

.pet-hover { opacity: 0.94; }

.stage {
	position: absolute;
	left: 0;
	right: 0;
	top: 0;
	bottom: 0;
}
.layer {
	position: absolute;
	left: 0;
	top: 0;
	width: 100%;
	height: 100%;
}

/* 植物层：从盆底向上生长，支点设在茎根 */
.layer-plant { transform-origin: 50% 81.7%; }

/* 眼睛外层：按阶段竖向定位；内层负责呼吸与眯眼 */
.eyes-wrap {
	position: absolute;
	left: 0;
	top: 0;
	width: 100%;
	height: 100%;
	transform-origin: 50% 53.9%;
	transform: translateY(var(--eye-y));
}
.layer-eyes {
	position: absolute;
	left: 0;
	top: 0;
	width: 100%;
	height: 100%;
	transform-origin: 50% 53.9%;
}

/* ===== 呼吸：植物极轻微起伏 + 眼睛跟随 ===== */
.layer-plant { animation: breathe 5s ease-in-out infinite; }
.layer-eyes  { animation: bob-eyes 5s ease-in-out infinite; }

@keyframes breathe {
	0%, 100% { transform: scaleY(1); }
	50%      { transform: scaleY(1.012); }
}
@keyframes bob-eyes {
	0%, 100% { transform: translateY(0); }
	50%      { transform: translateY(-1.5rpx); }
}

/* ===== 摸头：整株压扁 + 眼睛轻微跟随 ===== */
.pet.is-pat .layer-plant { animation: pat-plant 620ms cubic-bezier(0.34, 1.56, 0.64, 1) both; }
.pet.is-pat .layer-eyes  { animation: pat-eyes 700ms cubic-bezier(0.34, 1.6, 0.62, 1) both 60ms; }

/* 点击反馈：整株被"按扁"一下（squash），表情始终完整 */
@keyframes pat-plant {
	0%   { transform: scaleY(1) scaleX(1); }
	30%  { transform: scaleY(0.94) scaleX(1.045); }
	64%  { transform: scaleY(1.022) scaleX(0.992); }
	100% { transform: scaleY(1) scaleX(1); }
}
@keyframes pat-eyes {
	0%   { transform: scaleY(1); }
	40%  { transform: scaleY(0.86); }
	100% { transform: scaleY(1); }
}

/* ===== 休眠：眼睛保持半闭 ===== */
.pet.is-sleeping .layer-eyes {
	animation: sleep-eyes 3.4s ease-in-out infinite;
}
@keyframes sleep-eyes {
	0%, 100% { transform: scaleY(0.42); }
	50%      { transform: scaleY(0.34); }
}

/* ===== 倾倒：整盆歪倒（含花盆）===== */
.pet.is-tilt { animation: tilt 700ms cubic-bezier(.34, 1.56, .64, 1) forwards; }
.pet.is-tilt .layer-plant,
.pet.is-tilt .layer-eyes { animation: none; }
.pet.is-tilt .pet-shadow { animation: tilt-shadow 700ms ease forwards; }
@keyframes tilt {
	0%   { transform: rotate(0deg); }
	55%  { transform: rotate(22deg); }
	75%  { transform: rotate(15deg); }
	100% { transform: rotate(18deg); }
}
@keyframes tilt-shadow {
	0%, 100% { transform: translateX(-50%) scale(1); }
	50%      { transform: translateX(-30%) scale(1.15); }
}

/* ===== 关闭动画 ===== */
.pet.no-motion,
.pet.no-motion .layer,
.pet.no-motion .layer-eyes,
.pet.no-motion .pet-shadow,
.pet.no-motion .drop,
.pet.is-tilt.no-motion {
	animation: none !important;
	transition: none !important;
}
.pet.no-motion .eyes-wrap { transform: translateY(var(--eye-y)) !important; }
.pet.no-motion .layer-eyes { transform: none !important; }

/* 地面投影（SVG 内已有椭圆阴影，这层只做倾倒时的位移辅助） */
.pet-shadow {
	position: absolute;
	bottom: 2rpx;
	left: 50%;
	transform: translateX(-50%);
	width: 240rpx;
	height: 24rpx;
	border-radius: 50%;
	background: rgba(53, 90, 64, 0.1);
	z-index: 0;
	animation: shadow-breathe 5s ease-in-out infinite;
}
@keyframes shadow-breathe {
	0%, 100% { transform: translateX(-50%) scale(1); opacity: 0.1; }
	50%      { transform: translateX(-50%) scale(0.95); opacity: 0.14; }
}

/* 状态点缀 */
.fx-zzz {
	position: absolute;
	right: 66rpx;
	top: 74rpx;
	font-size: 30rpx;
	color: var(--faint);
	animation: zzz-float 3s ease-in-out infinite;
	z-index: 20;
}
.fx-zzz2 {
	right: 48rpx;
	top: 50rpx;
	font-size: 22rpx;
	animation-delay: 0.8s;
}
@keyframes zzz-float {
	0%, 100% { transform: translateY(0); opacity: 0.4; }
	50%      { transform: translateY(-10rpx); opacity: 0.9; }
}
.fx-sweat {
	position: absolute;
	right: 76rpx;
	top: 132rpx;
	font-size: 26rpx;
	animation: sweat-drop 2s ease-in infinite;
	z-index: 20;
}
@keyframes sweat-drop {
	0%   { transform: translateY(0); opacity: 0; }
	30%  { opacity: 1; }
	100% { transform: translateY(22rpx); opacity: 0; }
}
.fx-maint {
	position: absolute;
	right: 74rpx;
	top: 120rpx;
	font-size: 34rpx;
	font-weight: 600;
	color: var(--sun);
	z-index: 20;
}

/* 浇水水滴 */
.drop {
	position: absolute;
	top: 52rpx;
	width: 18rpx;
	height: 26rpx;
	border-radius: 50% 50% 50% 50% / 60% 60% 40% 40%;
	background: var(--water);
	z-index: 30;
	animation: droplet 800ms ease-in forwards;
}
.drop-1 { left: 104rpx; }
.drop-2 { left: 140rpx; animation-delay: 150ms; }
.drop-3 { left: 176rpx; animation-delay: 300ms; }
@keyframes droplet {
	0%   { transform: translateY(-24rpx) scale(0.6); opacity: 0; }
	30%  { opacity: 1; }
	100% { transform: translateY(180rpx) scale(1); opacity: 0; }
}
</style>
