import { createNonSecureContextUuid } from '../../../../../../shared/identifiers/non-secure-context-uuid'
import { useLayoutEffect, useMemo, useRef } from 'react'
import type { editor } from 'monaco-editor'
import { installMonacoHistoryShortcuts } from '../../commands/editor-navigation-shortcuts'
import {
  registerNavigationModelContext,
  type PendingCrossFileTarget
} from '@/lib/editor/navigation/monaco-navigation-context'
import {
  EditorNavigationHistory,
  type EditorNavigationLocation
} from '@/lib/editor/navigation/navigation-history'
import { COMBINED_DIFF_VIEWPORT_SELECTOR } from '../scroll-viewport/combined-diff-viewport'
import type { DiffSection } from '../../diff/sections/diff-section-types'
import {
  createReviewDefinitionContext,
  reviewFilesForSide,
  reviewPath,
  type ReadReviewFile,
  type ReviewSide
} from './review-definition-host'

type ReviewView = {
  sections: readonly DiffSection[]
  navigate: (index: number) => void
  load: ReadReviewFile
  dependency?: (section: DiffSection, side: ReviewSide, path: string) => Promise<string | null>
  listSiblings?: (path: string) => Promise<string[]>
  visible?: boolean
  sideBySide?: boolean
}

type Jump = {
  destination: EditorNavigationLocation
  origin?: EditorNavigationLocation
  matchLength: number
  expected?: string
}

function cursorOffset(pane: editor.ICodeEditor, lineNumber: number, column: number) {
  const node = pane.getContainerDomNode()
  const viewport = node.closest<HTMLElement>(COMBINED_DIFF_VIEWPORT_SELECTOR)
  const cursor = pane.getScrolledVisiblePosition({ lineNumber, column })
  if (!viewport || !cursor) {
    return null
  }
  const offset =
    node.getBoundingClientRect().top + cursor.top - viewport.getBoundingClientRect().top
  return { viewport, offset }
}

