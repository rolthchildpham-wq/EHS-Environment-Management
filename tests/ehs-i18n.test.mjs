import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const i18n=readFileSync('public/i18n.js','utf8');
const app=readFileSync('public/app.js','utf8');
const weighing=readFileSync('public/weighing/weighing.js','utf8');
const cost=readFileSync('public/ehs-cost-detail.js','utf8');
const terms=readFileSync('public/source-terms.js','utf8');

test('HTML attributes including placeholder, title, aria-label and alt are translated',()=>{
 assert.match(i18n,/const selector='\[placeholder\],\[title\],\[aria-label\],\[alt\]'/);
 for(const attr of ['placeholder','title','aria-label','alt'])assert.match(i18n,new RegExp("'"+attr+"'"));
 assert.match(i18n,/attributeOriginals=new WeakMap/);
});

test('Dynamically inserted DOM and select/option labels are retranslated after mutations',()=>{
 assert.match(i18n,/new MutationObserver\(rescan\)/);
 assert.match(i18n,/childList:true,characterData:true,attributes:true/);
 assert.match(i18n,/function textNode\(node\)/);
 assert.doesNotMatch(i18n,/ignoredSelector[^;]*option/);
 const body=i18n.slice(i18n.indexOf('function textNode(node)'),i18n.indexOf('function translateAttributes(root)'));
 assert.ok(body.indexOf('const next=')<body.indexOf('originals.set(node,{original,translated:next})'));
});

test('Native alert, confirm and prompt messages pass through the translation dictionary',()=>{
 assert.match(i18n,/for\(const method of \['alert','confirm','prompt'\]\)/);
 assert.match(i18n,/const translated=message===undefined\?message:convertMessage\(message\)/);
 assert.match(i18n,/native\.call\(window,translated/);
});

test('Business data and technical identifiers can be excluded from translation',()=>{
 assert.match(i18n,/\.notranslate/);
 assert.match(i18n,/\[translate="no"\]/);
 assert.match(i18n,/\[data-no-translate\]/);
 assert.match(i18n,/export function markNotranslate\(root\)/);
 assert.match(i18n,/table td,table th,option,\[data-record-value\],\[data-business-value\]/);
});

test('WWTP SCADA translates HTML attributes and confirmation dialogs on language changes',()=>{
 const wwtp=readFileSync('public/wwtp/index.html','utf8');
 assert.match(wwtp,/function applyWwtpAttributeTranslations\(\)/);
 assert.match(wwtp,/\['placeholder','title','aria-label','alt'\]/);
 assert.match(wwtp,/new MutationObserver\(\(\)=>/);
 assert.match(wwtp,/function installWwtpDialogTranslations\(\)/);
 assert.match(wwtp,/WWTP_DIALOG_TRANSLATIONS\[String\(message\)\]/);
 assert.match(wwtp,/applyWwtpAttributeTranslations\(\);\s*observeWwtpAttributes\(\);\s*installWwtpDialogTranslations\(\);/);
 assert.match(wwtp,/const translatedKey=key\+'Translated'/);
});
test('Public report viewer exposes language switching and translates late-loaded report content',()=>{
 const viewer=readFileSync('public/viewer.html','utf8');
 assert.match(viewer,/id="languageSelect"/);
 assert.match(viewer,/installI18n\(\)/);
 assert.match(viewer,/i18n\.js\?v=20261226i18n6/);
});
test('All application modules use one shared i18n module instance',()=>{
 const version='20261226i18n6';
 for(const [file,source] of [['app',app],['weighing',weighing],['cost',cost],['terms',terms]])assert.ok(source.includes(version),file);
});

test('Hub landing page keeps language controls visible outside the hidden legacy header',()=>{
 const html=readFileSync('public/index.html','utf8');
 const hub=html.slice(html.indexOf('<div class="ehs-hub">'),html.indexOf('</section>',html.indexOf('<div class="ehs-hub">')));
 assert.match(hub,/id="languageSelect"/);
 assert.match(hub,/id="translatePageButton"/);
 assert.match(html,/\.ehs-hub-language/);
 assert.match(html,/html\\.ehs-hub-mode body>header\\{display:none!important\\}/);
});
