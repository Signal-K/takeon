import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {tokenizeSSJSON} from '../dist/ssjsonTokens.js';
test('lossless SSJSON tokens, VSIX grammar and dark palette alignment',()=>{
 const source='# comment\n{"x":"# literal","count":-2.1e+3,"ref":$context.mars,"z":true,"k":null,"empty":false}';
 const tokens=tokenizeSSJSON(source);assert.equal(tokens.map(t=>t.text).join(''),source);
 for(const [text,kind] of [['# comment','comment'],['"x"','key'],['"# literal"','string'],['-2.1e+3','number'],['$context.mars','reference'],['null','constant'],['false','constant'],['true','constant'],[':','punctuation']])assert.ok(tokens.some(t=>t.text===text&&t.kind===kind),text);
 for(const t of tokens)assert.equal(source.slice(t.start,t.end),t.text);
 const theme=JSON.parse(readFileSync(new URL('../../../ssjson/editor/ssjson-dark.json',import.meta.url),'utf8'));
 const css=readFileSync(new URL('../src/styles.css',import.meta.url),'utf8').toLowerCase();
 for(const color of theme.tokenColors)assert.ok(css.includes(color.settings.foreground.toLowerCase()),color.scope);
});
