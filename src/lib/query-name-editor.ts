import {
  Decoration, EditorState, EditorView, Prec, ViewPlugin, WidgetType, keymap,
  type DecorationSet, type Extension, type Range, type ViewUpdate,
} from '@uiw/react-codemirror';
import { queryNameChanges, queryNameLabels, type QueryNameCatalog } from '@/lib/query-names';

class NameWidget extends WidgetType {
  constructor(readonly label: string, readonly detail: string, readonly kind: string) { super(); }
  eq(other: NameWidget) { return other.label === this.label && other.detail === this.detail && other.kind === this.kind; }
  toDOM() {
    const span = document.createElement('span');
    span.className = `cm-query-name cm-query-name-${this.kind}`;
    span.textContent = `"${this.label}"`;
    span.title = this.detail;
    return span;
  }
  ignoreEvent() { return false; }
}

function decorate(doc: string, catalog: QueryNameCatalog): DecorationSet {
  const ranges: Range<Decoration>[] = queryNameLabels(doc, catalog).map(l =>
    Decoration.replace({ widget: new NameWidget(l.label, l.detail, l.kind) }).range(l.from, l.to));
  return Decoration.set(ranges, true);
}

const theme = EditorView.baseTheme({
  '.cm-tooltip-autocomplete .cm-completionDetail': { marginLeft: '0.75em', opacity: '0.7' },
  '.cm-query-name': { color: '#c2410c', backgroundColor: 'rgba(234, 88, 12, 0.08)', borderRadius: '3px' },
  '.cm-query-name-form': { color: '#1d4ed8', backgroundColor: 'rgba(37, 99, 235, 0.08)' },
  '.cm-query-name-option, .cm-query-name-user, .cm-query-name-group': { color: '#047857', backgroundColor: 'rgba(5, 150, 105, 0.08)' },
});

/** Show names for the IDs stored in the editor and turn typed names into IDs. */
export function queryNameEditor(catalog: QueryNameCatalog, options: { showNames?: boolean; resolve?: boolean } = {}): Extension {
  const { showNames = true, resolve = true } = options;
  const extensions: Extension[] = [theme];

  if (showNames) {
    const plugin = ViewPlugin.fromClass(class {
      decorations: DecorationSet;
      constructor(view: EditorView) { this.decorations = decorate(view.state.doc.toString(), catalog); }
      update(update: ViewUpdate) {
        if (update.docChanged) this.decorations = decorate(update.state.doc.toString(), catalog);
      }
    }, { decorations: v => v.decorations });
    const removeToken = (forward: boolean) => (view: EditorView) => {
      const sel = view.state.selection.main;
      if (!sel.empty || view.state.readOnly) return false;
      const token = queryNameLabels(view.state.doc.toString(), catalog)
        .find(l => forward ? l.from === sel.head : l.to === sel.head);
      if (!token) return false;
      view.dispatch({ changes: { from: token.from, to: token.to }, selection: { anchor: token.from }, userEvent: forward ? 'delete.forward' : 'delete.backward' });
      return true;
    };
    extensions.push(
      plugin,
      EditorView.atomicRanges.of(view => view.plugin(plugin)?.decorations || Decoration.none),
      Prec.highest(keymap.of([{ key: 'Backspace', run: removeToken(false) }, { key: 'Delete', run: removeToken(true) }])),
    );
  }

  if (resolve) {
    extensions.push(EditorState.transactionFilter.of(tr => {
      if ((!tr.docChanged && !tr.selection) || tr.isUserEvent('undo') || tr.isUserEvent('redo')) return tr;
      const doc = tr.newDoc.toString();
      const head = tr.newSelection.main.head;
      const paste = tr.isUserEvent('input.paste') || tr.isUserEvent('input.drop');
      const changes = queryNameChanges(doc, catalog).filter(c => paste || head < c.from || head > c.to);
      return changes.length ? [tr, { changes, sequential: true }] : tr;
    }));
    extensions.push(EditorView.domEventHandlers({
      blur: (_e, view) => {
        const changes = queryNameChanges(view.state.doc.toString(), catalog);
        if (changes.length) view.dispatch({ changes });
        return false;
      },
    }));
  }
  return extensions;
}
