import { normalizePosixUnderRoot } from '@/lib/editor/navigation/import-candidate-paths'
import { resolveGrammarForFile } from '@/lib/editor/navigation/language-grammar-registry'
import type { ResolvedEditorNavContext } from '@/lib/editor/navigation/monaco-navigation-providers'
import { MAX_PARSE_BYTES } from '@/lib/editor/navigation/tree-sitter-runtime'
import type { DiffSection } from '../../diff/sections/diff-section-types'

export type ReviewSide = 'original' | 'modified'
export type ReviewFile = { index: number; side: ReviewSide; path: string; key: string }
export type ReadDependency = (path: string) => Promise<string | null>
export type ReadReviewFile = (file: ReviewFile) => Promise<string | null>

// The resolver needs an absolute root, but a PR need not have a checkout.
const ROOT = '/review'
const MAX_COLD_READS = 8

export function reviewPath(section: DiffSection, side: ReviewSide): string | null {
  if (side === 'modified') {
    return section.status === 'deleted' ? null : section.path
  }
  if (section.status === 'added' || section.status === 'untracked') {
    return null
  }
  return section.oldPath ?? section.path
}

function version(section: DiffSection, side: ReviewSide): string {
  if (!section.area) {
    return side
  }
  if (section.area === 'staged') {
    return side === 'original' ? 'head' : 'index'
  }
  return side === 'original' ? 'index' : 'working'
}

export function reviewFilesForSide(
  sections: readonly DiffSection[],
  source: DiffSection,
  side: ReviewSide
): Map<string, ReviewFile> {
  const files = new Map<string, ReviewFile>()
  const wanted = version(source, side)
  for (const [index, section] of sections.entries()) {
    const targetSide = version(section, 'original') === wanted ? 'original' : 'modified'
    if (version(section, targetSide) !== wanted) {
      continue
    }
    const path = reviewPath(section, targetSide)
    if (path && (!files.has(path) || targetSide === side)) {
      files.set(path, { index, side: targetSide, path, key: section.key })
    }
  }
  return files
}

export function createReviewDefinitionContext({
  worktreeId,
  relativePath,
  tree,
  signal,
  dependency,
  listSiblings
}: {
  worktreeId: string
  relativePath: string
  tree?: {
    sections: readonly DiffSection[]
    files: ReadonlyMap<string, ReviewFile>
    load: ReadReviewFile
  }
  signal: AbortSignal
  dependency?: ReadDependency
  listSiblings?: () => Promise<string[]>
}): ResolvedEditorNavContext {
  const files = tree?.files ?? new Map<string, ReviewFile>()
  const readCache = new Map<string, string>()
  const reads = new Map<string, Promise<{ content: string } | null>>()
  let remaining = MAX_COLD_READS
  let probes = 4
  const lookup = (path: string) =>
    path.startsWith(`${ROOT}/`) ? files.get(path.slice(ROOT.length + 1)) : undefined
  async function read(path: string): Promise<{ content: string } | null> {
    const file = lookup(path)
    if (signal.aborted) {
      return null
    }
    if (!file || !tree) {
      const candidate = path.slice(ROOT.length + 1)
      if (
        !dependency ||
        probes <= 0 ||
        !path.startsWith(`${ROOT}/`) ||
        normalizePosixUnderRoot(candidate) !== candidate ||
        candidate.split('/').some((part) => part.startsWith('.') || part.includes(':')) ||
        !resolveGrammarForFile(candidate)
      ) {
        return null
      }
      probes--
      const content = await dependency(candidate).catch(() => null)
      return store(path, content)
    }
    const section = tree.sections[file.index]
    if (
      section.error ||
      section.largeDiffRenderLimit?.limited ||
      section.loadOnDemand ||
      section.diffResult?.kind === 'binary'
    ) {
      return null
    }
    if (section.diffResult || section.dirty) {
      return store(
        path,
        file.side === 'original' ? section.originalContent : section.modifiedContent
      )
    }
    if (remaining <= 0) {
      return null
    }
    remaining--
    return store(path, await tree.load(file).catch(() => null))
  }

  function store(path: string, content: string | null) {
    if (!content || content.length > MAX_PARSE_BYTES || signal.aborted) {
      return null
    }
    readCache.set(path, content)
    return { content }
  }

  function readFile(path: string) {
    const result = reads.get(path) ?? read(path)
    reads.set(path, result)
    return result
  }

  return {
    worktreeId,
    worktreePath: ROOT,
    relativePath,
    filePath: `${ROOT}/${relativePath}`,
    runtimeEnvironmentId: null,
    readCache,
    host: {
      readFile,
      pathsExist: async (paths) => {
        const matches = paths.map((path) => Boolean(lookup(path)))
        if (dependency && !matches.includes(true)) {
          for (const [index, path] of paths.entries()) {
            if (signal.aborted || probes <= 0) {
              break
            }
            if (await readFile(path)) {
              matches[index] = true
              break
            }
          }
        }
        return matches
      },
      listDir: async (dir) => {
        const entries: { name: string; isDirectory: boolean }[] = []
        for (const path of files.keys()) {
          const slash = path.lastIndexOf('/')
          const parent = slash === -1 ? ROOT : `${ROOT}/${path.slice(0, slash)}`
          if (parent === dir) {
            entries.push({ name: path.slice(slash + 1), isDirectory: false })
          }
        }
        const siblingDir = relativePath.split('/').slice(0, -1).join('/')
        if (
          listSiblings &&
          !signal.aborted &&
          dir === (siblingDir ? `${ROOT}/${siblingDir}` : ROOT)
        ) {
          const known = new Set(entries.map((entry) => entry.name))
          const hints = await listSiblings().catch(() => [])
          for (const name of hints) {
            if (!known.has(name)) {
              entries.push({ name, isDirectory: false })
            }
          }
        }
        return entries
      },
      // Let the resolver rank same-language candidates before spending the read budget.
      searchFiles: async () => ({
        files: Array.from(files.keys(), (path) => ({
          relativePath: path,
          filePath: `${ROOT}/${path}`,
          matches: []
        })),
        totalMatches: 0,
        truncated: false
      })
    }
  }
}
