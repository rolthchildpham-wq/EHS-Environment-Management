import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const r=f=>readFileSync(f,'utf8');
test('QR movement uses authenticated Firestore writes, server timestamp, no auto fabricated stock',()=>{
 const qr=r('public/ehs-qr-stock.js');
 assert.match(qr,/createdAt:serverTimestamp\(\)/);
 assert.match(qr,/sourceFile:'QR scan'/);
 assert.match(qr,/kind==='stock_out'&&qty>available/);
 assert.match(qr,/group:category/);
 assert.match(qr,/getUserMedia/);
 assert.match(qr,/qrStockGreen/);
 assert.match(qr,/qrStockSearch/);
 assert.match(qr,/qrStockSuggestions/);
 assert.match(qr,/r\.kind==='stock_catalog'/);
 assert.match(qr,/openingQty/);
 assert.match(qr,/countUnit\(item\.unit\)/);
 assert.match(qr,/Vật tư tính theo/);
 assert.match(qr,/id="qrStockUnit" type="text" readonly/);
 assert.match(qr,/Tên vật tư<input id="qrStockSearch"/);
 assert.match(qr,/Mã vật tư<select id="qrStockItem"/);
 assert.doesNotMatch(qr,/stock_opening/);
});
test('Only incoming and outgoing material sheets become inventory transactions',()=>{
 const adapter=r('public/ehs-excel-adapters.js'),ops=r('public/ehs-operations.js');
 assert.match(adapter,/stock_opening'\)\{\s*\/\/ Inventory and monthly usage sheets are derived reports/);
 assert.match(adapter,/type==='stock_in'/);
 assert.match(adapter,/type==='stock_out'/);
 assert.match(ops,/operations\.filter\(x=>x\.date<=to&&\['stock_in','stock_out'\]\.includes\(x\.kind\)\)/);
});
test('Financial summary does not double count stock purchases and usage',()=>{
 const fin=r('public/ehs-simple-finance.js');
 assert.match(fin,/stock_in/);
 assert.match(fin,/waterCost,x\.greenCost,x\.wasteCost/);
 assert.match(fin,/giá trị nhập kho|Giá trị nhập vật tư/);
 assert.match(fin,/mua|purchase/);
});
test('QR material intake is a separate Hub branch and never opens the waste weighing/journal route',()=>{
 const index=r('public/index.html'),app=r('public/app.js');
 assert.doesNotMatch(index,/id="qrStockMount"/);
 assert.match(index,/id="hubMaterialIntakeQr" data-hub="material-intake" href="qr-vat-tu\.html"/);
 assert.match(index,/id="hubWasteWeighQr" data-hub="weighing"/);
 assert.match(index,/<section id="records"><div class="panel" id="wasteWeighQrCard"/);
 assert.match(index,/id="simpleFinanceMount"/);
 assert.match(index,/id="reportViewMode"/);
 assert.match(app,/setCostExplorerView\(mode,/);
 assert.doesNotMatch(app,/stockqr:'QR vật tư'/);
 assert.doesNotMatch(app,/mountQrStock\(/);
 assert.doesNotMatch(app,/qrStockDeepLink/);
 assert.match(app,/target==='material-intake'\?may\('qr_in'\)/);
 assert.match(app,/initSimpleFinance\(\)/);
});

test('QR journal cleanup is safe before the QR form is mounted',()=>{
 const code=r('public/ehs-qr-stock.js');
 assert.match(code,/const stop=\$\('qrStockStop'\);if\(stop\)stop\.hidden=true/);
 assert.match(code,/id="qrStockWater" checked/);
 assert.match(code,/id="qrStockGreen"/);
 assert.match(code,/qrLinkCreate/);
 assert.match(code,/new URL\('qr-vat-tu\.html',location\.href\)/);
 assert.match(code,/dataset\.stockIntakeOnly==='true'/);
 assert.match(code,/if\(intakeOnly\|\|!may\('qr_out'\)\)/);
});
test('Login navigation opens journal and keeps report controls guarded',()=>{
 const app=r('public/app.js'),html=r('public/index.html');
 assert.match(app,/requestedTab=new URLSearchParams\(location\.search\)\.get\('tab'\)/);
 assert.match(app,/if\(!summary\|\|!details\|\|!searchLabel\)return/);
 assert.match(html,/id="hubMaterialIntakeQr"/);
});

test('Standalone material QR page authenticates EHS members and gates qr_in permission',()=>{
 const page=r('public/qr-vat-tu.html'),script=r('public/ehs-qr-inventory-page.js');
 assert.match(page,/<html lang="vi" data-stock-intake-only="true">/);
 assert.match(page,/ehs-qr-inventory-page\.js/);
 assert.match(page,/Đăng nhập EHS/);
 assert.match(script,/resolveMember\(db,user\)/);
 assert.match(script,/loadEhsPermissions\(db,user,role\)/);
 assert.match(script,/may\('qr_in'\)/);
 assert.match(script,/collection\(db,'operations'\)/);
 assert.match(script,/mountQrStock\(db,actor,role,\(\)=>rows,refreshRows\)/);
 assert.doesNotMatch(script,/weighing\//);
});

test('QR material form and page share the exact permission module instance',()=>{
 const page=read('public/ehs-qr-inventory-page.js');
 const stock=read('public/ehs-qr-stock.js');
 const pageImport=page.match(/from ['"]\.\/ehs-permissions\.js([^'"]*)['"]/);
 const stockImport=stock.match(/from ['"]\.\/ehs-permissions\.js([^'"]*)['"]/);
 assert.ok(pageImport&&stockImport);
 assert.equal(pageImport[1],stockImport[1]);
});
test('Dedicated QR material page disables browser caching',()=>{
 const html=read('public/qr-vat-tu.html');
 const config=JSON.parse(read('firebase.json'));
 assert.match(html,/no-cache, no-store, must-revalidate/);
 assert.ok(config.hosting.headers.some(rule=>rule.source==='/qr-vat-tu.html'&&rule.headers.some(h=>h.key==='Cache-Control'&&h.value.includes('no-store'))));
});
