/**
 * 动效降级开关：调试页可关闭动画（无障碍用途）
 * 无法可靠读取系统 prefers-reduced-motion，故用 storage 手动开关。
 */
const KEY = 'sproutsync_reduce_motion'

/**
 * 页面 onShow 调用：把 reduce-motion 状态同步到页面实例
 * @param {object} vm Vue 实例（传 this），直接赋值即触发响应式更新
 */
export function sync(vm) {
	const reduce = !!uni.getStorageSync(KEY)
	if (vm.reduceMotion !== reduce) {
		vm.reduceMotion = reduce
	}
}

export function set(enabled) {
	uni.setStorageSync(KEY, !!enabled)
}

export function get() {
	return !!uni.getStorageSync(KEY)
}
