import { joinGitFilePath } from '@/lib/path'
import { acquireEditorFileOperation } from '@/lib/editor/file-operations/editor-file-operation-owner'
import { createNonSecureContextUuid } from '../../../../../../shared/identifiers/non-secure-context-uuid'
import { useAppStore } from '@/store'
import type { OpenFile } from '@/store/slices/editor/types/open-file'
import {
  resolveWorktreeRoot,
  type ReviewNavigation
} from '@/lib/editor/navigation/monaco-navigation-context'
import { openSameFileNavigationJump } from '@/lib/editor/navigation/monaco-navigation-history-controller'
import { gitDiffEncodingFromSettings } from '@/runtime/source-control/git/runtime-git-diff-client'
import { readRuntimeDirectory } from '@/runtime/files/reads/runtime-directory-read'
import { fetchCombinedDiffSection } from '../load-sections/fetch-combined-diff-section'
import { createReviewDefinitionContext, type ReviewSide } from './review-definition-host'

// Single-file comparisons have no tree to reveal. Keep other files in a versioned Peek.
export function singleDiffNavigation(
  file: OpenFile | undefined,
  side: ReviewSide
): ReviewNavigation | undefined {
  if (!file || !file.relativePath || (file.mode !== 'diff' && file.mode !== 'edit')) {
    return undefined
  }
  const source = file.mode === 'edit' ? 'changes' : file.diffSource
  if (!source || ((source === 'unstaged' || source === 'changes') && side === 'modified')) {
    return undefined
  }
  const branchCompare = file.branchCompare ?? null
  const commitCompare = file.commitCompare ?? null
  const readIndex = source === 'unstaged' && side === 'original'
  const path = (
    side === 'original' ? (file.branchOldPath ?? file.relativePath) : file.relativePath
  ).replaceAll('\\', '/')
  const root = resolveWorktreeRoot(file.worktreeId, file.filePath, file.relativePath)
  if (!root) {
    return undefined
  }
  const operationFor = (relativePath: string) => {
    const operation = acquireEditorFileOperation(useAppStore.getState, file, {
      filePath: joinGitFilePath(root, relativePath),
      worktreePath: root
    })
    return { ...operation, context: { ...operation.context, worktreePath: root } }
  }
  let active: string
  return {
    resolve(signal) {
      active = createNonSecureContextUuid()
      return createReviewDefinitionContext({
        worktreeId: active,
        relativePath: path,
        signal,
        dependency: async (candidate) => {
          if (
            (source === 'commit' && !commitCompare) ||
            (source === 'branch' &&
              (!branchCompare?.mergeBase || !branchCompare.baseOid || !branchCompare.headOid))
          ) {
            return null
          }
          const { result } = await fetchCombinedDiffSection({
            file,
            branchCompare,
            commitCompare,
            isAllMode: false,
            isBranchMode: source === 'branch',
            isCommitMode: source === 'commit',
            entry: { path: candidate, status: 'modified', area: 'staged' },
            operation: operationFor(candidate),
            encoding: gitDiffEncodingFromSettings(useAppStore.getState().settings)
          })
          if (result.kind !== 'text' || result.largeDiffRenderLimit?.limited) {
            return null
          }
          return readIndex || side === 'modified' ? result.modifiedContent : result.originalContent
        },
        // Only borrow names from the checkout. Read every definition from the selected revision.
        listSiblings: async () => {
          const parent = path.split('/').slice(0, -1).join('/')
          const operation = operationFor(file.relativePath)
          const files = await readRuntimeDirectory(operation.context, joinGitFilePath(root, parent))
          operation.assertCurrent()
          return files.filter((item) => !item.isDirectory).map((item) => item.name)
        }
      })
    },
    open(editor, target) {
      if (target.worktreeId === file.worktreeId) {
        openSameFileNavigationJump(editor, { lineNumber: target.line, column: target.column })
      } else if (target.worktreeId === active) {
        return 'peek'
      }
      return undefined
    }
  }
}
