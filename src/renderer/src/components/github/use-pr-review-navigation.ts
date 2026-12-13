import { useCallback, type RefObject } from 'react'
import type { Virtualizer } from '@tanstack/react-virtual'
import { handleCombinedDiffFileTreeNavigation } from '../editor/combined-diff/browse-files/combined-diff-file-tree-navigation'
import type { CombinedDiffFileTreeEntry } from '../editor/combined-diff/resolve-changes/combined-diff-section-identity'
import type { DiffSection } from '../editor/diff/sections/diff-section-types'
import { useReviewNavigation } from '../editor/combined-diff/navigation/use-review-navigation'
import {
  getPRFileContentsRenderLimit,
  type PRFilesCombinedDiffViewerProps
} from './pr-file-diff-mapping'
import type { loadPRFileContents } from '../pull-request-page/cache/file-content'
import { withDiffSectionLoadTimeout } from '../editor/combined-diff/load-sections/combined-diff-section-load-timeout'

export function usePRReviewNavigation({
  signature,
  sections,
  entries,
  sectionsRef,
  sectionIndexByKey,
  toggleSection,
  virtualizer,
  setActiveTreeSectionKey,
  fileByPath,
  loadContents,
  source
}: {
  signature: string
  sections: DiffSection[]
  entries: CombinedDiffFileTreeEntry[]
  sectionsRef: RefObject<DiffSection[]>
  sectionIndexByKey: ReadonlyMap<string, number>
  toggleSection: (index: number) => void
  virtualizer: Virtualizer<HTMLDivElement, Element>
  setActiveTreeSectionKey: (key: string | null) => void
  fileByPath: ReadonlyMap<string, PRFilesCombinedDiffViewerProps['files'][number]>
  loadContents: typeof loadPRFileContents
  source: Pick<
    PRFilesCombinedDiffViewerProps,
    'repoId' | 'repoPath' | 'prNumber' | 'prRepo' | 'sourceContext' | 'headSha' | 'baseSha'
  >
}) {
  const handleTreeNavigate = useCallback(
    (entry: CombinedDiffFileTreeEntry) => {
      const navigatedIndex = handleCombinedDiffFileTreeNavigation({
        mode: 'commit',
        entry,
        sections: sectionsRef.current,
        sectionIndexByKey,
        toggleSection,
        scrollToIndex: (index) => virtualizer.scrollToIndex(index, { align: 'start' })
      })
      if (navigatedIndex !== null) {
        setActiveTreeSectionKey(sectionsRef.current[navigatedIndex]?.key ?? null)
      }
    },
    [sectionsRef, sectionIndexByKey, setActiveTreeSectionKey, toggleSection, virtualizer]
  )

  const navigation = useReviewNavigation(signature, {
    sections,
    navigate: (index) => handleTreeNavigate(entries[index]),
    load: async ({ index, side }) => {
      const file = fileByPath.get(entries[index].path)
      const { headSha, baseSha } = source
      if (!file || file.isBinary || !headSha || !baseSha) {
        return null
      }
      const contents = await withDiffSectionLoadTimeout(
        loadContents({ ...source, file, headSha, baseSha })
      )
      if (
        contents.originalIsBinary ||
        contents.modifiedIsBinary ||
        getPRFileContentsRenderLimit(contents).limited
      ) {
        return null
      }
      return contents[side]
    }
  })
  return { navigation, handleTreeNavigate }
}
