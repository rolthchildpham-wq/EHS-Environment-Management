'use strict';
const fs=require('node:fs');
const {initializeTestEnvironment,assertSucceeds,assertFails}=require('@firebase/rules-unit-testing');
const {doc,setDoc,getDoc,serverTimestamp}=require('firebase/firestore');
const root=process.cwd();
const settings='settings/ehs_permissions';
const defaultRights={dashboard:true,journal:true,qr_in:true,qr_out:false,excel_import:false,manual_entry:false,reports:true,ghg_write:false,inventory_view:true,inventory_write:true};
const docPayload=(by,kind,source)=>({
 date:'2026-11-16',kind,quantity:2,unit:'kg',name:'Vật tư kiểm thử',code:'TEST-QR',
 note:'Bộ kiểm tra phân quyền',sourceFile:source,sourceSheet:'QR',importId:'gate_20261116',
 createdBy:by,createdAt:serverTimestamp()
});
(async()=>{
 const env=await initializeTestEnvironment({
  projectId:'demo-ehs-permission-gate',
  firestore:{host:'127.0.0.1',port:8084,rules:fs.readFileSync('firestore.rules','utf8')}
 });
 try{
  await env.withSecurityRulesDisabled(async ctx=>{
   const db=ctx.firestore();
   await Promise.all([
    setDoc(doc(db,'members/admin'),{active:true,role:'admin'}),
    setDoc(doc(db,'members/editor'),{active:true,role:'editor'}),
    setDoc(doc(db,'members/viewer'),{active:true,role:'viewer'}),
    setDoc(doc(db,'members/disabled'),{active:false,role:'editor'}),
    setDoc(doc(db,settings),{editor:defaultRights,viewer:{dashboard:true,journal:false,reports:true,inventory_view:true,inventory_write:false}})
   ]);
  });
  const admin=env.authenticatedContext('admin').firestore();
  const editor=env.authenticatedContext('editor').firestore();
  const viewer=env.authenticatedContext('viewer').firestore();
  const disabled=env.authenticatedContext('disabled').firestore();
  const anon=env.unauthenticatedContext().firestore();
  await assertSucceeds(setDoc(doc(editor,'operations/allowed-in'),docPayload('editor','stock_in','QR scan')));
  await assertFails(setDoc(doc(editor,'operations/blocked-out'),docPayload('editor','stock_out','QR scan')));
  await assertFails(setDoc(doc(editor,'operations/blocked-excel'),docPayload('editor','stock_in','sheet.xlsx')));
  await assertSucceeds(setDoc(doc(admin,'operations/admin-out'),docPayload('admin','stock_out','QR scan')));
  await assertFails(setDoc(doc(viewer,'operations/viewer-write'),docPayload('viewer','stock_in','QR scan')));
  await assertFails(setDoc(doc(disabled,'operations/disabled-write'),docPayload('disabled','stock_in','QR scan')));
  await assertFails(setDoc(doc(anon,'operations/anon-write'),docPayload('anonymous','stock_in','QR scan')));
  await assertFails(setDoc(doc(editor,settings),{editor:{qr_in:false}}));
  await assertFails(setDoc(doc(viewer,settings),{editor:{qr_in:false}}));
  const catalogPayload=(by)=>({
   code:'TEST-INV-001',name:'Vật tư kiểm thử',spec:'Bao 25 kg',unit:'kg',
   safetyStock:5,group:'廢水處理物料_XLNT',category:'wwtp',unitPrice:1000,openingQty:10,
   sourceFile:'inventory-test.xlsx',sourceSheet:'编码中心',sourceRow:4,
   createdBy:by,createdAt:serverTimestamp(),updatedBy:by,updatedAt:serverTimestamp()
  });
  await assertSucceeds(setDoc(doc(editor,'inventory_catalog/TEST-INV-001'),catalogPayload('editor')));
  await assertSucceeds(setDoc(doc(editor,'operations/inventory-ui-in'),docPayload('editor','stock_in','Inventory UI')));
  await assertSucceeds(getDoc(doc(viewer,'inventory_catalog/TEST-INV-001')));
  await assertFails(setDoc(doc(viewer,'inventory_catalog/VIEWER-INV'),catalogPayload('viewer')));
  await assertFails(setDoc(doc(viewer,'operations/viewer-inventory-write'),docPayload('viewer','stock_in','Inventory UI')));
  await assertSucceeds(setDoc(doc(admin,'inventory_catalog/ADMIN-INV'),catalogPayload('admin')));
  await assertSucceeds(setDoc(doc(admin,settings),{editor:{...defaultRights,inventory_write:false},viewer:{dashboard:true,journal:false,reports:true,inventory_view:true,inventory_write:false}}));
  await assertFails(setDoc(doc(editor,'operations/inventory-disabled'),docPayload('editor','stock_in','Inventory UI')));
  await assertFails(setDoc(doc(editor,'inventory_catalog/INVENTORY-DISABLED'),catalogPayload('editor')));
  await assertSucceeds(setDoc(doc(admin,settings),{editor:defaultRights,viewer:{dashboard:true,journal:false,reports:true,inventory_view:false,inventory_write:false}}));
  await assertFails(getDoc(doc(viewer,'inventory_catalog/TEST-INV-001')));
  console.log('PASS EHS emulator: core roles, inventory catalog, stock movements and permission guards');
 }finally{await env.cleanup()}
})().catch(e=>{console.error(e);process.exitCode=1});
