import { sql } from '@codemirror/lang-sql';
import type { Completion, CompletionContext, CompletionResult } from '@codemirror/autocomplete';
import type { EditorView } from '@uiw/react-codemirror';
import { groupRef, optionRef, queryValueKind, userRef } from '@/lib/query-field-values';
import { currentRef, fieldRef, linkedRef, type FieldQueryScope } from '@/lib/field-query-scope';
import {
  catalogFields, contextAt, fieldForms, queryContext, queryRefs, resolveQueryNames,
  type QueryNameCatalog, type QueryRefKind,
} from '@/lib/query-names';

type NamedField = ReturnType<typeof catalogFields>[number];

/** Insert a reference inside quotes that are already open. */
function insideQuotes(id: string, close: string) {
  return (view: EditorView, _c: Completion, from: number, to: number) => {
    const doc = view.state.doc;
    const quote = doc.sliceString(from - 1, from);
    let end = to;
    const line = doc.lineAt(to);
    const rest = doc.sliceString(to, line.to);
    const closing = rest.indexOf(quote);
    if (closing >= 0) end = to + closing + 1;
    let insert = `${id}${quote}`;
    const after = doc.sliceString(end, Math.min(doc.length, end + 20));
    if (close === ')') {
      const paren = /^\s*\)/.exec(after);
      if (paren) end += paren[0].length;
      insert += ')';
    } else if (close === ',') {
      const comma = /^\s*,\s*/.exec(after);
      if (comma) end += comma[0].length;
      insert += ', ';
    }
    view.dispatch({ changes: { from, to: end, insert }, selection: { anchor: from + insert.length }, userEvent: 'input.complete' });
  };
}

const CALL_KIND: Record<string, QueryRefKind> = { FIELD: 'field', CURRENT: 'current', LINKED: 'linked', USER: 'user', GROUP: 'group', OPTION: 'option-field' };

