import { joinGitFilePath } from '@/lib/path'
import { readWorktreeFileContent } from '@/runtime/files/reads/runtime-file-read-client'
import { readRuntimeDirectory } from '@/runtime/files/reads/runtime-directory-read'
import { acquireCombinedDiffSectionOperation } from '../load-sections/combined-diff-section-connection'
import { fetchCombinedDiffSection } from '../load-sections/fetch-combined-diff-section'
import { gitDiffEncodingFromSettings } from '@/runtime/source-control/git/runtime-git-diff-client'
import { getLargeDiffRenderLimit } from '../../../../../../shared/source-control/diff/large-diff-render-limit'
import type { OpenFile } from '@/store/slices/editor/types/open-file'
import { useAppStore } from '@/store'
import type { CombinedDiffEntrySet } from '../resolve-changes/use-combined-diff-entry-set'
import type { DiffSection } from '../../diff/sections/diff-section-types'
import type { CombinedDiffFileTreeEntry } from '../resolve-changes/combined-diff-section-identity'
import type { ReviewSide } from './review-definition-host'

export function createGitReviewReader(file: OpenFile, entrySet: CombinedDiffEntrySet) {
  async function read(entry: CombinedDiffFileTreeEntry, side: ReviewSide) {
    if (
      !('area' in entry) &&
      !(entrySet.isCommitMode ? entrySet.commitCompare : entrySet.branchCompare)
    ) {
      return null
    }
    const { result } = await fetchCombinedDiffSection({
      ...entrySet,
      entry,
      file,
      encoding: gitDiffEncodingFromSettings(useAppStore.getState().settings)
    })
    if (
      result.kind !== 'text' ||
      (result.largeDiffRenderLimit ?? getLargeDiffRenderLimit(result)).limited
    ) {
      return null
    }
    return side === 'original' ? result.originalContent : result.modifiedContent
  }
  return {
    load: ({ index, side }: { index: number; side: ReviewSide }) =>
      read(entrySet.entries[index], side),
    async listSiblings(path: string) {
      const operation = acquireCombinedDiffSectionOperation(file, path)
      const dir = path.split('/').slice(0, -1).join('/')
      const items = await readRuntimeDirectory(
        operation.context,
        joinGitFilePath(file.filePath, dir)
      )
      operation.assertCurrent()
      return items.filter((item) => !item.isDirectory).map((item) => item.name)
    },
    async dependency(section: DiffSection, side: ReviewSide, path: string) {
      if (!section.area) {
        return read({ path, status: 'modified' }, side)
      }
      if (section.area !== 'staged' && side === 'modified') {
        const operation = acquireCombinedDiffSectionOperation(file, path)
        const result = await readWorktreeFileContent(
          operation.context,
          joinGitFilePath(file.filePath, path)
        )
        operation.assertCurrent()
        return result.isBinary ? null : result.content
      }
      return read(
        { path, area: 'staged', status: 'modified' },
        section.area === 'staged' ? side : 'modified'
      )
    }
  }
}
