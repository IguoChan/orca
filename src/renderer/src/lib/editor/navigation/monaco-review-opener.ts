import type * as Monaco from 'monaco-editor'
import { getNavigationModelContext, type PendingCrossFileTarget } from './monaco-navigation-context'
import { extractTargetCoords } from './monaco-navigation-history-controller'

export function createReviewOpener(monaco: typeof Monaco) {
  const peekTargets = new WeakMap<Monaco.editor.ITextModel, Monaco.languages.Location>()
  function openReviewTarget(
    source: Monaco.editor.ICodeEditor,
    resource: Monaco.Uri,
    target: PendingCrossFileTarget | undefined,
    selectionOrPosition?: Monaco.IRange | Monaco.IPosition
  ): boolean {
    const resourceKey = resource.toString()
    const model = source.getModel()
    const context = model && getNavigationModelContext(model.uri.toString())
    if (model && context?.review) {
      if (model.uri.toString() === resourceKey && selectionOrPosition) {
        context.review.open(source, {
          filePath: context.filePath,
          relativePath: context.relativePath,
          worktreeId: context.worktreeId,
          runtimeEnvironmentId: null,
          review: true,
          ...extractTargetCoords(selectionOrPosition, { line: 1, column: 1, matchLength: 0 })
        })
      } else if (target?.review) {
        const coords = extractTargetCoords(selectionOrPosition, target)
        const preview = monaco.editor.getModel(resource)
        const action = context.review.open(
          source,
          { ...target, ...coords },
          preview?.getValue(monaco.editor.EndOfLinePreference.LF)
        )
        if (action === 'peek' && preview) {
          const { line, column, matchLength } = coords
          peekTargets.set(model, {
            uri: resource,
            range: new monaco.Range(line, column, line, column + matchLength)
          })
          source.trigger('orca', 'editor.action.peekDefinition', {})
          queueMicrotask(() => peekTargets.delete(model))
        }
      }
      return true
    }
    if (target?.review) {
      return true
    }
    return false
  }
  return { openReviewTarget, peekTargets }
}
