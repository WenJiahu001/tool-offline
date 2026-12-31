<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { useStorage } from '@vueuse/core'
import {
  ArrowLeft,
  ArrowRight,
  BookMarked,
  Keyboard,
  RotateCcw,
  Star,
  Trash2,
  X,
} from 'lucide-vue-next'
import idiomsRaw from '~/data/idioms.txt?raw'
import { parseIdiomsTsv, pickRandomUnseenIdiom, type IdiomEntry } from '~/utils/idioms'

useSeoMeta({
  title: '随机成语学习 - LocalTools',
  description: '精选 1000 个中高考与公考高频易错成语，包含拼音、释义、出处、例句、近义词和反义词，支持一轮不重复随机学习与本地收藏。',
  keywords: '随机成语,高频成语,易错成语,成语学习,公考成语,高考成语,本地工具',
})

type LearnScope = 'all' | 'favorites'

const router = useRouter()
const { errorMessage, successMessage, clearMessages, showSuccess, showError } = useToolFeedback()

// 解析随前端打包的离线成语词库
const allIdioms = parseIdiomsTsv(idiomsRaw)
const idiomMap = new Map<string, IdiomEntry>(allIdioms.map(item => [item.word, item]))
const totalCount = allIdioms.length

// 本地持久化状态（显式导入 @vueuse/core 的 useStorage 避免与 Nuxt 冲突）
const seenWords = useStorage<string[]>('idiom-learning-seen-words', [])
const favoriteWords = useStorage<string[]>('idiom-learning-favorites', [])
const lastWord = useStorage<string>('idiom-learning-last-word', '')

// 当前会话内的浏览历史，用于“上一个 / 下一个”回看
const scope = ref<LearnScope>('all')
const allHistory = ref<string[]>([])
const allHistoryIndex = ref(-1)
const favHistory = ref<string[]>([])
const favHistoryIndex = ref(-1)
const favSeenRound = ref<string[]>([])
const showFavoritesModal = ref(false)
const confirmingReset = ref(false)
let resetConfirmTimer: ReturnType<typeof setTimeout> | null = null

const clearResetConfirm = () => {
  confirmingReset.value = false
  if (resetConfirmTimer) {
    clearTimeout(resetConfirmTimer)
    resetConfirmTimer = null
  }
}

onBeforeUnmount(() => {
  clearResetConfirm()
})

// 清洗持久化数据中可能已不存在的旧词条
const validSeenSet = computed(() => {
  const set = new Set<string>()
  for (const w of seenWords.value) {
    if (idiomMap.has(w)) set.add(w)
  }
  return set
})

const validFavorites = computed(() => {
  const seen = new Set<string>()
  const list: IdiomEntry[] = []
  for (const w of favoriteWords.value) {
    if (seen.has(w)) continue
    const entry = idiomMap.get(w)
    if (entry) {
      seen.add(w)
      list.push(entry)
    }
  }
  return list
})

const favoriteSet = computed(() => new Set(validFavorites.value.map(item => item.word)))

const seenCount = computed(() => validSeenSet.value.size)
const progressPercent = computed(() => {
  if (totalCount === 0) return 0
  return Math.min(100, Math.round((seenCount.value / totalCount) * 100))
})
const isRoundComplete = computed(() => totalCount > 0 && seenCount.value >= totalCount)

const activeHistory = computed(() => (scope.value === 'all' ? allHistory.value : favHistory.value))
const activeHistoryIndex = computed(() => (scope.value === 'all' ? allHistoryIndex.value : favHistoryIndex.value))

const currentIdiom = computed<IdiomEntry | null>(() => {
  const list = activeHistory.value
  const idx = activeHistoryIndex.value
  if (idx < 0 || idx >= list.length) return null
  return idiomMap.get(list[idx]) ?? null
})

const isCurrentFavorite = computed(() => {
  if (!currentIdiom.value) return false
  return favoriteSet.value.has(currentIdiom.value.word)
})

const canGoPrev = computed(() => activeHistoryIndex.value > 0)
const canGoNext = computed(() => {
  if (scope.value === 'all') {
    return totalCount > 0 && (allHistoryIndex.value < allHistory.value.length - 1 || !isRoundComplete.value)
  }
  return validFavorites.value.length > 0
})

const recordSeenWord = (word: string) => {
  if (!validSeenSet.value.has(word)) {
    seenWords.value = [...validSeenSet.value, word]
  }
}

