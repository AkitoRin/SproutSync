<template>
	<view class="ui-icon-wrap" :class="{ 'is-spinning': spin }" :style="wrapStyle">
		<image
			class="ui-icon"
			:src="dataUri"
			mode="aspectFit"
		/>
	</view>
</template>

<script>
/**
 * 统一矢量图标库（纯 SVG Data URI，H5 与微信小程序通用）
 * 含线框图标、图二实心星芒、图三双叶嫩芽渐变与螺旋笔记本图标。
 */
const STROKE_PATHS = {
	sprout:
		'<path d="M12 20v-8"/><path d="M12 12C12 7.5 15.8 5 20 5c0 4.5-3 7.5-8 7.5"/><path d="M12 14C12 10 8.5 8 4 8c0 4 2.8 6.8 8 6.8"/><path d="M8 20h8"/>',
	notebook:
		'<rect x="5.5" y="3.8" width="13.5" height="16.4" rx="2.6"/><path d="M3.5 7.5h3.2M3.5 12h3.2M3.5 16.5h3.2"/><path d="M9.8 8.6h5.6M9.8 12.2h5.6M9.8 15.8h3.6"/>',
	calendar:
		'<rect x="3.5" y="5" width="17" height="15.5" rx="3.5"/><path d="M8 3v3.5M16 3v3.5M3.5 10h17"/><path d="M8 14h2.5M13.5 14H16M8 17.2h5"/>',
	user:
		'<circle cx="12" cy="8" r="3.6"/><path d="M5.2 19.6c.4-3.4 3.2-5.4 6.8-5.4s6.4 2 6.8 5.4Z"/>',
	sun:
		'<circle cx="12" cy="12" r="4"/><path d="M12 3v2.2M12 18.8V21M3 12h2.2M18.8 12H21M5.6 5.6l1.6 1.6M16.8 16.8l1.6 1.6M18.4 5.6l-1.6 1.6M7.2 16.8l-1.6 1.6"/>',
	drop:
		'<path d="M12 3.2C12 3.2 6.2 10 6.2 14.2a5.8 5.8 0 0 0 11.6 0C17.8 10 12 3.2 12 3.2Z"/><path d="M9.5 15c.4 1.3 1.5 2.1 2.8 2.2"/>',
	thermometer:
		'<path d="M14 14.3V5.5a2 2 0 0 0-4 0v8.8a3.8 3.8 0 1 0 4 0Z"/><path d="M12 10.5v5.5"/>',
	shield:
		'<path d="M12 3.2 5 6.2v5.4c0 4.6 2.9 7.8 7 9.2 4.1-1.4 7-4.6 7-9.2V6.2l-7-3Z"/><path d="M9.2 12.2l2 2 3.8-4.2"/>',
	sparkles:
		'<path d="M12 3l1.6 4.4L18 9l-4.4 1.6L12 15l-1.6-4.4L6 9l4.4-1.6L12 3Z"/><path d="M18.5 14.5l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8.8-2.2Z"/><path d="M5.5 15.5l.6 1.5 1.5.6-1.5.6-.6 1.5-.6-1.5-1.5-.6 1.5-.6.6-1.5Z"/>',
	lamp:
		'<path d="M9 18h6M10 21h4"/><path d="M12 3a6 6 0 0 0-3.8 10.6c.7.6 1.1 1.4 1.3 2.4h5c.2-1 .6-1.8 1.3-2.4A6 6 0 0 0 12 3Z"/>',
	moon:
		'<path d="M19.5 14.2A7.5 7.5 0 0 1 9.8 4.5a7.5 7.5 0 1 0 9.7 9.7Z"/>',
	cloud:
		'<path d="M7 18.5h10.2a3.8 3.8 0 0 0 .6-7.5A5.5 5.5 0 0 0 7.2 9.4 4.2 4.2 0 0 0 7 18.5Z"/>',
	rain:
		'<path d="M7 15.5h10.2a3.5 3.5 0 0 0 .5-7A5.2 5.2 0 0 0 7.5 7 3.9 3.9 0 0 0 7 15.5Z"/><path d="M9 18.5l-1 2.2M13 18.5l-1 2.2M17 18.5l-1 2.2"/>',
	chevron:
		'<path d="M9.5 6.5 15 12l-5.5 5.5"/>',
	refresh:
		'<path d="M20 12a8 8 0 1 1-2.34-5.66"/><path d="M18.2 3.1v3.8h-3.8"/>',
	sliders:
		'<path d="M4 7h16M4 17h16"/><circle cx="9" cy="7" r="2.2" fill="#ffffff"/><circle cx="15" cy="17" r="2.2" fill="#ffffff"/>',
	cpu:
		'<rect x="7" y="7" width="10" height="10" rx="2"/><path d="M10 4v3M14 4v3M10 17v3M14 17v3M4 10h3M4 14h3M17 10h3M17 14h3"/>',
	flask:
		'<path d="M9.5 3.5h5"/><path d="M10.5 3.5v5.2l-5 8.5A2.2 2.2 0 0 0 7.4 20.5h9.2a2.2 2.2 0 0 0 1.9-3.3l-5-8.5V3.5"/><path d="M8.2 14.8h7.6"/>',
	lock:
		'<rect x="5" y="10.5" width="14" height="10" rx="3"/><path d="M8.2 10.5V7.8a3.8 3.8 0 0 1 7.6 0v2.7"/>',
	edit:
		'<path d="M15.8 4.8l3.4 3.4L9 18.4l-4.2.8.8-4.2L15.8 4.8Z"/>',
	heart:
		'<path d="M12 20s-7-4.4-7-9.6A4.2 4.2 0 0 1 12 7.5a4.2 4.2 0 0 1 7 2.9C19 15.6 12 20 12 20Z"/>',
	send:
		'<path d="M20 4 10 14"/><path d="M20 4l-6 16-3.5-6.5L4 10l16-6Z"/>',
	check:
		'<path d="M5 12.5 9.8 17 19 7.5"/>',
	wifi:
		'<path d="M4.5 9.5a11 11 0 0 1 15 0"/><path d="M7.8 13a6.5 6.5 0 0 1 8.4 0"/><circle cx="12" cy="17" r="1.2"/>',
	pin:
		'<path d="M12 21s-6.5-5.6-6.5-10.5a6.5 6.5 0 1 1 13 0C18.5 15.4 12 21 12 21Z"/><circle cx="12" cy="10.5" r="2.3"/>',
	nfc:
		'<rect x="4" y="6" width="16" height="12" rx="2.6"/><path d="M9.2 10.2a3.2 3.2 0 0 1 0 3.6M12 8.8a5.4 5.4 0 0 1 0 6.4M14.8 7.5a7.5 7.5 0 0 1 0 9"/>',
	chamber:
		'<rect x="5" y="3.2" width="14" height="3.2" rx="1.6"/><path d="M6.2 6.4v10.8a3.2 3.2 0 0 0 3.2 3.2h5.2a3.2 3.2 0 0 0 3.2-3.2V6.4"/><path d="M6.4 16.2h11.2"/><path d="M12 16.2v-4.4"/><path d="M12 12.6c0-1.8 1.4-2.9 3-2.9"/><path d="M12 13.5c0-1.6-1.2-2.5-2.7-2.5"/>',
	qrcode:
		'<path d="M4 8V5.5A1.5 1.5 0 0 1 5.5 4H8M16 4h2.5A1.5 1.5 0 0 1 20 5.5V8M20 16v2.5a1.5 1.5 0 0 1-1.5 1.5H16M8 20H5.5A1.5 1.5 0 0 1 4 18.5V16"/><rect x="8.2" y="8.2" width="3" height="3" rx="0.5"/><rect x="12.8" y="8.2" width="3" height="3" rx="0.5"/><rect x="8.2" y="12.8" width="3" height="3" rx="0.5"/><path d="M13 14.3h2.8M14.4 12.8v3"/>',
	rotate:
		'<path d="M4 11a8 8 0 1 1 2.2 5.5"/><path d="M4 5v6h6"/>',
	alert:
		'<circle cx="12" cy="12" r="8.5"/><path d="M12 8v4.5"/><circle cx="12" cy="16" r="0.8"/>',
	grid:
		'<rect x="3.5" y="3.5" width="7" height="7" rx="1.8"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.8"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.8"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.8"/>',
	activity:
		'<path d="M3 12h4l2.4-6 4.2 12 2.4-6H21"/>',
	bell:
		'<path d="M6.2 16.5h11.6c-1.2-1.2-1.8-2.6-1.8-5a4 4 0 0 0-8 0c0 2.4-.6 3.8-1.8 5Z"/><path d="M9.8 19.2a2.4 2.4 0 0 0 4.4 0"/>',
	logout:
		'<path d="M15 4h3.5A1.5 1.5 0 0 1 20 5.5v13a1.5 1.5 0 0 1-1.5 1.5H15"/><path d="M10 16.5 14.5 12 10 7.5"/><path d="M14.5 12H4"/>',
	monitor:
		'<rect x="3" y="4.5" width="18" height="12" rx="2.2"/><path d="M8.5 20h7M12 16.5V20"/>',
	layers:
		'<path d="M12 3.5 3.5 8 12 12.5 20.5 8 12 3.5Z"/><path d="M3.5 12.2 12 16.7l8.5-4.5"/><path d="M3.5 16.4 12 20.9l8.5-4.5"/>',
	plus:
		'<path d="M12 5v14M5 12h14"/>',
	trash:
		'<path d="M4.5 7h15"/><path d="M9.5 7V4.8h5V7"/><path d="M7.2 7l.8 11.8A1.8 1.8 0 0 0 9.8 20.5h4.4a1.8 1.8 0 0 0 1.8-1.7L16.8 7"/>',
	stop:
		'<rect x="6.5" y="6.5" width="11" height="11" rx="2.5" fill="currentColor" stroke="none"/>',
	menu:
		'<circle cx="6.5" cy="12" r="1.4" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none"/><circle cx="17.5" cy="12" r="1.4" fill="currentColor" stroke="none"/>'
}

