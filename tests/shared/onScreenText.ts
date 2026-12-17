import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import ts from "typescript";

/**
 * The words the app shows people, read from its source: JSX text, and the strings in JSX attributes and in
 * code that look like prose. Strings that are clearly code (class names, paths, keys, ids) are left out.
 */
export type OnScreenText = { file: string; line: number; text: string };

// JSX attributes that never reach the screen.
const HIDDEN_ATTRS = new Set([
  "className", "key", "to", "href", "src", "type", "id", "name", "role", "accept", "autoComplete", "inputMode",
  "d", "viewBox", "fill", "stroke", "strokeWidth", "strokeLinecap", "strokeLinejoin", "htmlFor", "rel", "target",
  "method", "pattern", "step", "min", "max", "style", "data-testid", "lang", "dir", "preload", "enterKeyHint",
  "variant", "kind", "size", "side", "mode", "align", "as", "tone", "icon",
]);

// Calls whose string arguments are code, not words.
const CODE_CALLS = /(^|\.)(getItem|setItem|removeItem|querySelector|querySelectorAll|getElementById|addEventListener|removeEventListener|add|remove|toggle|contains|matchMedia|createElement|startsWith|endsWith|includes|split|replace|replaceAll|match|test|join|fetch|request|get|post|put|del|navigate|useSetting|setAttribute|getAttribute|hasAttribute|setProperty|getPropertyValue|toLocaleString|toLocaleDateString|toLocaleTimeString|Intl\.\w+)$/;

/** Prose: has a letter, and is either more than one word or starts with a capital; not a path, key or class list. */
function looksLikeProse(s: string): boolean {
  const t = s.trim();
  if (!/[A-Za-z]/.test(t)) return false;
  if (/^[a-z0-9]+(?:[-_:./][a-z0-9]+)+$/i.test(t)) return false; // kebab-case, paths, stereo-set:keys
  if (/^[a-z]+[A-Z]\w*$/.test(t)) return false; // camelCase
  if (/^[a-z0-9-]+( [a-z0-9-]+)*$/.test(t) && t.includes("-")) return false; // class lists
  return /\s/.test(t) || /^[A-Z]/.test(t);
}

function calleeName(call: ts.CallExpression | ts.NewExpression): string {
  return call.expression.getText();
}

function readFile(path: string, root: string): OnScreenText[] {
  const source = ts.createSourceFile(path, readFileSync(path, "utf8"), ts.ScriptTarget.Latest, true,
    path.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const found: OnScreenText[] = [];
  const add = (node: ts.Node, text: string) => {
    const t = text.replace(/\s+/g, " ").trim();
    if (!t) return;
    found.push({ file: relative(root, path).replace(/\\/g, "/"), line: source.getLineAndCharacterOfPosition(node.getStart()).line + 1, text: t });
  };

  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) return;
    if (ts.isJsxAttribute(node) && HIDDEN_ATTRS.has(node.name.getText())) return;
    if ((ts.isCallExpression(node) || ts.isNewExpression(node)) && CODE_CALLS.test(calleeName(node))) return;
    // { "key": … }: the key is code; still read the value.
    if (ts.isPropertyAssignment(node) && ts.isStringLiteral(node.name)) return visit(node.initializer);
    if (ts.isLiteralTypeNode(node) || ts.isTypeReferenceNode(node) || ts.isTypeAliasDeclaration(node) || ts.isInterfaceDeclaration(node)) return;
    if (ts.isCaseClause(node)) return node.statements.forEach(visit);
    if (ts.isBinaryExpression(node) && /^(===|!==|==|!=)$/.test(node.operatorToken.getText())) return;
    if (ts.isJsxText(node)) {
      if (/[A-Za-z]/.test(node.text)) add(node, node.text);
    } else if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
      if (looksLikeProse(node.text)) add(node, node.text);
    } else if (ts.isTemplateExpression(node)) {
      const parts = [node.head.text, ...node.templateSpans.map((s) => s.literal.text)];
      // Judge it with a stand-in for each ${…}, so `track-menu-${id}` still reads as code.
      if (looksLikeProse(parts.join("x"))) add(node, parts.join(" … "));
      node.templateSpans.forEach((s) => visit(s.expression));
      return;
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

function filesUnder(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return filesUnder(path);
    return /\.tsx?$/.test(name) && !/\.d\.ts$/.test(name) ? [path] : [];
  });
}

/** Every piece of on-screen text in the app's source under `dir`, paths relative to `root`. */
export function onScreenText(root: string, dir: string): OnScreenText[] {
  return filesUnder(join(root, dir)).flatMap((f) => readFile(f, root));
}
