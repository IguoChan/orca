import React from 'react'
import { getCombinedDiffFileTreeSectionKey } from '../resolve-changes/combined-diff-section-identity'
import { VirtualizedList } from '@/components/ui/virtualized-list'
import type {
  CombinedDiffFileTreeEntry,
  CombinedDiffFileTreeMode
} from '../resolve-changes/combined-diff-section-identity'
import {
  CombinedDiffFileTreeRow,
  COMBINED_DIFF_TREE_ROW_HEIGHT_PX
} from './combined-diff-file-tree-row'
import type { CombinedDiffTreeNode } from './combined-diff-file-tree-model'

/** Window large reviews; keep small trees in natural flow to preserve their markup. */
export function CombinedDiffFileTreeRows({
  rows,
  mode,
  worktreePath,
  sourceWorkspaceId,
  activeSectionKey,
  sectionIndexByKey,
  collapsedDirectoryKeys,
  visibleFileCounts,
  scrollElement,
  onToggleDirectory,
  onNavigate
}: {
  rows: readonly CombinedDiffTreeNode[]
  mode: CombinedDiffFileTreeMode
  worktreePath: string
  sourceWorkspaceId?: string
  activeSectionKey: string | null
  sectionIndexByKey: ReadonlyMap<string, number>
  collapsedDirectoryKeys: ReadonlySet<string>
  visibleFileCounts: ReadonlyMap<string, number> | undefined
  scrollElement: HTMLDivElement | null
  onToggleDirectory: (key: string) => void
  onNavigate: (entry: CombinedDiffFileTreeEntry) => void
}): React.JSX.Element {
  const activeRowKey = activeSectionKey
    ? rows.find(
        (node) =>
          node.type === 'file' &&
          getCombinedDiffFileTreeSectionKey(mode, node.entry) === activeSectionKey
      )?.key
    : undefined
  React.useLayoutEffect(() => {
    if (!activeRowKey || !scrollElement) {
      return
    }
    const row = scrollElement.querySelector<HTMLElement>(
      `[data-list-fold-key="${CSS.escape(activeRowKey)}"]`
    )
    if (row) {
      const bounds = row.getBoundingClientRect()
      const view = scrollElement.getBoundingClientRect()
      scrollElement.scrollBy({
        top: Math.min(0, bounds.top - view.top) + Math.max(0, bounds.bottom - view.bottom)
      })
    }
  }, [activeRowKey, scrollElement])
  return (
    <VirtualizedList
      activeRowKey={activeRowKey}
      revealActiveRowOnKeyChangeOnly
      rows={rows}
      scrollElement={scrollElement}
      estimateRowHeightPx={COMBINED_DIFF_TREE_ROW_HEIGHT_PX}
      getRowKey={(node) => node.key}
      renderRow={(node) => (
        <CombinedDiffFileTreeRow
          key={node.key}
          node={node}
          mode={mode}
          worktreePath={worktreePath}
          sourceWorkspaceId={sourceWorkspaceId}
          activeSectionKey={activeSectionKey}
          sectionIndexByKey={sectionIndexByKey}
          isCollapsed={collapsedDirectoryKeys.has(node.key)}
          visibleFileCount={visibleFileCounts?.get(node.key)}
          onToggleDirectory={onToggleDirectory}
          onNavigate={onNavigate}
        />
      )}
    />
  )
}
