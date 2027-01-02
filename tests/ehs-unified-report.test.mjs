import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {normalizeReportRows,buildReportSheets,periodOf} from '../public/ehs-unified-report.js';
const input=[
 {date:'2026-01-01',kind:'water_in',value:40,unit:'m³',name:'Nước vào'},
 {date:'2026-01-01',kind:'water_out',value:70,unit:'m³',name:'Nước ra'},
 {date:'2026-01-01',kind:'water_cost_month',quantity:100,amount:100,unit:'VND',name:'NaOH',consumedQuantity:5,consumedUnit:'kg',source:'operations-detail'},
 {date:'2026-01-01',kind:'water_cost_total',quantity:1000,unit:'VND',name:'water_cost_total',source:'operations-detail'},
 {date:'2026-01-01',kind:'cost',value:1000,unit:'VND',name:'water_cost',source:'reconciled'},
 {date:'2026-01-01',kind:'green_cost_detail',quantity:300,amount:300,unit:'VND',name:'Nhân công',consumedQuantity:30,consumedUnit:'giờ',source:'operations-detail'},
 {date:'2026-01-01',kind:'cost',value:300,unit:'VND',name:'green_cost',source:'reconciled'},
 {date:'2026-01-01',kind:'waste',value:20,unit:'kg',name:'Rác công nghiệp',code:'W01',source:'operations'},
 {date:'2026-01-01',kind:'cost',value:600,unit:'VND',name:'waste_cost',source:'reconciled'},
 {date:'2026-01-01',kind:'revenue',value:150,unit:'VND',name:'scrap_revenue',source:'reconciled'},
 {date:'2026-01-01',kind:'waste',value:18,unit:'kg',name:'Rác công nghiệp',code:'W01',gross:20,tare:2,net:18,count:2,status:'approved',reviewedBy:'admin',source:'qr-weigh-approved'}
];
test('report classification preserves source units and approved QR metadata',()=>{
 const r=normalizeReportRows(input,'2026-01-01','2026-01-31');
 assert.equal(r.find(x=>x.name==='NaOH').quantity,5);assert.equal(r.find(x=>x.name==='NaOH').unit,'kg');
 const q=r.find(x=>x.source==='qr-weigh-approved');assert.equal(q.gross,20);assert.equal(q.tare,2);assert.equal(q.net,18);assert.equal(q.count,2);assert.equal(q.reviewedBy,'admin');
});
test('weekly period starts on Monday and quarterly grouping follows calendar quarters',()=>{assert.equal(periodOf('2026-01-04','week'),'2025-12-29');assert.equal(periodOf('2026-01-05','week'),'2026-01-05');assert.equal(periodOf('2026-03-31','quarter'),'2026-Q1');assert.equal(periodOf('2026-04-01','quarter'),'2026-Q2')});
test('official monthly totals are not double-counted with details',()=>{
 const r=normalizeReportRows(input,'2026-01-01','2026-01-31'),s=buildReportSheets(r,'month','2026-01-01','2026-01-31')['Tổng quan'];
 assert.equal(s.find(x=>x[0]==='XLNT')[3],1000);assert.equal(s.find(x=>x[0]==='Cây xanh')[3],300);assert.equal(s.find(x=>x[0]==='Rác thải')[3],600);assert.equal(s.find(x=>x[0]==='Rác thải')[4],150);
});
test('Excel follows four-sheet template and separates QR gross, tare and net',()=>{
 const s=buildReportSheets(normalizeReportRows(input,'2026-01-01','2026-01-31'),'month','2026-01-01','2026-01-31');
 assert.deepEqual(Object.keys(s),['Tổng quan','Chi tiết','QR đã duyệt','Danh mục & quy ước']);assert.equal(s['Chi tiết'][0].length,16);assert.equal(s['QR đã duyệt'][1][3],20);assert.equal(s['QR đã duyệt'][1][4],2);assert.equal(s['QR đã duyệt'][1][5],18);
});

test('monthly master expense rows are searchable as itemized waste costs',()=>{
 const rows=normalizeReportRows([
  {date:'2026-01-01',kind:'cost',value:600,unit:'VND',name:'waste_cost',source:'reconciled'},
  {date:'2026-01-01',kind:'cost',value:200,amount:200,unit:'VND',name:'Chi phí rác công nghiệp',source:'monthly-master-detail'},
  {date:'2026-01-01',kind:'cost',value:300,amount:300,unit:'VND',name:'Chi phí rác nguy hại',source:'monthly-master-detail'}
 ],'2026-01-01','2026-01-31','Rác thải');
 assert.equal(rows.filter(x=>x.source==='monthly-master-detail').reduce((s,x)=>s+x.cost,0),500);
});
test('report normalization keeps waste codes and date filtering',()=>{
 const rows=normalizeReportRows([
  {date:'2026-02-02',kind:'waste',value:10,unit:'kg',name:'Bao bì nhựa',code:'180103'},
  {date:'2026-03-02',kind:'waste',value:20,unit:'kg',name:'Bùn thải',code:'120202'}
 ],'2026-02-01','2026-02-28','Rác thải');
 assert.equal(rows.length,1);assert.equal(rows[0].code,'180103');assert.equal(rows[0].name,'Bao bì nhựa');
});

test('manual electricity is classified as XLNT usage and cost',()=>{
 const rows=normalizeReportRows([
  {date:'2026-01-15',kind:'electricity',name:'Điện năng trạm bơm/khuấy',quantity:13510,unit:'kWh',price:2800,amount:28924910,source:'Nhập tay'}
 ],'2026-01-01','2026-01-31','XLNT');
 assert.equal(rows.length,1);
 assert.equal(rows[0].quantity,13510);
 assert.equal(rows[0].unit,'kWh');
 assert.equal(rows[0].cost,28924910);
 assert.equal(rows[0].financialType,'cost');
});

test('report KPI layout keeps four cards in one desktop row and removes revenue for XLNT and green',()=>{
 const source=readFileSync(new URL('../public/ehs-unified-report.js',import.meta.url),'utf8');
 assert.match(source,/grid-template-columns:repeat\(4,minmax\(0,1fr\)\)!important/);
 assert.match(source,/const showRevenue=g==='Rác thải'/);
 assert.match(source,/showRevenue\?'<div><span>'.*?Doanh thu/s);
 assert.match(source,/showRevenue\?'<th>'.*?Doanh thu \(VND\)/s);
 assert.match(source,/i===0&&g==='Rác thải'\?m\.revenue/);
});
