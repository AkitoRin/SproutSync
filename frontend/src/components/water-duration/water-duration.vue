<template>
	<view class="water-editor">
		<view class="water-field" :class="{ invalid: seconds === null }">
			<input class="water-input" :type="inputType" inputmode="numeric" confirm-type="done"
				:value="draft" :maxlength="-1" placeholder="5–60" aria-label="浇水时长，单位秒"
				@input="onInput" />
			<text class="water-unit">秒</text>
		</view>
		<text class="water-help" :class="{ error: seconds === null }">{{ seconds === null ? '请输入 5 到 60 之间的整数' : '可直接输入 5～60 秒的整数' }}</text>
		<view class="water-options">
			<button v-for="n in presets" :key="n" class="water-choice" :class="{ selected: n === seconds }"
				@click="draft = String(n)">{{ n }} 秒</button>
		</view>
		<view class="water-actions">
			<button class="water-cancel" @click="cancel">{{ cancelLabel }}</button>
			<button class="water-confirm" :disabled="seconds === null" @click="apply">{{ confirmLabel }}</button>
		</view>
	</view>
</template>

<script>
import { DEFAULT_WATER_SECONDS, WATER_PRESETS, parseWaterSeconds } from '@/utils/water.js'

export default {
	name: 'WaterDuration',
	props: {
		initial: { type: Number, default: DEFAULT_WATER_SECONDS },
		confirmLabel: { type: String, default: '确认浇水' },
		cancelLabel: { type: String, default: '取消' }
	},
	emits: ['confirm', 'cancel'],
	data() {
		let inputType = 'number'
		// #ifdef H5
		inputType = 'text'
		// #endif
		return { draft: String(parseWaterSeconds(this.initial) ?? DEFAULT_WATER_SECONDS), presets: WATER_PRESETS, inputType }
	},
	computed: {
		seconds() { return parseWaterSeconds(this.draft) }
	},
	watch: {
		initial(value) { this.draft = String(parseWaterSeconds(value) ?? DEFAULT_WATER_SECONDS) }
	},
	methods: {
		onInput(event) { this.draft = event.detail.value },
		cancel() {
			this.draft = String(this.initial)
			this.$emit('cancel')
		},
		apply() {
			if (this.seconds !== null) this.$emit('confirm', this.seconds)
		}
	}
}
</script>

<style scoped>
.water-editor { margin: 16px auto 0; width: 100%; max-width: 420px; text-align: center; color: #171918; }
.water-field, .water-options, .water-actions { display: flex; align-items: center; justify-content: center; gap: 10px; }
.water-field { border-radius: 17px; min-height: 64px; background: #f6f5f1; border: 1px solid transparent; }
.water-field:focus-within { border-color: #37785d; background: #fff; }
.water-field.invalid { border-color: #bd5034; }
.water-input { width: 94px; height: 44px; font-size: 30px; font-weight: 700; line-height: 44px; text-align: center; }
.water-unit { font-size: 16px; font-weight: 600; }
.water-help { display: block; margin: 7px 0 12px; font-size: 13px; color: #67726c; }
.water-help.error { color: #aa3e23; }
.water-choice, .water-confirm, .water-cancel { margin: 0; padding: 0 10px; border: 0; border-radius: 40px; font-weight: 600; }
.water-choice::after, .water-cancel::after, .water-confirm::after { border: 0; }
.water-choice { min-width: 70px; font-size: 14px; line-height: 36px; color: #34433b; background: #f1f2ee; }
.water-choice.selected { background: #1f503a; color: #fff; }
.water-actions { margin-top: 18px; }
.water-confirm, .water-cancel { flex: 1; font-size: 16px; line-height: 46px; }
.water-cancel { color: #222824; background: #fff; box-shadow: inset 0 0 0 1px #e4e6e3; }
.water-confirm { color: #fff; background: #1b211d; }
.water-confirm[disabled] { background: #e3e6e3; color: #707871; }
</style>
