export interface IdiomEntry {
  word: string
  pinyin: string
  explanation: string
  derivation: string
  example: string
  synonyms: string[]
  antonyms: string[]
}

const HEADER_FIRST_COLUMN = '成语'

const splitRelatedWords = (raw: string): string[] => {
  if (!raw) return []
  return raw
    .split(/[、，,；;]+/)
    .map(item => item.trim())
    .filter(Boolean)
}

/**
 * 解析 TSV 格式的成语词库文本（每行 7 列：成语\t拼音\t释义\t出处\t例句\t近义词\t反义词）。
 * 自动跳过空行和表头行，并按成语去重。
 */
export function parseIdiomsTsv(raw: string): IdiomEntry[] {
  const entries: IdiomEntry[] = []
  const seen = new Set<string>()
  const lines = raw.replace(/^\uFEFF/, '').split(/\r?\n/)

  for (const line of lines) {
    const trimmedLine = line.trim()
    if (!trimmedLine) continue

    const cols = line.split('\t')
    const word = (cols[0] ?? '').trim()
    if (!word) continue

    // 跳过 TSV 表头
    if (entries.length === 0 && word === HEADER_FIRST_COLUMN) {
      continue
    }

    if (seen.has(word)) continue
    seen.add(word)

    entries.push({
      word,
      pinyin: (cols[1] ?? '').trim(),
      explanation: (cols[2] ?? '').trim(),
      derivation: (cols[3] ?? '').trim(),
      example: (cols[4] ?? '').trim(),
      synonyms: splitRelatedWords((cols[5] ?? '').trim()),
      antonyms: splitRelatedWords((cols[6] ?? '').trim()),
    })
  }

  return entries
}

/**
 * 从词池中随机抽取一条尚未出现在 seenWords 中的成语。
 * 若全部已浏览或词池为空，返回 null。
 */
export function pickRandomUnseenIdiom(
  pool: IdiomEntry[],
  seenWords: ReadonlySet<string>,
  randomFn: () => number = Math.random,
): IdiomEntry | null {
  const candidates = pool.filter(item => !seenWords.has(item.word))
  if (candidates.length === 0) return null
  const idx = Math.floor(randomFn() * candidates.length)
  return candidates[idx] ?? null
}