const pushAllWord = (word: string) => {
  allHistory.value.push(word)
  allHistoryIndex.value = allHistory.value.length - 1
  lastWord.value = word
  recordSeenWord(word)
}

const drawNextInAll = (silentIfEmpty = false) => {
  if (totalCount === 0) {
    if (!silentIfEmpty) showError('成语词库为空，请检查 data/idioms.txt。')
    return
  }

  // 如果用户刚回看过历史，优先沿历史向前
  if (allHistoryIndex.value < allHistory.value.length - 1) {
    allHistoryIndex.value += 1
    const w = allHistory.value[allHistoryIndex.value]
    if (w) lastWord.value = w
    clearMessages()
    return
  }

  const next = pickRandomUnseenIdiom(allIdioms, validSeenSet.value)
  if (!next) {
    showSuccess(`本轮 ${totalCount} 个成语已全部学习完成，点击「重置进度」即可开启新一轮。`)
    return
  }

  clearMessages()
  pushAllWord(next.word)
}

const drawNextInFavorites = () => {
  const pool = validFavorites.value
  if (pool.length === 0) return

  if (favHistoryIndex.value < favHistory.value.length - 1) {
    favHistoryIndex.value += 1
    clearMessages()
    return
  }

  // 若收藏只有 1 个，直接停留在当前条目
  if (pool.length === 1) {
    favHistory.value = [pool[0].word]
    favHistoryIndex.value = 0
    return
  }

  const seenSet = new Set(favSeenRound.value.filter(w => favoriteSet.value.has(w)))
  let next = pickRandomUnseenIdiom(pool, seenSet)
  if (!next) {
    // 收藏池一轮看完自动重新开始，并尽量避免连续抽到同一条
    const current = currentIdiom.value?.word
    favSeenRound.value = []
    const avoidCurrent = current ? new Set([current]) : new Set<string>()
    next = pickRandomUnseenIdiom(pool, avoidCurrent) ?? pool[0]
    showSuccess('收藏列表已随机回顾完一轮，已自动开启下一轮。')
  } else {
    clearMessages()
  }

  favHistory.value.push(next.word)
  favHistoryIndex.value = favHistory.value.length - 1
  if (!favSeenRound.value.includes(next.word)) {
    favSeenRound.value.push(next.word)
  }
}

const goPrev = () => {
  clearResetConfirm()
  if (scope.value === 'all') {
    if (allHistoryIndex.value > 0) {
      allHistoryIndex.value -= 1
      const w = allHistory.value[allHistoryIndex.value]
      if (w) lastWord.value = w
      clearMessages()
    }
  } else if (favHistoryIndex.value > 0) {
    favHistoryIndex.value -= 1
    clearMessages()
  }
}

const goNext = () => {
  clearResetConfirm()
  if (scope.value === 'all') {
    drawNextInAll()
  } else {
    drawNextInFavorites()
  }
}

const switchScope = (target: LearnScope) => {
  clearResetConfirm()
  clearMessages()
  scope.value = target
  if (target === 'favorites') {
    if (validFavorites.value.length === 0) return
    const cur = currentIdiom.value
    if (!cur || !favoriteSet.value.has(cur.word)) {
      favHistory.value = []
      favHistoryIndex.value = -1
      favSeenRound.value = []
      drawNextInFavorites()
    }
  } else if (allHistory.value.length === 0) {
    drawNextInAll()
  }
}

const toggleFavorite = (word: string) => {
  const exists = favoriteSet.value.has(word)
  if (exists) {
    favoriteWords.value = validFavorites.value
      .map(item => item.word)
      .filter(w => w !== word)
    favSeenRound.value = favSeenRound.value.filter(w => w !== word)
    if (scope.value === 'favorites') {
      // 从收藏历史中移除已取消收藏的词条，保持界面有效
      favHistory.value = favHistory.value.filter(w => w !== word)
      if (favHistory.value.length === 0) {
        favHistoryIndex.value = -1
        if (validFavorites.value.length > 0) {
          drawNextInFavorites()
        }
      } else if (favHistoryIndex.value >= favHistory.value.length) {
        favHistoryIndex.value = favHistory.value.length - 1
      }
    }
    showSuccess(`已取消收藏「${word}」`)
  } else {
    favoriteWords.value = [word, ...validFavorites.value.map(item => item.word)]
    showSuccess(`已收藏「${word}」`)
  }
}

