<template>
	<web-console v-if="allowed" :initial-nav="resolvedNav" />
</template>

<script>
import WebConsole from '@/components/web-console/web-console.vue'
import { getAuthToken } from '@/api/account.js'
import {
	getWebPathname,
	resolveTabFromPath,
	navigateWeb
} from '@/utils/web-routes.js'

export default {
	name: 'web-console-page',
	components: { WebConsole },
	data() {
		return {
			allowed: false,
			resolvedNav: resolveTabFromPath(getWebPathname())
		}
	},
	created() {
		this.enforceAuthGuard()
	},
	onShow() {
		this.enforceAuthGuard()
	},
	methods: {
		enforceAuthGuard() {
			const pathname = getWebPathname()
			if (!getAuthToken()) {
				this.allowed = false
				const target = pathname && pathname !== '/' ? pathname : '/console/overview'
				navigateWeb(`/login?redirect=${encodeURIComponent(target)}`, { replace: true })
				return
			}
			this.resolvedNav = resolveTabFromPath(pathname)
			this.allowed = true
		}
	}
}
</script>
