<template>
  <view class="app-container" :class="bgClass">
    <!-- 顶部导航 -->
    <view class="nav-bar">
      <text class="brand-logo">SproutSync</text>
      <text class="net-status">{{ isOnline ? '已连接' : '离线' }}</text>
    </view>

    <!-- 植物展示区 -->
    <view class="plant-showcase">
      <view class="sunlight" v-if="plantState === 'HEALTHY'">☀️</view>
      <view class="water-drop" v-if="isWatering">💧</view>
      <view class="plant-wrapper" :class="plantStateClass">
        <text class="plant-emoji">🪴</text>
      </view>
      <view class="status-bubble" v-if="showBubble">
        <text>{{ bubbleMessage }}</text>
      </view>
    </view>

    <!-- 底部数据面板 -->
    <view class="control-panel">
      <view class="data-flex">
        <view class="data-card">
          <text class="label">A板 光照</text>
          <text class="value">{{ lux }} lux</text>
        </view>
        <view class="data-card">
          <text class="label">C板 倾角</text>
          <text class="value">{{ pitch }}°</text>
        </view>
        <view class="data-card">
          <text class="label">土壤湿度</text>
          <text class="value">{{ moisture }}%</text>
        </view>
        <view class="data-card">
          <text class="label">当前状态</text>
          <text class="value">{{ plantState }}</text>
        </view>
      </view>

      <button class="action-btn" @click="requestWatering" :disabled="!canWater">
        {{ canWater ? '请求浇水' : '不可浇水' }}
      </button>

      <!-- 测试按钮区 -->
      <view class="debug-panel">
        <text class="debug-title">模拟数据：</text>
        <view class="btn-group">
          <button size="mini" @click="simulateData('HEALTHY')">正常</button>
          <button size="mini" @click="simulateData('LOW_LIGHT')">缺光</button>
          <button size="mini" @click="simulateData('MAINTENANCE')">维护</button>
          <button size="mini" @click="simulateData('FALLEN')">倾倒</button>
        </view>
      </view>
    </view>
  </view>
</template>

<script>
// 使用最标准的 Vue 3 选项式 API，确保兼容所有环境
export default {
  data() {
    return {
      lux: 500,
      pitch: 0,
      moisture: 45,
      isOnline: true,
      plantState: 'HEALTHY',
      isWatering: false,
      showBubble: false,
      bubbleMessage: ''
    }
  },
  computed: {
    bgClass() {
      return 'bg-' + this.plantState.toLowerCase();
    },
    plantStateClass() {
      return this.plantState.toLowerCase();
    },
    canWater() {
      return (this.plantState === 'HEALTHY' || this.plantState === 'LOW_LIGHT') && !this.isWatering;
    }
  },
  methods: {
    deriveState() {
      if (this.pitch > 60) {
        this.plantState = 'FALLEN';
        this.bubbleMessage = '危险！花盆被推倒了！';
        this.showBubble = true;
      } else if (this.pitch > 30) {
        this.plantState = 'MAINTENANCE';
        this.bubbleMessage = '维护中，请稍候...';
        this.showBubble = true;
      } else if (this.lux < 150) {
        this.plantState = 'LOW_LIGHT';
        this.bubbleMessage = '太暗啦，我要光合作用~';
        this.showBubble = true;
      } else {
        this.plantState = 'HEALTHY';
        this.showBubble = false;
      }

      if (this.isWatering) {
        this.plantState = 'WATERING';
        this.bubbleMessage = '咕噜咕噜，喝水中...';
        this.showBubble = true;
      }
    },
    requestWatering() {
      if (!this.canWater) return;
      this.isWatering = true;
      this.deriveState();
      
      setTimeout(() => {
        this.isWatering = false;
        this.moisture += 10;
        this.deriveState();
      }, 3000);
    },
    simulateData(type) {
      if (type === 'HEALTHY') { this.lux = 600; this.pitch = 0; }
      if (type === 'LOW_LIGHT') { this.lux = 50; this.pitch = 0; }
      if (type === 'MAINTENANCE') { this.lux = 600; this.pitch = 45; }
      if (type === 'FALLEN') { this.lux = 600; this.pitch = 80; }
      this.deriveState();
    }
  }
}
</script>