const jumpToIdiom = (word: string) => {
  if (!idiomMap.has(word)) return
  showFavoritesModal.value = false
  clearMessages()
  if (scope.value === 'all') {
    if (currentIdiom.value?.word !== word) {
      pushAllWord(word)
    }
  } else if (favoriteSet.value.has(word)) {
    if (currentIdiom.value?.word !== word) {
      favHistory.value.push(word)
      favHistoryIndex.value = favHistory.value.length - 1
      if (!favSeenRound.value.includes(word)) {
        favSeenRound.value.push(word)
      }
    }
  } else {
    scope.value = 'all'
    pushAllWord(word)
  }
}

const handleResetProgress = () => {
  if (seenCount.value === 0) {
    showSuccess('当前已经是全新进度。')
    return
  }
  if (!confirmingReset.value) {
    confirmingReset.value = true
    resetConfirmTimer = setTimeout(() => {
      clearResetConfirm()
    }, 3000)
    return
  }
  clearResetConfirm()
  seenWords.value = []
  allHistory.value = []
  allHistoryIndex.value = -1
  lastWord.value = ''
  scope.value = 'all'
  const first = pickRandomUnseenIdiom(allIdioms, new Set<string>())
  if (first) {
    pushAllWord(first.word)
  }
  showSuccess('学习进度已重置，已开启新一轮随机学习。')
}

onMounted(() => {
  if (totalCount === 0) {
    showError('成语词库加载失败，请检查 data/idioms.txt。')
    return
  }

  // 恢复上次停留的成语；若不存在则从本轮未学中随机抽取一条
  if (lastWord.value && idiomMap.has(lastWord.value)) {
    allHistory.value = [lastWord.value]
    allHistoryIndex.value = 0
    recordSeenWord(lastWord.value)
  } else {
    const first = pickRandomUnseenIdiom(allIdioms, validSeenSet.value) ?? allIdioms[0]
    pushAllWord(first.word)
  }
})

// 注册快捷键（复用 ToolShortcutHelp 与全局 Esc 返回首页约定）
const { shortcuts, showShortcutHelp } = useShortcuts([
  {
    key: 'arrowleft',
    description: '上一个成语',
    action: () => {
      if (showFavoritesModal.value || showShortcutHelp.value) return
      goPrev()
    },
  },
  {
    key: 'arrowright',
    description: '随机下一个成语',
    action: () => {
      if (showFavoritesModal.value || showShortcutHelp.value) return
      goNext()
    },
  },
  {
    key: 'space',
    description: '随机下一个成语',
    action: () => {
      if (showFavoritesModal.value || showShortcutHelp.value) return
      goNext()
    },
  },
  {
    key: 'esc',
    description: '关闭弹窗 / 返回首页',
    action: () => {
      if (showFavoritesModal.value) {
        showFavoritesModal.value = false
      } else if (showShortcutHelp.value) {
        showShortcutHelp.value = false
      } else {
        router.push('/')
      }
    },
    disabledInInput: false,
  },
])
</script>

