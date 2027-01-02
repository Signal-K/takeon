/** SSJSON 0.1 editor scopes mirror ssjson/editor/ssjson.tmLanguage.json.
 * This is a lossless lexer, not a validator. Unknown/incomplete text remains visible verbatim. */
export type SyntaxKind = 'comment' | 'key' | 'string' | 'reference' | 'constant' | 'number' | 'punctuation' | 'plain';
export type SyntaxToken = { kind: SyntaxKind; start: number; end: number; text: string };
const pattern = /#[^\r\n]*|"(?:[^"\\\x00-\x1f]|\\.)*"|\$(?:context|spawns|result)\.[A-Za-z][A-Za-z0-9_]*(?:\.[A-Za-z][A-Za-z0-9_]*)*\b|\b(?:true|false|null)\b|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?|[{}\[\]:,]/g;
export function tokenizeSSJSON(source: string): SyntaxToken[] {
  const tokens: SyntaxToken[] = [];
  let cursor = 0;
  const add = (kind: SyntaxKind, start: number, end: number) => { if (start < end) tokens.push({kind,start,end,text:source.slice(start,end)}); };
  for (const match of source.matchAll(pattern)) {
    const start=match.index!, text=match[0], end=start+text.length;
    add('plain',cursor,start);
    const kind: SyntaxKind = text.startsWith('#')?'comment':text.startsWith('"')?(/^\s*:/.test(source.slice(end))?'key':'string'):text.startsWith('$')?'reference':/^(?:true|false|null)$/.test(text)?'constant':/^[-\d]/.test(text)?'number':'punctuation';
    add(kind,start,end); cursor=end;
  }
  add('plain',cursor,source.length);
  return tokens;
}
