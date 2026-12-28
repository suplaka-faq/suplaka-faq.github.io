import type { Theme } from 'vitepress'
import DefaultTheme from 'vitepress/theme'
import Layout from './Layout.vue'
import PlatformSwitcher from './components/PlatformSwitcher.vue'
import PlatformOnly from './components/PlatformOnly.vue'
import Shot from './components/Shot.vue'
import HomeDashboard from './components/HomeDashboard.vue'
import BridgeDiagram from './components/BridgeDiagram.vue'
import SupportChannels from './components/SupportChannels.vue'
import RefreshIcon from './components/RefreshIcon.vue'
import AboutCredits from './components/AboutCredits.vue'
import ArticleEditor from './components/ArticleEditor.vue'
import './style.css'

export default {
  extends: DefaultTheme,
  Layout,
  enhanceApp({ app }) {
    app.component('PlatformSwitcher', PlatformSwitcher)
    app.component('PlatformOnly', PlatformOnly)
    app.component('Shot', Shot)
    app.component('HomeDashboard', HomeDashboard)
    app.component('BridgeDiagram', BridgeDiagram)
    app.component('SupportChannels', SupportChannels)
    app.component('RefreshIcon', RefreshIcon)
    app.component('AboutCredits', AboutCredits)
    app.component('ArticleEditor', ArticleEditor)
  },
} satisfies Theme