/** SQL language support that suggests forms, fields, and values by name and inserts their IDs. */
export function namedSql(catalog: QueryNameCatalog, scope?: FieldQueryScope) {
  const formName = (id: string) => catalog.formNames.get(id) || '';
  const linkedIds = new Set(scope?.crossRefs.filter(r => r.linkedForm).map(r => r.field.id) || []);

  const source = (ctx: CompletionContext): CompletionResult | null => {
    const line = ctx.state.doc.lineAt(ctx.pos);
    const before = ctx.state.sliceDoc(line.from, ctx.pos);
    const doc = ctx.state.doc.toString();
    const qctx = contextAt(queryContext(doc, catalog), ctx.pos);

    const formsFor = (kind: QueryRefKind, alias?: string) => {
      const near = fieldForms(kind, qctx, catalog, alias);
      if (!near.length) {
        const used = queryRefs(doc).map(r => catalog.fields.get(r.value)?.form).find(f => f && catalog.writable.includes(f));
        if (used) return [used, ...catalog.writable.filter(f => f !== used)];
      }
      if (alias && qctx.aliases.has(alias)) return near.slice(0, 1);
      if ((kind === 'current' || kind === 'linked') && (catalog.currentFormId || qctx.outer)) return near.slice(0, 1);
      if (scope) return [...near, ...catalog.writable.filter(f => !near.includes(f))];
      return near.length ? near : catalog.writable;
    };
    const fieldsFor = (kind: QueryRefKind, alias?: string) => formsFor(kind, alias).flatMap(f => catalogFields(f, catalog, kind));
    const rank = new Map(catalog.writable.map((f, i) => [f.id, i]));
    const fieldOption = (f: NamedField, apply: Completion['apply'], boost = 10): Completion =>
      ({ label: f.name, detail: formName(f.form.id), type: 'property', apply, boost: boost * 3 - Math.min(rank.get(f.form.id) || 0, 20) });
    const identityOptions = (kind: 'user' | 'group', apply: (id: string) => Completion['apply']): Completion[] =>
      [...(kind === 'user' ? catalog.users : catalog.groups).values()].map(i => ({
        label: i.label, detail: i.email && i.email !== i.label ? i.email : kind === 'user' ? 'User' : 'Group',
        type: 'constant', apply: apply(i.id), boost: 5,
      }));

    const quotedResult = (typed: string, options: Completion[]): CompletionResult | null =>
      options.length ? { from: ctx.pos - typed.length, options, validFor: /^[^"'\n]*$/ } : null;

    const optionValue = /\bOPTION\s*\(\s*(["'])([^"']*)\1\s*,\s*(["'])([^"']*)$/i.exec(before);
    if (optionValue) {
      const resolved = resolveQueryNames(`${doc}\nOPTION("${optionValue[2]}", "")`, catalog);
      const fieldId = /OPTION\("([^"]*)", ""\)$/.exec(resolved)?.[1] || optionValue[2];
      const field = catalog.fields.get(fieldId);
      return quotedResult(optionValue[4], (field?.options || []).map(o => ({
        label: o.name, detail: field!.name, type: 'constant', apply: insideQuotes(o.id, ')'), boost: 10,
      })));
    }

    const call = /(?:\b(\w+)\.)?\b(FIELD|CURRENT|LINKED|USER|GROUP|OPTION)\s*\(\s*(["'])([^"']*)$/i.exec(before);
    if (call) {
      const kind = CALL_KIND[call[2].toUpperCase()];
      if (kind === 'user' || kind === 'group') return quotedResult(call[4], identityOptions(kind, id => insideQuotes(id, ')')));
      const close = kind === 'option-field' ? ',' : ')';
      return quotedResult(call[4], fieldsFor(kind, call[1]?.toLowerCase()).map(f => fieldOption(f, insideQuotes(f.field.id, close))));
    }

    const formOptions = (apply: (id: string) => Completion['apply']): Completion[] => catalog.writable.map(f => ({
      label: formName(f.id), detail: f.id === catalog.currentFormId ? 'Current form' : scope ? 'Linked form' : 'Form',
      type: 'class', apply: apply(f.id), boost: f.id === catalog.currentFormId ? 20 : 10,
    }));
    const quotedSource = /\b(?:FROM|JOIN|UPDATE\s+FORM|INSERT(?:\s+INTO)?(?:\s+FORM)?)\s+(["'])([^"']*)$/i.exec(before);
    if (quotedSource) return quotedResult(quotedSource[2], formOptions(id => insideQuotes(id, '')));

    // Leave ordinary string values alone.
    if ((before.match(/'/g)?.length || 0) % 2 || (before.match(/"/g)?.length || 0) % 2) return null;

    const bareSource = /\b(?:FROM|JOIN|UPDATE\s+FORM|INSERT(?:\s+INTO)?(?:\s+FORM)?)\s+([\w .-]*)$/i.exec(before);
    if (bareSource && (bareSource[1] || ctx.explicit)) {
      const typed = bareSource[1];
      if (!typed || catalog.writable.some(f => formName(f.id).toLowerCase().startsWith(typed.toLowerCase()))) {
        return { from: ctx.pos - typed.length, options: formOptions(id => `"${id}"`), validFor: /^[\w .-]*$/ };
      }
    }

    const word = /[\w]+$/.exec(before)?.[0] || '';
    if (!word && !ctx.explicit) return null;
    if (/@\w*$/.test(before)) return null;

    const options: Completion[] = [];
    const near = formsFor('field');
    const alias = /(\w+)\.\w*$/.exec(before)?.[1]?.toLowerCase();
    const aliasForm = alias ? qctx.aliases.get(alias) : undefined;
    if (aliasForm) {
      const form = catalog.forms.get(aliasForm)!;
      return { from: ctx.pos - word.length, options: catalogFields(form, catalog).map(f => fieldOption(f, fieldRef(f.field.id))), validFor: /^\w*$/ };
    }

    const kinds = new Set<string>();
    for (const form of near) {
      for (const f of catalogFields(form, catalog)) {
        const id = f.field.id;
        const joinAlias = form.id !== qctx.sources[0] ? [...qctx.aliases].find(([, fid]) => fid === form.id)?.[0] : undefined;
        options.push(fieldOption(f, `${joinAlias ? `${joinAlias}.` : ''}${fieldRef(id)}`, form.id === qctx.sources[0] ? 15 : 10));
        if (scope && form.id === scope.currentForm.id) {
          if (linkedIds.has(id)) options.push({ label: `${f.name} (linked records)`, detail: 'Linked records filter', type: 'function', apply: linkedRef(id), boost: 8 });
          else options.push({ label: `${f.name} (this record)`, detail: 'Value on the open record', type: 'property', apply: currentRef(id), boost: 5 });
        }
        const kind = queryValueKind(f.field.type);
        if (kind) kinds.add(kind);
        for (const o of f.options) options.push({ label: `${f.name}: ${o.name}`, detail: 'Value', type: 'constant', apply: optionRef(id, o.id), boost: 3 });
      }
    }
    if (qctx.sources.length || scope) {
      if (kinds.has('user') || kinds.has('access')) options.push(...identityOptions('user', userRef));
      if (kinds.has('group') || kinds.has('access')) options.push(...identityOptions('group', groupRef));
    }
    options.push(...formOptions(id => `"${id}"`));
    for (const col of ['submission_id', 'submitted_by', 'submitted_at']) options.push({ label: col, detail: 'System column', type: 'variable', apply: col });

    // Extend over earlier words when they begin a multi-word name.
    let typed = word;
    const words = /(?:[\w]+ )+[\w]+$/.exec(before)?.[0].split(' ') || [];
    for (let i = 0; i < words.length - 1; i++) {
      const candidate = words.slice(i).join(' ');
      if (options.some(o => o.label.toLowerCase().startsWith(candidate.toLowerCase()))) { typed = candidate; break; }
    }
    return { from: ctx.pos - typed.length, options, validFor: typed === word ? /^\w*$/ : /^[\w ]*$/ };
  };

  const language = sql();
  return [language, language.language.data.of({ autocomplete: source })];
}