<style scoped>
/* 基础容器 */
.app-container {
  width: 100vw;
  height: 100vh;
  display: flex;
  flex-direction: column;
  background-color: #f0fdf4;
  transition: background-color 0.5s;
}

/* 背景状态 */
.bg-healthy { background-color: #f0fdf4; }
.bg-low_light { background-color: #2a2a35; color: #ffffff; }
.bg-maintenance { background-color: #fef3c7; }
.bg-fallen { background-color: #fee2e2; }

/* 导航 */
.nav-bar {
  padding: 40px 20px 20px;
  display: flex;
  justify-content: space-between;
  align-items: center;
}
.brand-logo { font-size: 18px; font-weight: bold; }
.net-status { font-size: 12px; color: #6b7280; }

/* 植物区 */
.plant-showcase {
  flex: 1;
  display: flex;
  justify-content: center;
  align-items: center;
  position: relative;
}
.plant-wrapper {
  font-size: 150px;
  transition: transform 0.5s, filter 0.5s;
  transform-origin: bottom center;
}
.plant-emoji { display: block; }

/* 动画与状态 */
.plant-wrapper.healthy .plant-emoji { animation: breathe 3s infinite ease-in-out; }
.plant-wrapper.low_light { filter: brightness(0.4); }
.plant-wrapper.maintenance { animation: wobble 1s infinite ease-in-out; }
.plant-wrapper.fallen { transform: rotate(80deg); }

/* 气泡 */
.status-bubble {
  position: absolute;
  top: 20%;
  background: white;
  padding: 10px 20px;
  border-radius: 10px;
  box-shadow: 0 4px 10px rgba(0,0,0,0.1);
  font-size: 14px;
  font-weight: bold;
  color: #333;
}

/* 底部面板 */
.control-panel {
  background: white;
  border-radius: 20px 20px 0 0;
  padding: 20px;
  box-shadow: 0 -4px 10px rgba(0,0,0,0.05);
}
.bg-low_light .control-panel { background: #374151; }

/* Flex 替代 Grid */
.data-flex {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  margin-bottom: 15px;
}
.data-card {
  width: 48%;
  background: #f9fafb;
  padding: 10px;
  border-radius: 10px;
  margin-bottom: 10px;
  display: flex;
  flex-direction: column;
}
.bg-low_light .data-card { background: #4b5563; }
.label { font-size: 12px; color: #6b7280; margin-bottom: 5px; }
.value { font-size: 16px; font-weight: bold; }

/* 按钮 */
.action-btn {
  background: #10b981;
  color: white;
  border-radius: 8px;
  font-size: 16px;
  margin-bottom: 15px;
  line-height: 2.5;
}
.action-btn[disabled] { background: #d1d5db; }

/* 调试面板 */
.debug-title { font-size: 12px; color: #6b7280; }
.btn-group { display: flex; justify-content: space-between; margin-top: 5px; }
.btn-group button { margin: 0; font-size: 12px; }

/* 关键帧 */
@keyframes breathe {
  0%, 100% { transform: scale(1); }
  50% { transform: scale(1.05); }
}
@keyframes wobble {
  0%, 100% { transform: rotate(-5deg); }
  50% { transform: rotate(5deg); }
}

/* 特效 */
.sunlight { position: absolute; top: 10%; right: 15%; font-size: 40px; }
.water-drop { position: absolute; top: 10%; font-size: 30px; animation: drop 1.5s forwards; }
@keyframes drop {
  0% { opacity: 1; transform: translateY(0); }
  100% { opacity: 0; transform: translateY(150px); }
}
</style>