function buildCustomSvg(name, color) {
	// 图三同款鲜活双叶绿芽（带自然渐变立体感）
	if (name === 'sprout-color') {
		return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">` +
			`<defs>` +
			`<linearGradient id="lf1" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="#6ee286"/><stop offset="100%" stop-color="#259d52"/></linearGradient>` +
			`<linearGradient id="lf2" x1="100%" y1="0%" x2="0%" y2="100%"><stop offset="0%" stop-color="#83ec95"/><stop offset="100%" stop-color="#2fa85a"/></linearGradient>` +
			`</defs>` +
			`<path d="M16 26.5V15.5" stroke="#289c52" stroke-width="2.6" stroke-linecap="round"/>` +
			`<path d="M16 17.5C15.6 11.2 10.6 7.4 5 7.8c.4 5.8 4.4 10.4 11 9.7Z" fill="url(#lf1)"/>` +
			`<path d="M16 16.5C16.6 9.8 21.8 5.6 27.6 6.2c-.5 6.2-4.8 11-11.6 10.3Z" fill="url(#lf2)"/>` +
			`</svg>`
	}
	// 未选中态双叶芽（与左右未选 Tab 统一柔和冷灰）
	if (name === 'sprout-gray') {
		return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">` +
			`<defs>` +
			`<linearGradient id="lfg1" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="#b4bcc4"/><stop offset="100%" stop-color="#7f8993"/></linearGradient>` +
			`<linearGradient id="lfg2" x1="100%" y1="0%" x2="0%" y2="100%"><stop offset="0%" stop-color="#c2c9d1"/><stop offset="100%" stop-color="#8b95a0"/></linearGradient>` +
			`</defs>` +
			`<path d="M16 26.5V15.5" stroke="#858f99" stroke-width="2.6" stroke-linecap="round"/>` +
			`<path d="M16 17.5C15.6 11.2 10.6 7.4 5 7.8c.4 5.8 4.4 10.4 11 9.7Z" fill="url(#lfg1)"/>` +
			`<path d="M16 16.5C16.6 9.8 21.8 5.6 27.6 6.2c-.5 6.2-4.8 11-11.6 10.3Z" fill="url(#lfg2)"/>` +
			`</svg>`
	}
	// 图二同款优雅实心微星芒
	if (name === 'sparkle-solid') {
		const c = color || '#738192'
		return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">` +
			`<path d="M13.5 4.2l1.7 4.7 4.7 1.7-4.7 1.7-1.7 4.7-1.7-4.7-4.7-1.7 4.7-1.7 1.7-4.7Z" fill="${c}"/>` +
			`<path d="M6.8 3.2l.7 2 2 .7-2 .7-.7 2-.7-2-2-.7 2-.7.7-2Z" fill="${c}" opacity="0.65"/>` +
			`<circle cx="7.4" cy="16.8" r="1.15" fill="${c}" opacity="0.45"/>` +
			`</svg>`
	}
	// 图四水滴按钮用纯白实心水滴
	if (name === 'drop-solid') {
		const c = color || '#ffffff'
		return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">` +
			`<path d="M12 2.8C12 2.8 5.8 9.9 5.8 14.4a6.2 6.2 0 0 0 12.4 0C18.2 9.9 12 2.8 12 2.8Z" fill="${c}"/>` +
			`</svg>`
	}
	return null
}

