<template>
	<web-landing :initial-modal-open="true" />
</template>

<script>
import WebLanding from '@/components/web-landing/web-landing.vue'

export default {
	name: 'web-login-page',
	components: { WebLanding }
}
</script>
