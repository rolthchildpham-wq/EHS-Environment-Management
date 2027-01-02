import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const page=readFileSync('public/weighing/index.html','utf8');
const app=readFileSync('public/weighing/weighing.js','utf8');
const rules=readFileSync('firestore.rules','utf8');
const ehs=readFileSync('public/app.js','utf8');
const hub=readFileSync('public/index.html','utf8');
test('QR weighing workflow has persistent login, repeated weights, category switch and tare',()=>{
 for(const id of ['weightInput','addWeight','category','changeType','typeDialog','tare','saveTare','gross','net','pending','qrCode'])assert.ok(page.includes('id="'+id+'"'),id);
 for(const marker of ['browserLocalPersistence','runTransaction(','loadCurrent()','saveTare()','loadPending()',"url.searchParams.set('type',category)",'status:\x27pending\x27'])assert.ok(app.includes(marker),marker);
});
test('Approved waste batch totals flow into journal only after approval',()=>{
 assert.match(ehs,/loadApprovedWasteWeighing\(\)/);
 assert.match(ehs,/where\('status','==','approved'\)/);
 assert.match(ehs,/source:\x27qr-weigh-approved\x27/);
 assert.match(hub,/href="weighing\/\?kiosk=1"/);
 assert.match(hub,/Máy tính: quản lý danh sách chờ duyệt, phê duyệt và xem số liệu/);
 assert.match(hub,/id="qrEntryChoice"/);
 assert.match(ehs,/function continueQrEntry\(\)/);
 assert.match(ehs,/function isMobileQrEntry\(\)/);
 assert.match(ehs,/return isMobileQrEntry\(\)\?'weighing\/\?kiosk=1':'weighing\/'/);
 assert.match(ehs,/if\(user\)\{location\.href=weighingEntryPath\(\);return;\}/);
 assert.match(ehs,/location\.href='weighing\/\?guest=1'/);
});
test('Firestore weighing writes require EHS authorization and lock approved batches',()=>{
 assert.match(rules,/match \/waste_weigh_entries\/\{entryId\}/);
 assert.match(rules,/match \/waste_weigh_batches\/\{batchId\}/);
 assert.match(rules,/allowed\(\x27waste_weigh\x27\)/);
 assert.match(rules,/getAfter\(/);
 assert.match(rules,/resource\.data\.status == \x27pending\x27/);
 assert.match(rules,/request\.resource\.data\.status == \x27approved\x27/);
 assert.match(rules,/allow delete: if false;/);
});

test('QR entry is a minimal full-viewport kiosk and resets after each OK',()=>{
 for(const id of ['kioskHeader','kioskType','kioskChangeType','pendingSync','weighDetail'])assert.ok(page.includes('id="'+id+'"'),id);
 assert.match(page,/body\.qr-entry #session\{min-height:100dvh/);
 assert.match(page,/body\.qr-entry #weighDetail,body\.qr-entry \.advanced-only\{display:none!important\}/);
 assert.match(app,/const kiosk=params\.has\('type'\).*params\.get\('kiosk'\)==='1'/);
 assert.match(app,/\$\('addWeight'\)\.textContent=isStaff\(\)\?'LƯU LƯỢT CÂN':kiosk\?'LƯU TẠM · GUEST':'LƯU LƯỢT CÂN'/);
 assert.match(app,/\$\('weightInput'\)\.value=''/);
 assert.match(app,/void flushQueue\(\)/);
});
test('Local queued readings are idempotent and never represented as committed while quota is exhausted',()=>{
 assert.match(app,/localStorage\.setItem/);
 assert.match(app,/if\(entry\.exists\(\)\)return/);
 assert.match(app,/readQueue\(\)\.filter\(p=>p\.id!==x\.id\)/);
 assert.match(app,/e\?\.code==='resource-exhausted'/);
 assert.match(app,/Chưa lưu được vào Firebase:/);
 assert.match(app,/Hệ thống website tạm thời chưa nhận dữ liệu/);
 assert.match(app,/quotaFailures=Math\.min\(quotaFailures\+1,6\)/);
 assert.doesNotMatch(app,/await loadCurrent\(\);\$\('weightInput'\)\.focus\(\)/);
});

test('Admin waste types use an Excel-style table instead of pipe-delimited textarea',()=>{
 for(const id of ['catalogRows','catalogAdd','saveCatalog','catalogMessage'])assert.ok(page.includes('id="'+id+'"'),id);
 assert.match(page,/<th>Tên loại rác<\/th>/);
 assert.match(page,/<th>Nhóm<\/th>/);
 assert.match(page,/<th>Mã loại rác \(QR\)<\/th>/);
 assert.doesNotMatch(page,/<textarea id="catalog"/);
 assert.match(app,/function addCatalogRow\(/);
 assert.match(app,/function readCatalogRows\(/);
 assert.match(app,/function renderCatalogRows\(/);
 assert.match(app,/new Set\(next\.map\(x=>x\.code\)\)/);
 assert.match(app,/catalogBatch\.set\(doc\(db,'settings','waste_weigh_catalog'\)/);
});

test('QR guest weighing stays local until an authorized login explicitly submits it',()=>{
 assert.match(page,/id="guestCommit"/);
 assert.match(page,/Đăng nhập để lưu vào website/);
 assert.match(app,/const guestStorageKey='ehs-weigh-guest-draft-v1'/);
 assert.match(app,/sessionStorage\.setItem\(guestStorageKey/);
 assert.match(app,/if\(guestMode\)writeGuestQueue\(\[\.\.\.current,record\]\);else writeQueue/);
 assert.match(app,/if\(guestMode\)\{toast\('Đã lưu tạm /);
 assert.match(app,/signInWithPopup\(auth,new GoogleAuthProvider\(\)\)/);
 assert.match(app,/const guestDraft=readGuestQueue\(\)/);
 assert.match(app,/loadCatalog\(\).*?const guestDraft/s);
 assert.match(app,/catalog\.some\(c=>c\.code===x\.code\)/);
});

test('Admin always retains waste weighing access regardless of editor permission matrix',()=>{
 assert.match(app,/function isStaff\(\)\{return !!user&&!!role&&\(String\(role\)\.toLowerCase\(\)==='admin'\|\|may\('waste_weigh'\)\)\}/);
 assert.match(app,/role=String\(member\?\.role\|\|'\'\)\.trim\(\)\.toLowerCase\(\)\|\|null/);
});

test('Current totals, newly entered weigh rows and pending approvals appear in the correct order',()=>{
 const current=page.indexOf('class="current-weigh-summary"');
 const entries=page.indexOf('id="entries"');
 const pending=page.indexOf('id="pendingApproval"');
 assert.ok(current>=0&&entries>current&&pending>entries,'new weigh entries must appear after current totals and before pending approvals');
 assert.match(page,/class="pending-approval-panel"/);
 assert.match(page,/\.current-weigh-summary\{[^}]*background:/);
 assert.match(page,/\.pending-approval-panel\{[^}]*border:/);
 assert.match(app,/item\.className='pending-batch-card'/);
 assert.match(app,/label\.className='pending-batch-label'/);
});

test('Weighing summary displays every batch status, highlights pending rows and sorts newest first',()=>{
 assert.match(page,/<th>Trạng thái<\/th>/);
 assert.match(page,/summary-status-pending/);
 assert.match(page,/summary-status-approved/);
 assert.match(page,/summary-status-weighing/);
 assert.match(page,/summary-row-pending/);
 assert.match(app,/stamp\(b\.updatedAt\)-stamp\(a\.updatedAt\)/);
 assert.match(app,/statusInfo\(x\.status\)/);
 assert.match(app,/colspan="13"/);
});

test('EHS Hub exposes QR weighing with session-aware guest fallback',()=>{
 assert.match(hub,/id="hubWasteWeighQr" data-hub="weighing" href="weighing\/\?kiosk=1">/);
 assert.doesNotMatch(hub,/id="hubWasteWeighQr"[^>]*hidden/);
 assert.match(ehs,/if\(target==='weighing'\)\{event\.preventDefault\(\);pendingQrEntry=true;continueQrEntry\(\);return;\}/);
});
test('QR code and type selector render before Firebase authentication resolves',()=>{
 assert.match(app,/function showQr\(\)[\s\S]*?new window\.QRCode/);
 assert.match(app,/\/\/ Render the QR kiosk immediately from the URL; do not wait for Firebase Auth restoration\.\s*setOptions\(\)/);
});

test('Guest QR reads only the published public waste catalog and never writes official data before authorization',()=>{assert.match(app,/async function loadPublicCatalog\(\)/);assert.match(app,/doc\(db,'public_reports','waste_weigh_catalog'\)/);assert.match(app,/snap\.data\(\)\.published!==true/);assert.match(app,/await loadPublicCatalog\(\)/);assert.match(app,/if\(syncing\|\|!user\|\|!isStaff\(\)/);assert.match(app,/catalogBatch\.set\(doc\(db,'public_reports','waste_weigh_catalog'\)/);assert.match(rules,/year == 'waste_weigh_catalog'/);assert.match(rules,/request\.resource\.data\.categories\.size\(\) <= 100/);});
test('Guest notices are fixed at top and bottom and do not change after each weighing',()=>{const notice='Chưa đăng nhập: dữ liệu chỉ lưu tạm trên thiết bị. Đăng nhập để lưu dữ liệu cân vào hệ thống website.';assert.ok(page.includes(notice));assert.match(app,/const GUEST_NOTICE='Chưa đăng nhập: dữ liệu chỉ lưu tạm trên thiết bị/);assert.match(app,/feedback\(GUEST_NOTICE,true\)/);assert.match(app,/\$\('pendingSync'\)\.textContent=kiosk&&!user&&guestMode\?GUEST_NOTICE/);assert.match(page,/body\.qr-entry #kioskNotices\{order:4/);});

test('Hub QR routes through session-aware choice while direct QR remains a real guest kiosk',()=>{
 assert.match(hub,/href="weighing\/\?kiosk=1"/);
 assert.match(hub,/id="qrEntryChoice"/);
 assert.match(hub,/id="qrChoiceGuest"/);
 assert.match(app,/params\.get\('guest'\)==='1'/);
 assert.match(app,/onSnapshot\(doc\(db,'waste_weigh_batches',id\)/);
 assert.match(app,/onSnapshot\(query\(collection\(db,'waste_weigh_entries'/);
 assert.match(page,/class="row weigh-actions"><button id="addWeight" disabled>LƯU LƯỢT CÂN<\/button><button id="refresh" type="button">KẾT THÚC LƯỢT CÂN<\/button>/);
 assert.match(app,/\$\('refresh'\)\.onclick=finishWeighing/);
 assert.match(app,/async function finishWeighing\(\)[\s\S]*?currentBatchUnsub\?\.\(\)[\s\S]*?category=''[\s\S]*?params\.delete\('type'\)/);
 assert.match(page,/@keyframes ehsWarningBlink/);
 assert.doesNotMatch(page,/class="secondary advanced-only" id="refresh"/);
});

test('Editor and Admin with waste_weigh permission can load and approve pending batches',()=>{
 assert.match(app,/await loadCurrent\(\);if\(may\('waste_weigh'\)\)await loadPending\(\)/);
 assert.match(app,/data-summary-approve/);
 assert.match(app,/may\('waste_weigh'\)&&state\.className==='pending'/);
 assert.match(app,/status:'approved',net:round\(x\.gross-x\.tare\),reviewedBy:user\.uid/);
 assert.match(app,/if\(!may\('waste_weigh'\)\)return;/);
 assert.match(app,/\$\('pendingApproval'\)\.hidden=!may\('waste_weigh'\)/);
 assert.match(rules,/allowed\('waste_weigh'\)[\s\S]*?request\.resource\.data\.status == 'approved'/);
 assert.match(page,/<th>Phê duyệt<\/th>/);
});

test('Only Admin can permanently delete weighing batches and their detail entries',()=>{
 assert.match(app,/async function deleteWeighBatch\(id\)/);
 assert.match(app,/if\(role!=='admin'\)return toast\('Chỉ Admin mới được xóa dữ liệu cân\.'/);
 assert.match(app,/collection\(db,'waste_weigh_entries'\),where\('batchId','==',id\)/);
 assert.match(app,/docs\.slice\(offset,offset\+450\)\.forEach\(item=>part\.delete\(item\.ref\)\)/);
 assert.match(app,/removeBatch\.delete\(doc\(db,'waste_weigh_batches',id\)\)/);
 assert.match(app,/data-summary-delete/);
 assert.match(app,/if\(role==='admin'\)\{/);
 assert.match(rules,/match \/waste_weigh_entries\/\{entryId\}[\s\S]*?allow delete: if admin\(\);/);
 assert.match(rules,/match \/waste_weigh_batches\/\{batchId\}[\s\S]*?allow delete: if admin\(\);/);
 assert.match(page,/<th>Xóa \(Admin\)<\/th>/);
});

test('Admin can adjust tare on approved batches and the approved net plus adjustment audit are updated atomically',()=>{
 assert.match(app,/role==='admin'&&b\.status==='approved'/);
 assert.match(app,/previousTare,previousNet,tareAdjustedBy:user\.uid,tareAdjustedAt:serverTimestamp\(\)/);
 assert.match(app,/net:round\(current\.gross-tare\)/);
 assert.match(rules,/admin\(\) && resource\.data\.status == 'approved'[\s\S]*?'tare','net','previousTare','previousNet','tareAdjustedBy','tareAdjustedAt','updatedAt'/);
 assert.match(rules,/request\.resource\.data\.previousTare == resource\.data\.tare/);
 assert.match(rules,/request\.resource\.data\.net >= resource\.data\.gross - request\.resource\.data\.tare - 0\.001/);
});
test('Approved QR waste is consolidated inside unified reports while preserving legacy manual and Excel input',()=>{
 const report=readFileSync('public/ehs-unified-report.js','utf8');
 assert.match(hub,/id="unifiedReportMount"/);
 assert.match(ehs,/setUnifiedReportRecords\(\[\.\.\.data,\.\.\.reviewData\]\)/);
 assert.match(report,/source==='qr-weigh-approved'/);
 assert.match(ehs,/\}\),gross:Number\(x\.gross\|\|0\),tare:Number\(x\.tare\|\|0\),net:Number/);
 assert.match(report,/id="rptPeriod"/);
 assert.match(report,/value="week"/);
 assert.match(report,/id="rptGroup"/);
 assert.match(report,/QR đã duyệt/);
 assert.match(report,/function exportWorkbook/);
 assert.match(ehs,/where\('status','==','approved'\)/);
 assert.match(ehs,/el\('parseExcel'\)\.onclick/);
 assert.match(ehs,/el\('submitEvidence'\)\.onclick/);
 assert.match(hub,/id="parseExcel"/);
 assert.match(hub,/id="submitEvidence"/);
});

test('Reports render as three compact category cards and approved QR weights stay inside waste reporting',()=>{
 const report=readFileSync('public/ehs-unified-report.js','utf8');
 const styles=readFileSync('public/dashboard-v3.css','utf8');
 assert.match(report,/ehs-report-card/);
 assert.match(report,/data-export-group/);
 assert.match(report,/function exportWorkbook/);
 assert.match(report,/QR đã duyệt/);
 assert.match(report,/qr-weigh-approved/);
 assert.match(report,/value="week"/);
 assert.match(report,/value="year"/);
 assert.match(styles,/#reports \.ehs-report-card/);
 assert.match(ehs,/ehs-unified-report\.js\?v=20270102searchcost1/);
});

test('Kiosk clearly confirms Firebase save and distinguishes Guest local drafts',()=>{
 assert.match(app,/Đã lưu .* vào Firebase · Trạng thái: Chờ phê duyệt/);
 assert.match(app,/Đã lưu tạm .* trên thiết bị\. Chưa có bản ghi Firebase/);
 assert.match(app,/const saved=await flushQueue\(true\)/);
 assert.match(app,/return true;/);
 assert.match(app,/return false;/);
});

test('Pending approval batches remain one compact horizontal row without wrapping',()=>{
 assert.match(page,/#pending \.pending-batch-card\{[\s\S]*?grid-template-columns:minmax\(300px,1fr\) 270px 132px 116px/);
 assert.match(page,/#pending \.pending-batch-label\{[\s\S]*?white-space:nowrap/);
 assert.match(page,/#pending \.pending-tare-row\{[\s\S]*?flex-wrap:nowrap/);
 assert.match(page,/@media\(max-width:760px\)\{[\s\S]*?min-width:920px/);
});


test('Finishing a weighing session refreshes the pending approval list after Firebase sync for every authorized reviewer',()=>{
 assert.match(app,/\$\('refresh'\)\.onclick=finishWeighing/);
 assert.match(app,/async function finishWeighing\(\)[\s\S]*?const saved=await flushQueue\(true\)[\s\S]*?await loadPending\(\)/);
 assert.match(app,/await loadCurrent\(\);if\(may\('waste_weigh'\)&&!compactKiosk\)await loadPending\(\);\s*const guestDraft=readGuestQueue\(\)/);
 assert.match(app,/if\(may\('waste_weigh'\)&&!compactKiosk\)await loadPending\(\)/);
 assert.doesNotMatch(app,/await loadCurrent\(\);if\(role==='admin'\)await loadPending\(\)/);
});

test('Any individual saved weighing row can be cancelled without voiding other entries',()=>{
 assert.doesNotMatch(page,/id="cancelSession"/);
 assert.match(page,/id="kioskHistoryRows"/);
 assert.match(page,/<th>Thao tác<\/th>/);
 assert.match(app,/data-summary-cancel=/);
 assert.match(app,/summaryEntryCache\[id\]=items/);
 assert.match(app,/async function cancelSavedEntry\(entryId,batchIdOverride=null\)/);
 assert.match(app,/canCancel=may\('waste_weigh'\)&&row.status==='pending'/);
 assert.match(app,/data-cancel-entry=/);
 assert.match(app,/data-cancel-kiosk=/);
 assert.match(app,/lastVoidedEntryId:entryId/);
 assert.match(app,/writeQueue\(queued\.filter\(x=>x\.id!==entryId\)\)/);
 assert.match(rules,/lastVoidedEntryId/);
 assert.match(rules,/getAfter\([\s\S]*?lastVoidedEntryId == entryId/);
 assert.match(app,/syncKioskHistoryFromEntries\(\)/);
});

test('Weighing summary shows the operator beside status and records operator identity on new batches and entries',()=>{
 assert.match(page,/<th>Trạng thái<\/th><th>Người cân<\/th>/);
 assert.match(app,/createdByEmail:user\.email\|\|''/);
 assert.match(app,/createdByName:user\.displayName\|\|''/);
 assert.match(app,/const operatorInfo=x=>/);
 assert.match(app,/UID '\+uid\.slice\(0,8\)/);
 assert.match(app,/colspan="13"/);
});

test('Firestore weighing rules allow optional operator name and email without weakening creator identity checks',()=>{
 assert.match(rules,/createdByEmail','createdByName','createdAt/);
 assert.match(rules,/createdByEmail is string/);
 assert.match(rules,/createdByName is string/);
 assert.match(rules,/request\.resource\.data\.createdBy == request\.auth\.uid/);
});
