import { Compartment, EditorState, Prec, type Extension } from '@codemirror/state'
import { EditorView, drawSelection, highlightActiveLine, keymap, lineNumbers } from '@codemirror/view'
import { defaultKeymap, history, historyKeymap, indentWithTab, toggleComment } from '@codemirror/commands'
import { indentUnit, bracketMatching } from '@codemirror/language'
import { completionKeymap, completionStatus } from '@codemirror/autocomplete'
import { lintKeymap } from '@codemirror/lint'
import { ammicLanguage } from './syntax'
import { playingField, playingTheme } from './playing'
import { revisionField } from './revmap'
import { spiralPlugin, spiralTheme } from './spiral'
import { ammicAutocomplete } from './complete'
import { weightHover } from './hover'
import { ammicLinter } from './lint'
import type { CompileResult } from '../language/types'

export const gutterCompartment = new Compartment()

export type EditorHooks = {
  run: () => void
  save: () => void
  saveAs: () => void
  open: () => void
  /** Esc: thoát trình diễn, nếu không thì Stop. */
  escape: () => void
  onDocChanged: (doc: string) => void
  compile: (src: string, rev: number) => Promise<CompileResult>
  onLint: (source: string, result: CompileResult) => void
  getBpm: () => number
  lineNumbers: boolean
}

const theme = EditorView.theme(
  {
    '&': { color: '#D4D4D4', backgroundColor: 'transparent', height: '100%', fontSize: 'var(--editor-font, 16px)' },
    '.cm-scroller': {
      fontFamily: 'var(--mono)',
      lineHeight: '1.5',
      fontVariantLigatures: 'none',
      fontFeatureSettings: '"liga" 0, "calt" 0',
      padding: 'var(--editor-pad-top, 24px) 0 var(--editor-pad-bottom, 24px) 0',
    },
    '.cm-content': {
      padding: '0 var(--editor-pad-right, 24px) 0 var(--editor-pad-left, 24px)',
      caretColor: '#AEAFAD',
    },
    '.cm-line': { padding: '0' },
    '&.cm-focused': { outline: 'none' },
    '.cm-cursor': { borderLeftColor: '#AEAFAD', borderLeftWidth: '2px' },
    '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, ::selection': { backgroundColor: '#264F78 !important' },
    '.cm-activeLine': { backgroundColor: 'rgba(255,255,255,0.03)' },
    '.cm-gutters': { backgroundColor: 'transparent', color: '#5a5a5a', border: 'none' },
    '.cm-tooltip': { backgroundColor: '#252526', color: '#ddd', border: '1px solid #3c3c3c', borderRadius: '6px' },
    '.cm-tooltip-autocomplete ul li[aria-selected]': { backgroundColor: '#04395E', color: '#fff' },
    '.cm-weight-tip': { padding: '4px 8px', fontFamily: 'var(--mono)', fontSize: '13px' },
    '.cm-diagnostic-error': { borderLeft: '3px solid #f14c4c' },
    '.cm-lintRange-error': {
      backgroundImage: 'none',
      textDecoration: 'underline wavy #f14c4c',
      textDecorationSkipInk: 'none',
      textUnderlineOffset: '3px',
    },
  },
  { dark: true },
)

export function createEditorState(doc: string, hooks: EditorHooks): EditorState {
  const exts: Extension[] = [
    Prec.highest(
      keymap.of([
        { key: 'Mod-Enter', run: () => (hooks.run(), true), preventDefault: true },
        { key: 'Mod-s', run: () => (hooks.save(), true), preventDefault: true },
        { key: 'Mod-Shift-s', run: () => (hooks.saveAs(), true), preventDefault: true },
        { key: 'Mod-o', run: () => (hooks.open(), true), preventDefault: true },
        {
          key: 'Escape',
          run: (view) => {
            // Esc đầu tiên đóng popup gợi ý nếu đang mở.
            if (completionStatus(view.state) === 'active') return false
            hooks.escape()
            return true
          },
        },
        { key: 'Mod-/', run: toggleComment, preventDefault: true },
      ]),
    ),
    gutterCompartment.of(hooks.lineNumbers ? lineNumbers() : []),
    history(),
    drawSelection(),
    highlightActiveLine(),
    bracketMatching(),
    EditorState.tabSize.of(2),
    indentUnit.of('  '),
    EditorView.lineWrapping,
    ammicLanguage(),
    ammicAutocomplete(),
    weightHover(hooks.getBpm),
    ammicLinter(hooks.compile, hooks.onLint),
    keymap.of([...completionKeymap, ...lintKeymap, ...historyKeymap, indentWithTab, ...defaultKeymap]),
    revisionField,
    playingField,
    playingTheme,
    spiralPlugin,
    spiralTheme,
    theme,
    EditorView.contentAttributes.of({ 'aria-label': 'Mã Ammic', spellcheck: 'false', autocapitalize: 'off', autocorrect: 'off' }),
    EditorView.updateListener.of((u) => {
      if (u.docChanged) hooks.onDocChanged(u.state.doc.toString())
    }),
  ]
  return EditorState.create({ doc, extensions: exts })
}

export function setLineNumbers(view: EditorView, on: boolean) {
  view.dispatch({ effects: gutterCompartment.reconfigure(on ? lineNumbers() : []) })
}
