import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const inventory=readFileSync(new URL('../public/ehs-inventory.js',import.meta.url),'utf8');
const rules=readFileSync(new URL('../firestore.rules',import.meta.url),'utf8');

test('inventory has a separate annual opening balance form for green and WWTP',()=>{
 assert.match(inventory,/Tồn đầu năm/);
 assert.match(inventory,/<option value="green">Cây xanh<\/option><option value="wwtp">XLNT<\/option>/);
 assert.match(inventory,/id="invOpeningYear"/);
 assert.match(inventory,/id="invOpeningRows"/);
 assert.match(inventory,/id="invOpeningSave"/);
});

test('opening balances are stored separately from stock in/out movements',()=>{
 assert.match(inventory,/kind:'stock_opening'/);
 assert.match(inventory,/sourceFile:'Inventory Opening'/);
 assert.match(inventory,/openingBalances=rows\.filter\(x=>x\.kind==='stock_opening'/);
 assert.match(inventory,/transactions=rows\.filter\(x=>\['stock_in','stock_out'\]/);
 assert.match(inventory,/const latest=currentOpening\(item\)/);
 assert.match(inventory,/x\.date>=baseDate/);
});

test('annual opening balance writes require inventory_write permission',()=>{
 assert.match(rules,/request\.resource\.data\.sourceFile == 'Inventory Opening'[\s\S]{0,150}\? \(request\.resource\.data\.kind == 'stock_opening' && allowed\('inventory_write'\)\)/);
 assert.match(rules,/resource\.data\.kind == 'stock_opening'[\s\S]{0,850}allowed\('inventory_write'\)/);
 assert.match(rules,/request\.resource\.data\.year == resource\.data\.year/);
});

test('empty inventory catalog auto-loads the official workbook before opening balance entry',()=>{
 assert.match(inventory,/async function seedCatalogFromRepository/);
 assert.match(inventory,/EHS-Environment-Management\/main\//);
 assert.match(inventory,/if\(!catalog\.length&&canManageCatalog\)/);
 assert.match(inventory,/inventory_catalog_'\+x\.code/);
 assert.match(inventory,/Hãy nhập tồn đầu năm theo số kiểm kê thực tế/);
});
test('inventory opening balance list remains available for both groups',()=>{
 assert.match(inventory,/renderOpeningRows\(\)/);
 assert.match(inventory,/catalog\.filter\(x=>x\.category===category\)/);
});