function createReviewNavigation(revision: string, current: () => ReviewView) {
  const scope = createNonSecureContextUuid()
  const history = new EditorNavigationHistory()
  const editors = new Map<string, editor.IStandaloneDiffEditor>()
  let pending: Jump | undefined
  let request = 0
  let frame = 0
  let observer: ResizeObserver | undefined
  let interaction: AbortController | undefined

  function cancel(): void {
    request++
    pending = undefined
    cancelAnimationFrame(frame)
    observer?.disconnect()
    observer = undefined
    interaction?.abort()
    interaction = undefined
  }

  function apply(): void {
    const jump = pending
    if (!jump || current().visible === false) {
      return
    }
    const { destination, origin, matchLength } = jump
    const { filePath: key, diffSide, line, column } = destination
    const diff = editors.get(key)
    if (!diff || diff.getLineChanges() === null) {
      return
    }
    const pane = diffSide === 'original' ? diff.getOriginalEditor() : diff.getModifiedEditor()
    const model = pane.getModel()
    if (!model || !pane.getContainerDomNode().getClientRects().length) {
      return
    }
    pending = undefined
    if (
      jump.expected !== undefined &&
      model.getValue().replaceAll('\r\n', '\n') !== jump.expected
    ) {
      return
    }
    if (origin) {
      history.record(origin)
      history.record(destination, { forceNewEntry: true })
    }
    pane.setSelection({
      selectionStartLineNumber: line,
      selectionStartColumn: column + matchLength,
      positionLineNumber: line,
      positionColumn: column
    })
    pane.revealPositionInCenterIfOutsideViewport({ lineNumber: line, column })
    pane.focus()
    // The cursor opens unchanged regions. The outer virtualizer measures their new height next frame.
    function align(): void {
      if (editors.get(key) !== diff || current().visible === false) {
        return
      }
      const cursor = cursorOffset(pane, line, column)
      if (cursor) {
        const { viewport, offset } = cursor
        viewport.scrollTop += offset - (destination.viewportOffset ?? viewport.clientHeight / 2)
      }
    }
    const node = pane.getContainerDomNode()
    const viewport = node.closest<HTMLElement>(COMBINED_DIFF_VIEWPORT_SELECTOR)
    const measured = new ResizeObserver(() => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(align)
    })
    observer = measured
    measured.observe(node)
    if (viewport?.firstElementChild) {
      measured.observe(viewport.firstElementChild)
    }
    frame = requestAnimationFrame(align)
    const listeners = interaction
    window.setTimeout(() => {
      measured.disconnect()
      listeners?.abort()
    }, 600)
  }

  function reveal(jump: Jump, index: number): void {
    cancel()
    interaction = new AbortController()
    for (const event of ['pointerdown', 'wheel', 'keydown']) {
      window.addEventListener(event, cancel, {
        capture: true,
        passive: true,
        signal: interaction.signal
      })
    }
    pending = jump
    current().navigate(index)
    frame = requestAnimationFrame(apply)
  }

  function bindPane(pane: editor.ICodeEditor, section: DiffSection, side: ReviewSide) {
    const relativePath = reviewPath(section, side)
    if (!relativePath) {
      return () => {}
    }
    function location(): EditorNavigationLocation | null {
      const pos = pane.getPosition()
      if (!pos || !relativePath) {
        return null
      }
      return {
        worktreeId: scope,
        filePath: section.key,
        relativePath,
        runtimeEnvironmentId: null,
        mode: 'diff',
        diffSide: side,
        line: pos.lineNumber,
        column: pos.column,
        viewportOffset: cursorOffset(pane, pos.lineNumber, pos.column)?.offset
      }
    }

    function open(
      source: editor.ICodeEditor,
      target: PendingCrossFileTarget,
      expected?: string
    ): void | 'peek' {
      const origin = location()
      if (
        !origin ||
        source !== pane ||
        current().visible === false ||
        (target.worktreeId !== scope && target.worktreeId !== `${scope}:${request}`)
      ) {
        return
      }
      const file = reviewFilesForSide(current().sections, section, side).get(target.relativePath)
      // The index can be the right pane of staged changes or the left pane of unstaged changes.
      if (
        !file ||
        (side !== file.side && file.side === 'original' && current().sideBySide === false)
      ) {
        return 'peek'
      }
      reveal(
        {
          destination: {
            worktreeId: scope,
            filePath: file.key,
            relativePath: file.path,
            runtimeEnvironmentId: null,
            mode: 'diff',
            diffSide: file.side,
            line: target.line,
            column: target.column
          },
          origin,
          expected,
          matchLength: target.matchLength
        },
        file.index
      )
    }

    const register = () => {
      const model = pane.getModel()
      return (
        model &&
        registerNavigationModelContext(model.uri.toString(), {
          worktreeId: scope,
          filePath: section.key,
          relativePath,
          mode: 'diff',
          diffSide: side,
          review: {
            resolve(signal) {
              cancel()
              const { sections, load, dependency, listSiblings } = current()
              return createReviewDefinitionContext({
                worktreeId: `${scope}:${request}`,
                relativePath,
                tree: { files: reviewFilesForSide(sections, section, side), sections, load },
                signal,
                dependency: dependency ? (path) => dependency(section, side, path) : undefined,
                listSiblings: listSiblings ? () => listSiblings(relativePath) : undefined
              })
            },
            open
          }
        })
      )
    }
    let unregister = register()
    const swap = pane.onDidChangeModel(() => {
      unregister?.()
      unregister = register()
    })
    const removeHistory = installMonacoHistoryShortcuts(pane, (direction) => {
      const destination = history[direction](scope, location())
      if (!destination) {
        return false
      }
      const index = current().sections.findIndex((item) => item.key === destination.filePath)
      if (index === -1) {
        return false
      }
      reveal({ destination, matchLength: 0 }, index)
      return true
    })
    return () => {
      removeHistory()
      swap.dispose()
      unregister?.()
    }
  }

  function bind(diff: editor.IStandaloneDiffEditor, section: DiffSection): () => void {
    editors.set(section.key, diff)
    const original = bindPane(diff.getOriginalEditor(), section, 'original')
    const modified = bindPane(diff.getModifiedEditor(), section, 'modified')
    const update = diff.onDidUpdateDiff(apply)
    apply()
    return () => {
      update.dispose()
      original()
      modified()
      if (editors.get(section.key) === diff) {
        editors.delete(section.key)
      }
    }
  }
  return { scope, revision, bind, cancel }
}

export type ReviewNavigationController = ReturnType<typeof createReviewNavigation>

export function useReviewNavigation(
  revision: string,
  view: ReviewView
): ReviewNavigationController {
  const latest = useRef(view)
  useLayoutEffect(() => {
    latest.current = view
  })
  const navigation = useMemo(
    () => createReviewNavigation(revision, () => latest.current),
    [revision]
  )
  useLayoutEffect(() => navigation.cancel, [navigation, view.visible])
  return navigation
}