export default {
	name: 'ui-icon',
	props: {
		name: { type: String, default: 'sprout' },
		size: { type: [Number, String], default: 36 },
		unit: { type: String, default: 'rpx' },
		color: { type: String, default: '#1f9d62' },
		strokeWidth: { type: [Number, String], default: 1.9 },
		spin: { type: Boolean, default: false }
	},
	computed: {
		wrapStyle() {
			return {
				width: this.size + this.unit,
				height: this.size + this.unit
			}
		},
		dataUri() {
			const custom = buildCustomSvg(this.name, this.color)
			if (custom) {
				return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(custom)
			}
			const inner = (STROKE_PATHS[this.name] || STROKE_PATHS.sprout).replace(/currentColor/g, this.color)
			const svg =
				`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="${this.color}" stroke-width="${this.strokeWidth}" stroke-linecap="round" stroke-linejoin="round">${inner}</svg>`
			return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)
		}
	}
}
</script>

<style scoped>
.ui-icon-wrap {
	display: inline-flex;
	align-items: center;
	justify-content: center;
	line-height: 0;
	vertical-align: middle;
	flex-shrink: 0;
}
.ui-icon-wrap.is-spinning {
	animation: ui-icon-rotate 850ms linear infinite;
}
.ui-icon {
	display: block;
	width: 100%;
	height: 100%;
}
@keyframes ui-icon-rotate {
	0% { transform: rotate(0deg); }
	100% { transform: rotate(360deg); }
}
</style>
