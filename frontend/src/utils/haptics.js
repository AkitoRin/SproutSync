/**
 * 手机端轻触震动反馈（Haptic Feedback）
 * 仅在真机（iOS / Android）生效；微信开发者工具（devtools）会通过剧烈晃动模拟器窗口来模拟震动，必须屏蔽。
 */
const KEY = 'sproutsync_haptics_enabled'
let cachedAllowDevice = null

function isRealMobileDevice() {
	if (cachedAllowDevice !== null) return cachedAllowDevice
	try {
		const info = typeof uni.getDeviceInfo === 'function'
			? uni.getDeviceInfo()
			: uni.getSystemInfoSync()
		const platform = String((info && info.platform) || '').toLowerCase()
		// 仅真机 iOS / Android 允许触感震动，排除 devtools / windows / mac / h5
		cachedAllowDevice = platform === 'ios' || platform === 'android'
	} catch (e) {
		cachedAllowDevice = false
	}
	return cachedAllowDevice
}

export function isEnabled() {
	const raw = uni.getStorageSync(KEY)
	return raw === '' || raw === undefined || raw === null ? true : !!raw
}

export function setEnabled(val) {
	uni.setStorageSync(KEY, !!val)
}

export function tapLight() {
	if (!isEnabled() || !isRealMobileDevice()) return
	try {
		if (typeof uni.vibrateShort === 'function') {
			uni.vibrateShort({ type: 'light', fail: () => {} })
		}
	} catch (e) {
		// 忽略不支持震动的宿主环境
	}
}

export function tapMedium() {
	if (!isEnabled() || !isRealMobileDevice()) return
	try {
		if (typeof uni.vibrateShort === 'function') {
			uni.vibrateShort({ type: 'medium', fail: () => {} })
		}
	} catch (e) {
		// 忽略不支持震动的宿主环境
	}
}