<template>
  <div class="p-3 sm:p-5 md:p-6">
    <div class="max-w-4xl mx-auto space-y-4">
      <ToolPageHeader
        title="随机成语学习"
        description=""
      />

      <!-- 顶部工具栏：范围切换、进度条、收藏夹、重置、快捷键 -->
      <div class="bg-white rounded-xl shadow-sm border border-gray-200 p-2.5 px-3.5 flex flex-wrap items-center justify-between gap-3">
        <!-- 范围切换 -->
        <div class="flex items-center gap-1 bg-gray-100 p-0.5 rounded-lg">
          <button
            type="button"
            class="px-3 py-1.5 text-xs font-medium rounded-md transition-all"
            :class="scope === 'all' ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500 hover:text-gray-800'"
            @click="switchScope('all')"
          >
            全部成语 ({{ totalCount }})
          </button>
          <button
            type="button"
            class="px-3 py-1.5 text-xs font-medium rounded-md transition-all flex items-center gap-1"
            :class="scope === 'favorites' ? 'bg-white text-amber-700 shadow-sm' : 'text-gray-500 hover:text-gray-800'"
            @click="switchScope('favorites')"
          >
            <Star class="w-3.5 h-3.5" :class="validFavorites.length > 0 ? 'text-amber-500' : 'text-gray-400'" />
            仅看收藏 ({{ validFavorites.length }})
          </button>
        </div>

        <!-- 右侧进度与操作 -->
        <div class="flex flex-wrap items-center gap-2 ml-auto">
          <div v-if="scope === 'all'" class="flex items-center gap-2 mr-1">
            <span class="text-xs font-medium text-gray-600 tabular-nums whitespace-nowrap">
              进度 {{ seenCount }} / {{ totalCount }}
            </span>
            <div class="w-20 sm:w-24 h-1.5 bg-gray-100 rounded-full overflow-hidden">
              <div
                class="h-full bg-gradient-to-r from-amber-500 to-orange-500 rounded-full transition-all duration-300"
                :style="{ width: `${progressPercent}%` }"
              />
            </div>
          </div>

          <button
            type="button"
            class="px-2.5 py-1.5 text-amber-700 hover:bg-amber-50 border border-amber-200/80 text-xs font-medium rounded-lg transition-colors flex items-center gap-1"
            @click="showFavoritesModal = true"
          >
            <BookMarked class="w-3.5 h-3.5" />
            <span>收藏夹</span>
          </button>

          <button
            v-if="scope === 'all'"
            type="button"
            class="px-2.5 py-1.5 text-xs font-medium rounded-lg transition-colors flex items-center gap-1 border"
            :class="confirmingReset
              ? 'bg-red-50 text-red-600 border-red-200 hover:bg-red-100'
              : 'text-gray-500 hover:bg-gray-50 border-gray-200'"
            @click="handleResetProgress"
          >
            <RotateCcw class="w-3.5 h-3.5" />
            <span>{{ confirmingReset ? '确认重置' : '重置进度' }}</span>
          </button>

          <button
            type="button"
            class="px-2.5 py-1.5 text-gray-500 hover:bg-gray-50 border border-gray-200 text-xs font-medium rounded-lg transition-colors flex items-center gap-1"
            @click="showShortcutHelp = true"
          >
            <Keyboard class="w-3.5 h-3.5" />
            <span class="hidden sm:inline">快捷键</span>
          </button>
        </div>
      </div>

      <ToolFeedback
        :error="errorMessage"
        :success="successMessage"
        @close-error="clearMessages"
        @close-success="clearMessages"
      />

      <!-- 主学习卡片 -->
      <div
        v-if="currentIdiom"
        class="bg-white rounded-2xl shadow-sm border border-gray-200 overflow-hidden"
      >
        <!-- 顶部细彩条 -->
        <div class="h-1 bg-gradient-to-r from-amber-500 via-orange-500 to-rose-400" />

        <!-- 头部：拼音、成语与收藏按钮 -->
        <div class="relative px-6 sm:px-10 pt-8 pb-6 text-center bg-gradient-to-b from-amber-50/40 to-white border-b border-gray-100">
          <button
            type="button"
            class="absolute top-4 right-4 sm:top-5 sm:right-5 px-3 py-1.5 rounded-full text-xs font-medium transition-all flex items-center gap-1.5 border"
            :class="isCurrentFavorite
              ? 'bg-amber-50 text-amber-700 border-amber-200 hover:bg-amber-100'
              : 'bg-white text-gray-500 border-gray-200 hover:text-amber-600 hover:border-amber-200'"
            @click="toggleFavorite(currentIdiom.word)"
          >
            <Star
              class="w-3.5 h-3.5"
              :class="isCurrentFavorite ? 'fill-amber-400 text-amber-500' : ''"
            />
            <span>{{ isCurrentFavorite ? '已收藏' : '收藏' }}</span>
          </button>

          <p class="text-sm sm:text-base font-medium tracking-wider text-amber-700/90 mb-2">
            {{ currentIdiom.pinyin }}
          </p>
          <h2 class="text-4xl sm:text-5xl font-bold text-gray-900 tracking-[0.2em] pl-[0.2em]">
            {{ currentIdiom.word }}
          </h2>
          <p class="mt-3 text-xs text-gray-400">
            <span v-if="scope === 'all'">全部词库随机模式</span>
            <span v-else>收藏列表回顾模式（共 {{ validFavorites.length }} 条）</span>
          </p>
        </div>

        <!-- 详情区：释义、出处、例句、近义词、反义词 -->
        <div class="px-5 sm:px-8 py-6 space-y-5">
          <!-- 释义 -->
          <div class="p-4 rounded-xl bg-amber-50/40 border border-amber-100/80">
            <div class="text-xs font-semibold text-amber-700 tracking-wider mb-1.5">释义</div>
            <p class="text-sm sm:text-base text-gray-800 leading-relaxed">
              {{ currentIdiom.explanation || '—' }}
            </p>
          </div>

          <!-- 出处与例句 -->
          <div class="grid grid-cols-1 gap-4">
            <div class="border-l-2 border-gray-200 pl-3.5">
              <div class="text-xs font-semibold text-gray-400 tracking-wider mb-1">出处</div>
              <p class="text-sm text-gray-700 leading-relaxed">
                {{ currentIdiom.derivation || '—' }}
              </p>
            </div>

            <div class="border-l-2 border-orange-200 pl-3.5">
              <div class="text-xs font-semibold text-orange-600/80 tracking-wider mb-1">例句</div>
              <p class="text-sm text-gray-700 leading-relaxed">
                {{ currentIdiom.example || '—' }}
              </p>
            </div>
          </div>

          <!-- 近义词与反义词 -->
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
            <div class="rounded-xl bg-emerald-50/40 border border-emerald-100/80 p-3.5">
              <div class="text-xs font-semibold text-emerald-700 tracking-wider mb-2">近义词</div>
              <div v-if="currentIdiom.synonyms.length > 0" class="flex flex-wrap gap-1.5">
                <span
                  v-for="syn in currentIdiom.synonyms"
                  :key="syn"
                  class="px-2.5 py-0.5 text-xs font-medium text-emerald-800 bg-white border border-emerald-200/80 rounded-full"
                >
                  {{ syn }}
                </span>
              </div>
              <span v-else class="text-sm text-gray-400">—</span>
            </div>

            <div class="rounded-xl bg-rose-50/40 border border-rose-100/80 p-3.5">
              <div class="text-xs font-semibold text-rose-700 tracking-wider mb-2">反义词</div>
              <div v-if="currentIdiom.antonyms.length > 0" class="flex flex-wrap gap-1.5">
                <span
                  v-for="ant in currentIdiom.antonyms"
                  :key="ant"
                  class="px-2.5 py-0.5 text-xs font-medium text-rose-800 bg-white border border-rose-200/80 rounded-full"
                >
                  {{ ant }}
                </span>
              </div>
              <span v-else class="text-sm text-gray-400">—</span>
            </div>
          </div>
        </div>

        <!-- 底部切换按钮 -->
        <div class="px-5 sm:px-8 py-4 bg-gray-50/80 border-t border-gray-100 flex items-center justify-between gap-3">
          <button
            type="button"
            :disabled="!canGoPrev"
            class="px-4 sm:px-5 py-2.5 rounded-xl text-sm font-medium border transition-all flex items-center gap-2"
            :class="canGoPrev
              ? 'bg-white text-gray-700 border-gray-200 hover:bg-gray-50 hover:border-gray-300 shadow-sm active:scale-95'
              : 'bg-gray-100 text-gray-400 border-gray-200 cursor-not-allowed'"
            @click="goPrev"
          >
            <ArrowLeft class="w-4 h-4" />
            <span>上一个</span>
            <kbd class="hidden sm:inline-flex items-center px-1.5 py-0.5 bg-gray-50 border border-gray-200 rounded text-[10px] font-mono text-gray-400">
              ←
            </kbd>
          </button>

          <button
            type="button"
            :disabled="!canGoNext"
            class="px-5 sm:px-7 py-2.5 rounded-xl text-sm font-semibold transition-all flex items-center gap-2 shadow-sm"
            :class="canGoNext
              ? 'bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-600 hover:to-orange-600 text-white active:scale-95'
              : 'bg-gray-200 text-gray-400 cursor-not-allowed'"
            @click="goNext"
          >
            <span>{{ scope === 'all' && isRoundComplete && allHistoryIndex >= allHistory.length - 1 ? '本轮已完成' : '随机下一个' }}</span>
            <ArrowRight class="w-4 h-4" />
            <kbd class="hidden sm:inline-flex items-center px-1.5 py-0.5 bg-white/20 border border-white/30 rounded text-[10px] font-mono text-white/90">
              Space
            </kbd>
          </button>
        </div>
      </div>

      <!-- 收藏空状态 -->
      <div
        v-else-if="scope === 'favorites' && validFavorites.length === 0"
        class="bg-white rounded-2xl shadow-sm border border-gray-200 p-12 text-center space-y-3"
      >
        <Star class="w-10 h-10 text-gray-300 mx-auto" />
        <h2 class="text-base font-bold text-gray-800">还没有收藏任何成语</h2>
        <p class="text-xs sm:text-sm text-gray-400">
          在浏览全部成语时点击卡片右上角「收藏」，就能在这里集中回顾易错词条。
        </p>
        <div class="pt-2">
          <button
            type="button"
            class="px-4 py-2 bg-amber-500 hover:bg-amber-600 text-white text-sm font-medium rounded-lg transition-colors"
            @click="switchScope('all')"
          >
            返回全部成语
          </button>
        </div>
      </div>

      <!-- 快捷键提示说明 -->
      <p class="text-center text-xs text-gray-400">
        使用 <kbd class="px-1.5 py-0.5 bg-white border border-gray-200 rounded font-mono text-[10px]">←</kbd> 上一个、
        <kbd class="px-1.5 py-0.5 bg-white border border-gray-200 rounded font-mono text-[10px]">→</kbd> 或
        <kbd class="px-1.5 py-0.5 bg-white border border-gray-200 rounded font-mono text-[10px]">Space</kbd> 随机下一个，
        学习进度与收藏均保存在本地浏览器中。
      </p>
    </div>

    <!-- 收藏列表弹窗 -->
    <Teleport to="body">
      <div
        v-if="showFavoritesModal"
        class="fixed inset-0 z-50 flex items-center justify-center p-4 bg-gray-900/50 backdrop-blur-sm"
        @click.self="showFavoritesModal = false"
      >
        <div class="bg-white rounded-2xl shadow-2xl border border-gray-100 max-w-lg w-full overflow-hidden flex flex-col max-h-[80vh]">
          <div class="px-5 py-4 bg-gray-50 border-b border-gray-100 flex items-center justify-between">
            <div class="flex items-center gap-2 text-gray-800">
              <BookMarked class="w-5 h-5 text-amber-500" />
              <span class="font-bold text-base">我的收藏（{{ validFavorites.length }}）</span>
            </div>
            <button
              type="button"
              class="p-1 hover:bg-gray-200 rounded-lg text-gray-400 hover:text-gray-600 transition-colors"
              @click="showFavoritesModal = false"
            >
              <X class="w-4 h-4" />
            </button>
          </div>

          <div class="flex-1 overflow-y-auto divide-y divide-gray-100">
            <div
              v-if="validFavorites.length === 0"
              class="py-12 px-6 text-center text-sm text-gray-400"
            >
              暂无收藏，遇到需要重点记忆的成语可点击卡片右上角收藏。
            </div>
            <div
              v-for="item in validFavorites"
              :key="item.word"
              class="px-5 py-3.5 hover:bg-amber-50/40 transition-colors flex items-start justify-between gap-3"
            >
              <button
                type="button"
                class="text-left flex-1 min-w-0"
                @click="jumpToIdiom(item.word)"
              >
                <div class="flex items-baseline gap-2">
                  <span class="text-base font-bold text-gray-900">{{ item.word }}</span>
                  <span class="text-xs text-amber-700/80">{{ item.pinyin }}</span>
                </div>
                <p class="text-xs text-gray-500 mt-1 line-clamp-2 leading-relaxed">
                  {{ item.explanation }}
                </p>
              </button>
              <button
                type="button"
                class="p-1.5 text-gray-400 hover:text-red-500 hover:bg-red-50 rounded-lg transition-colors shrink-0"
                title="取消收藏"
                @click="toggleFavorite(item.word)"
              >
                <Trash2 class="w-4 h-4" />
              </button>
            </div>
          </div>

          <div class="px-5 py-3 bg-gray-50 border-t border-gray-100 flex items-center justify-between">
            <button
              v-if="validFavorites.length > 0"
              type="button"
              class="text-xs font-medium text-amber-700 hover:text-amber-800 transition-colors"
              @click="showFavoritesModal = false; switchScope('favorites')"
            >
              切换到「仅看收藏」随机复习 →
            </button>
            <span v-else />
            <button
              type="button"
              class="px-4 py-1.5 bg-gray-800 hover:bg-gray-900 text-white rounded-lg text-sm font-medium transition-colors"
              @click="showFavoritesModal = false"
            >
              关闭
            </button>
          </div>
        </div>
      </div>
    </Teleport>

    <ToolShortcutHelp
      :show="showShortcutHelp"
      :shortcuts="shortcuts"
      @close="showShortcutHelp = false"
    />
  </div>
</template>
