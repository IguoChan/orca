import { expect, it } from 'vitest'
import { resolveSymbolDefinitions } from '@/lib/editor/navigation/symbol-definition-resolver'
import type { DiffSection } from '../../diff/sections/diff-section-types'
import { createReviewDefinitionContext, reviewFilesForSide } from './review-definition-host'

it('resolves a renamed import against the selected revision even with a same-name working copy', async () => {
  const originalContent = 'export function quota() {}'
  const modifiedContent = '\nexport function quota() {}'
  const section: DiffSection = {
    key: 'combined-branch:new.ts',
    path: 'new.ts',
    oldPath: 'old.ts',
    status: 'renamed',
    originalContent,
    modifiedContent,
    collapsed: false,
    dirty: false,
    loading: false,
    largeDiffRenderLimit: null,
    diffResult: {
      kind: 'text',
      originalContent,
      modifiedContent,
      originalIsBinary: false,
      modifiedIsBinary: false
    }
  }
  const sections = [
    section,
    {
      ...section,
      key: 'unstaged:old.ts',
      path: 'old.ts',
      status: 'modified',
      area: 'unstaged' as const,
      oldPath: undefined,
      originalContent: '\n\nexport function quota() {}',
      modifiedContent: '\n\n\nexport function quota() {}'
    }
  ]
  const signal = new AbortController().signal
  const ctx = createReviewDefinitionContext({
    worktreeId: 'branch-base',
    relativePath: 'caller.ts',
    signal,
    tree: {
      sections,
      files: reviewFilesForSide(sections, section, 'original'),
      load: async () => null
    }
  })
  const results = await resolveSymbolDefinitions(
    {
      worktreeId: ctx.worktreeId,
      worktreePath: ctx.worktreePath,
      filePath: ctx.filePath,
      relativePath: ctx.relativePath,
      languageId: 'typescript',
      sourceText: "import { quota } from './old'\nquota()",
      lineText: 'quota()',
      lineNumber: 2,
      column: 2,
      symbolName: 'quota',
      signal
    },
    ctx.host
  )
  expect(results.map(({ relativePath, line, column }) => [relativePath, line, column])).toEqual([
    ['old.ts', 1, 17]
  ])
})
