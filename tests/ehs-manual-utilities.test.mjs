import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const operations=readFileSync(new URL('../public/ehs-operations.js',import.meta.url),'utf8');
const rules=readFileSync(new URL('../firestore.rules',import.meta.url),'utf8');
test('manual entry supports wastewater inflow/outflow and electricity',()=>{
 assert.match(operations,/water_in:\['date','kind','quantity','unit','meter','previous','note'\]/);
 assert.match(operations,/water_out:\['date','kind','quantity','unit','meter','previous','note'\]/);
 assert.match(operations,/electricity:\['date','kind','name','quantity','unit','price','amount','note'\]/);
 assert.match(operations,/kind==='electricity'\?'kWh'/);
 assert.match(operations,/\['stock_in','electricity'\]\.includes\(kind\)/);
 assert.match(operations,/r\.kind==='electricity'/);
});
test('Firestore permits electricity as a manual operations record',()=>{
 assert.match(rules,/'waste','water_in','water_out','electricity','stock_in'/);
 assert.match(rules,/request\.resource\.data\.sourceFile == 'Nhập tay'[\s\S]{0,50}\? allowed\('manual_entry'\)/);
});
