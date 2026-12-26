import {installI18n,translateDOM,t} from '../i18n.js?v=20261119waste2';
import {installAppCheck} from '../app-check.js';
import {initializeApp,getApps,getApp} from 'https://www.gstatic.com/firebasejs/11.6.0/firebase-app.js';
import {getAuth,GoogleAuthProvider,signInWithPopup,onAuthStateChanged,signOut,setPersistence,browserLocalPersistence} from 'https://www.gstatic.com/firebasejs/11.6.0/firebase-auth.js';
import {getFirestore,collection,doc,getDoc,getDocs,query,where,orderBy,startAfter,limit,onSnapshot,runTransaction,setDoc,writeBatch,serverTimestamp} from 'https://www.gstatic.com/firebasejs/11.6.0/firebase-firestore.js';
import {resolveMember} from '../member-admin.js';
import {loadEhsPermissions,may} from '../ehs-permissions.js?v=20261119weigh1';

const $=id=>document.getElementById(id);
const DEFAULT=[{code:'ctnh-metal-packaging',name:'Bao bì kim loại thải',group:'CTNH'}];
const params=new URLSearchParams(location.search);
const fmt=n=>Number(n||0).toLocaleString('vi-VN',{maximumFractionDigits:3});
const today=()=>{const dt=new Date();return new Date(dt.getTime()-dt.getTimezoneOffset()*60000).toISOString().slice(0,10)};
let auth,db,user=null,role=null,category='',catalog=DEFAULT,batches=[],entries=[],batch=null,revision=0;
let summaryBatches=[];
let summaryEntryCache={};
let currentBatchUnsub=null,currentEntriesUnsub=null,currentWatchId='';
const kiosk=params.has('type')||params.get('guest')==='1'||params.get('kiosk')==='1';
// A QR URL may also be opened by an operator on a desktop. Keep guest/QR behavior,
// but apply the compact kiosk presentation only on narrow screens.
const compactKiosk=kiosk&&window.matchMedia('(max-width: 760px)').matches;
const guestMode=params.has('type')||params.get('guest')==='1';
const recentWeights=[];
function renderKioskHistory(){
 const target=$('kioskHistoryRows');if(!target)return;
 if(guestMode&&!recentWeights.length)recentWeights.push(...readGuestQueue().slice(-100).reverse().map(x=>({id:x.id,batchId:x.batchId,time:x.date+' · Tạm lưu',name:x.name,group:x.group,value:x.value})));
 let rows='';let lastGroup='';
 for(let i=0;i<recentWeights.length;i++){
  const x=recentWeights[i],group=(x.group||'')+' · '+x.name;
  if(group!==lastGroup){rows+='<tr class="history-group"><th colspan="5" style="background:#e7f2f4;text-align:left">'+escape(group)+'</th></tr>';lastGroup=group;}
  rows+='<tr><td>'+(recentWeights.length-i)+'</td><td>'+escape(x.time)+'</td><td>'+escape(x.name)+'</td><td>'+fmt(x.value)+'</td><td>'+(x.voidedAt?'Đã hủy':((batch?.status==='pending'||(!isStaff()&&guestMode))?'<button type="button" class="secondary" data-cancel-kiosk="'+escape(x.id)+'">Hủy lượt</button>':'—'))+'</td></tr>';
 }
 target.innerHTML=rows||'<tr><td colspan="5">Chưa có lượt cân trên thiết bị này</td></tr>';
 target.querySelectorAll('[data-cancel-kiosk]').forEach(button=>button.onclick=()=>cancelSavedEntry(button.dataset.cancelKiosk));
 translateDOM(target);
}
function syncKioskHistoryFromEntries(){
 if(!kiosk)return;
 const active=entries.filter(x=>!x.voidedAt).slice(-100).reverse();
 recentWeights.splice(0,recentWeights.length,...active.map(x=>({id:x.id,batchId:x.batchId,time:x.createdAt?.toDate?.()?.toLocaleTimeString('vi-VN')||'Đang đồng bộ',name:x.name||byCategory()?.name||'',group:x.group||byCategory()?.group||'',value:x.value})));
 renderKioskHistory();
}
document.body.classList.toggle('qr-entry',compactKiosk);
installI18n();
let syncing=false,nextRetryAt=0,submitting=false,retryHandle=null,quotaFailures=0;
const storageKey=()=>user?'ehs-weigh-pending-v1:'+user.uid:null;
const guestStorageKey='ehs-weigh-guest-draft-v1';
const readQueue=()=>{try{const rows=JSON.parse(localStorage.getItem(storageKey())||'[]');return Array.isArray(rows)?rows:[]}catch{return []}};
const readGuestQueue=()=>{try{const rows=JSON.parse(sessionStorage.getItem(guestStorageKey)||'[]');return Array.isArray(rows)?rows:[]}catch{return []}};
function writeQueue(items){localStorage.setItem(storageKey(),JSON.stringify(items))}
function writeGuestQueue(items){sessionStorage.setItem(guestStorageKey,JSON.stringify(items))}
const GUEST_NOTICE='Chưa đăng nhập: dữ liệu chỉ lưu tạm trên thiết bị. Đăng nhập để lưu dữ liệu cân vào hệ thống website.';
function showQueue(){const n=readQueue().length,g=readGuestQueue().length;$('pendingSync').textContent=kiosk&&!user&&guestMode?GUEST_NOTICE:n?`${n} lượt cân đang chờ lưu vào hệ thống website. Không xóa dữ liệu trình duyệt.`:'';$('guestCommit').hidden=!kiosk||!guestMode||g===0||isStaff()}

const feedback=(msg,error=false)=>{ $('status').textContent=msg;$('status').classList.toggle('warn',error)};
const toast=(msg,error=false)=>{$('saveMessage').textContent=msg;$('saveMessage').classList.toggle('warn',error)};
const round=n=>Math.round(n*1000)/1000;
const dateOK=s=>/^\d{4}-\d{2}-\d{2}$/.test(s)&&!Number.isNaN(new Date(s+'T12:00:00').getTime());
const batchId=()=>$('day').value+'_'+category;
const byCategory=()=>catalog.find(c=>c.code===category);
const escape=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function syncCategoryControls(){
 const selected=!!category&&catalog.some(c=>c.code===category);
 $('weightInput').disabled=!selected;$('addWeight').disabled=!selected;
 $('category').disabled=false;$('dialogCategory').disabled=false;
}
function setOptions(){
 const list='<option value="">-- Chọn nhóm / loại rác --</option>'+catalog.map(c=>'<option value="'+escape(c.code)+'">'+escape(c.name+' ('+c.group+')')+'</option>').join('');
 $('category').innerHTML=list;$('dialogCategory').innerHTML=list;
 const fromQr=params.get('type');
 if(kiosk&&fromQr&&/^[a-z0-9-]{2,60}$/.test(fromQr)&&!catalog.some(c=>c.code===fromQr))catalog=[...catalog,{code:fromQr,name:(params.get('name')||fromQr).slice(0,150),group:(params.get('group')||'').slice(0,60)}];
 category=catalog.some(c=>c.code===fromQr)?fromQr:(catalog.some(c=>c.code===category)?category:'');
 $('category').value=category;$('dialogCategory').value=category;
 renderCatalogRows(catalog);
 syncCategoryControls();showQr();
}
function qrUrl(){const url=new URL(location.href);url.search='';url.searchParams.set('type',category);const item=byCategory();if(item){url.searchParams.set('name',item.name);url.searchParams.set('group',item.group)}return url.toString()}
function showQr(){
 $('selectedType').textContent=byCategory()?.name||'';
 $('kioskType').textContent=byCategory()?.name||'Chọn loại rác';
 $('qrCode').replaceChildren();
 if(window.QRCode&&category)new window.QRCode($('qrCode'),{text:qrUrl(),width:170,height:170});
 else $('qrCode').textContent=qrUrl();
}
function isStaff(){return !!user&&!!role&&(String(role).toLowerCase()==='admin'||may('waste_weigh'))}
function refreshVisibility(){
 const guestKiosk=kiosk&&!user&&guestMode;
 $('staff').hidden=!isStaff();$('session').hidden=!(isStaff()||guestKiosk);$('admin').hidden=role!=='admin';$('pendingApproval').hidden=!may('waste_weigh');$('weighSummary').hidden=!isStaff()||compactKiosk;
 $('login').hidden=!!user;$('logout').hidden=!user;
 $('account').textContent=user?(user.email+' · '+(role||'chưa cấp quyền')):guestKiosk?'Chế độ khách · Chưa đăng nhập':'Chưa đăng nhập EHS';
 document.body.classList.toggle('kiosk-ready',compactKiosk&&isStaff());
 syncCategoryControls();
 $('addWeight').textContent=isStaff()?'LƯU LƯỢT CÂN':kiosk?'LƯU TẠM · GUEST':'LƯU LƯỢT CÂN';
 $('guestCommit').hidden=!guestKiosk||readGuestQueue().length===0;
}
async function loadPublicCatalog(){
 try{const snap=await getDoc(doc(db,'public_reports','waste_weigh_catalog'));if(!snap.exists()||snap.data().published!==true||!Array.isArray(snap.data().categories))return;const valid=snap.data().categories.filter(c=>c&&/^[a-z0-9-]{2,60}$/.test(c.code)&&typeof c.name==='string'&&c.name.trim()&&typeof c.group==='string');if(valid.length)catalog=valid;}catch(error){console.warn('Không tải được danh mục QR công khai:',error)}
}
async function loadCatalog(){
 try{
  const snap=await getDoc(doc(db,'settings','waste_weigh_catalog'));
  if(snap.exists()&&Array.isArray(snap.data().categories)){
   const valid=snap.data().categories.filter(c=>/^[a-z0-9-]{2,60}$/.test(c.code)&&typeof c.name==='string'&&c.name.trim());
   if(valid.length)catalog=valid;
  }
  try{localStorage.setItem('ehs-weigh-catalog:'+user.uid,JSON.stringify(catalog))}catch{}
 }catch(e){
  if(!quotaError(e))throw e;
  // Catalog is not authorization. Role/permission checks already succeeded.
  try{
   const cached=JSON.parse(localStorage.getItem('ehs-weigh-catalog:'+user.uid)||'[]');
   if(Array.isArray(cached)&&cached.length)catalog=cached;
  }catch{}
  feedback('Firebase vượt quota đọc dữ liệu. Dùng danh mục đã lưu trên thiết bị, lượt cân sẽ CHƯA đồng bộ.',true);
 }
 if(role==='admin'){
  try{const published=await getDoc(doc(db,'public_reports','waste_weigh_catalog'));const current=published.exists()?published.data():null;if(!current||current.published!==true||JSON.stringify(current.categories)!==JSON.stringify(catalog))await setDoc(doc(db,'public_reports','waste_weigh_catalog'),{published:true,categories:catalog,updatedBy:user.uid,updatedAt:serverTimestamp()});}catch(error){console.warn('Admin chưa thể đồng bộ danh mục QR công khai:',error)}
 }
 setOptions();
}
async function loadCurrent(){
 if(!isStaff())return;
 if(!dateOK($('day').value)||!category)return toast('Ngày hoặc loại rác không hợp lệ',true);
 const id=batchId();
 if(currentWatchId!==id){
  currentBatchUnsub?.();currentEntriesUnsub?.();
  currentBatchUnsub=null;currentEntriesUnsub=null;currentWatchId=id;
 }
 const snap=await getDoc(doc(db,'waste_weigh_batches',id));
 if(currentWatchId!==id)return;
 batch=snap.exists()?{id,...snap.data()}:null;
 const rows=await getDocs(query(collection(db,'waste_weigh_entries'),where('batchId','==',id)));
 if(currentWatchId!==id)return;
 entries=rows.docs.map(x=>({id:x.id,...x.data()})).sort((a,b)=>((a.createdAt?.seconds||0)-(b.createdAt?.seconds||0))||((a.createdAt?.nanoseconds||0)-(b.createdAt?.nanoseconds||0)));
 syncKioskHistoryFromEntries();
 renderTotals();
 // Keep the selected date/type live: operators no longer need to press a reload button.
 if(!currentBatchUnsub)currentBatchUnsub=onSnapshot(doc(db,'waste_weigh_batches',id),live=>{
  if(currentWatchId!==id)return;
  batch=live.exists()?{id,...live.data()}:null;renderTotals();
 },error=>feedback('Không tự cập nhật được lô cân: '+error.message,true));
 if(!currentEntriesUnsub)currentEntriesUnsub=onSnapshot(query(collection(db,'waste_weigh_entries'),where('batchId','==',id)),live=>{
  if(currentWatchId!==id)return;
  entries=live.docs.map(x=>({id:x.id,...x.data()})).sort((a,b)=>((a.createdAt?.seconds||0)-(b.createdAt?.seconds||0))||((a.createdAt?.nanoseconds||0)-(b.createdAt?.nanoseconds||0)));
  syncKioskHistoryFromEntries();
  renderTotals();
 },error=>feedback('Không tự cập nhật được chi tiết lượt cân: '+error.message,true));
}
function renderTotals(){
 const gross=Number(batch?.gross||0);
 $('count').textContent=String(batch?.count||0);
 $('gross').textContent=fmt(gross)+' kg';
 $('tare').value=String(batch?.tare??0);
 $('hasTare').checked=Number(batch?.tare||0)>0;
 updateTareVisibility();
 $('net').textContent=fmt(Math.max(0,round(gross-Number(batch?.tare||0))))+' kg';
 $('state').textContent=({pending:'Chờ phê duyệt',approved:'Đã duyệt',rejected:'Đã từ chối'})[batch?.status]||'Chưa nhập';
 const editing=(!batch||batch.status==='pending');
 $('weightInput').disabled=!editing;
 $('addWeight').disabled=!editing;
 $('hasTare').disabled=!editing;$('tare').disabled=!editing||!$('hasTare').checked;$('saveTare').disabled=!editing;
 if(!compactKiosk){
  const activeEntries=entries.filter(x=>!x.voidedAt);
  $('entries').innerHTML=activeEntries.map((x,i)=>'<tr><td>'+(i+1)+'</td><td>'+escape(x.createdAt?.toDate?.()?.toLocaleString('vi-VN')||'Đang đồng bộ')+'</td><td>'+fmt(x.value)+'</td><td>'+(batch?.status==='pending'?'<button type="button" class="secondary" data-cancel-entry="'+escape(x.id)+'">Hủy lượt</button>':'—')+'</td></tr>').join('')||'<tr><td colspan="4">Chưa có lượt cân</td></tr>';
  document.querySelectorAll('[data-cancel-entry]').forEach(button=>button.onclick=()=>cancelSavedEntry(button.dataset.cancelEntry));
 }
 showQueue();
}
const quotaError=e=>e?.code==='resource-exhausted'||/quota.exceeded|resource.exhausted/i.test(String(e?.message||''));
async function flushQueue(force=false){
 if(syncing||!user||!isStaff()||(!force&&Date.now()<nextRetryAt))return false;
 syncing=true;
 try{
  let queue=readQueue();
  while(queue.length){
   const x=queue[0],entryRef=doc(db,'waste_weigh_entries',x.id);
   const batchRef=doc(db,'waste_weigh_batches',x.batchId);
   const result=await runTransaction(db,async tx=>{
    const entry=await tx.get(entryRef);
    const existing=await tx.get(batchRef);
    if(entry.exists())return {batch:existing.exists()?existing.data():null};
    if(existing.exists()&&existing.data().status!=='pending')throw Error('Lô cân đã được phê duyệt; dữ liệu lưu tạm cần Admin kiểm tra.');
    const old=existing.exists()?existing.data():null;
    const next=round(Number(old?.gross||0)+x.value);
    const count=Number(old?.count||0)+1;
    const nextTare=round(Number(old?.tare||0)+Number(x.tare||0));
    if(existing.exists())tx.update(batchRef,{gross:next,count,tare:nextTare,lastEntryId:entryRef.id,updatedAt:serverTimestamp()});
    else tx.set(batchRef,{date:x.date,code:x.code,name:x.name,group:x.group,gross:next,count:1,tare:nextTare,lastEntryId:entryRef.id,status:'pending',createdBy:user.uid,createdByEmail:user.email||'',createdByName:user.displayName||'',createdAt:serverTimestamp(),updatedAt:serverTimestamp()});
    tx.set(entryRef,{batchId:x.batchId,date:x.date,code:x.code,value:x.value,tare:Number(x.tare||0),createdBy:user.uid,createdByEmail:user.email||'',createdByName:user.displayName||'',createdAt:serverTimestamp()});
    return {batch:{...(old||{}),gross:next,count,tare:nextTare,status:'pending'}};
   });
   if(x.batchId===batchId()&&result.batch){batch={id:x.batchId,...result.batch};renderTotals()}
   // Preserve entries appended while the asynchronous Firebase transaction was running.
   writeQueue(readQueue().filter(p=>p.id!==x.id));
   queue=readQueue();
  }
  nextRetryAt=0;quotaFailures=0;
  toast('Đã lưu tất cả lượt cân vào Firebase · Chờ phê duyệt.');
  return true;
 }catch(e){
  if(quotaError(e)){
   quotaFailures=Math.min(quotaFailures+1,6);
   const waitMs=Math.min(3600000,60000*Math.pow(2,quotaFailures-1));
   nextRetryAt=Date.now()+waitMs;
   if(retryHandle)clearTimeout(retryHandle);
   retryHandle=setTimeout(()=>{retryHandle=null;void flushQueue()},waitMs);
   toast('Hệ thống website tạm thời chưa nhận dữ liệu. Lượt cân vẫn lưu trên thiết bị; sẽ tự thử lại sau '+Math.ceil(waitMs/60000)+' phút. Không xóa dữ liệu trình duyệt.',true);
  }else toast('Chưa lưu được vào Firebase: '+e.message+' — dữ liệu tạm vẫn nằm trên máy.',true);
  return false;
 }finally{syncing=false;showQueue()}
}
function summaryRange(){
 const raw=$('summaryDate').value;
 const month=$('summaryPeriod').value==='month';
 const start=month?raw+'-01':raw;
 if(!dateOK(start))throw Error('Vui lòng chọn ngày hợp lệ.');
 // Use an exclusive upper bound to avoid timezone ambiguity.
 const next=new Date(start+'T12:00:00');if(month)next.setMonth(next.getMonth()+1);else next.setDate(next.getDate()+1);
 const exclusive=next.getFullYear()+'-'+String(next.getMonth()+1).padStart(2,'0')+'-'+String(next.getDate()).padStart(2,'0');
 return {start,exclusive};
}
function selectSummaryType(code){
 const matching=summaryBatches.filter(b=>b.code===code&&(b.status==='pending'||(role==='admin'&&b.status==='approved')));
 const panel=$('summaryTareEditor');panel.hidden=false;panel.dataset.code=code;
 const selected=summaryBatches.find(b=>b.code===code);
 $('summaryTareName').textContent=(selected?.group||'')+' / '+(selected?.name||code);
 $('summaryTareBatch').innerHTML=matching.map(b=>'<option value="'+escape(b.id)+'">'+escape(b.date)+' · '+fmt(b.gross)+' kg · '+b.count+' lượt · '+(b.status==='approved'?'Đã duyệt':'Chờ duyệt')+'</option>').join('')||'<option value="">Không có lô được phép chỉnh sửa</option>';
 $('summaryTareSave').disabled=!matching.length;
 updateSummaryTareDetail();
}
function updateSummaryTareDetail(){
 const b=summaryBatches.find(x=>x.id===$('summaryTareBatch').value);
 $('summaryTareValue').value=String(b?.tare??0);
 $('summaryTareDetail').textContent=b?'Tổng cân: '+fmt(b.gross)+' kg · Trừ bì hiện tại: '+fmt(b.tare||0)+' kg · Ròng: '+fmt(round(b.gross-(b.tare||0)))+' kg · '+(b.status==='approved'?'Đã duyệt · Chỉnh sửa Admin sẽ cập nhật lại Nhật ký EHS và lưu dấu lần điều chỉnh.':'Chờ duyệt'):'Chọn lô cân để chỉnh sửa trừ bì.';
}
$('summaryTareBatch').onchange=updateSummaryTareDetail;
$('summaryTareSave').onclick=async()=>{
 const id=$('summaryTareBatch').value,b=summaryBatches.find(x=>x.id===id),raw=$('summaryTareValue').value.trim(),tare=Number(raw);
 if(!b||!(b.status==='pending'||(role==='admin'&&b.status==='approved'))||!raw||!Number.isFinite(tare)||tare<0||tare>b.gross)return toast('Lô không còn quyền chỉnh sửa hoặc trừ bì không hợp lệ.',true);
 const approved=b.status==='approved';
 if(approved&&role!=='admin')return toast('Chỉ Admin được điều chỉnh lô đã duyệt.',true);
 if(!confirm((approved?'ADMIN ĐIỀU CHỈNH LÔ ĐÃ DUYỆT. Nhật ký EHS sẽ cập nhật theo số ròng mới. ':'')+'Xác nhận trừ bì '+fmt(tare)+' kg cho '+b.name+' ngày '+b.date+'?'))return;
 $('summaryTareSave').disabled=true;
 try{
  await runTransaction(db,async tx=>{
   const ref=doc(db,'waste_weigh_batches',id),snap=await tx.get(ref);
   if(!snap.exists())throw Error('Không tìm thấy lô cân');
   const current=snap.data();
   if(tare>current.gross)throw Error('Trừ bì không được lớn hơn tổng cân');
   if(current.status==='pending'){
    tx.update(ref,{tare,updatedAt:serverTimestamp()});
   }else if(current.status==='approved'&&role==='admin'){
    const previousTare=Number(current.tare||0),previousNet=Number(current.net??(current.gross-previousTare));
    tx.update(ref,{tare,net:round(current.gross-tare),previousTare,previousNet,tareAdjustedBy:user.uid,tareAdjustedAt:serverTimestamp(),updatedAt:serverTimestamp()});
   }else throw Error('Trạng thái lô đã thay đổi; tải lại thống kê.');
  });
  toast(approved?'Admin đã điều chỉnh trừ bì. Khối lượng ròng trong Nhật ký EHS sẽ được cập nhật khi tải lại.':'Đã lưu trừ bì '+fmt(tare)+' kg cho '+b.name+'.');
  await loadSummary();if(id===batchId())await loadCurrent();if(may('waste_weigh'))await loadPending();
 }catch(e){toast('Không lưu được trừ bì: '+e.message,true)}
 finally{$('summaryTareSave').disabled=false}
};
async function viewSummaryEntries(id){
 const row=summaryBatches.find(x=>x.id===id),detail=$('summary-detail-'+id);
 if(!row||!detail)return;
 const opening=detail.hidden;
 detail.hidden=!opening;
 if(!opening)return;
 const content=detail.querySelector('.summary-entry-content');
 content.textContent='Đang tải chi tiết các lượt cân…';
 try{
  const result=await getDocs(query(collection(db,'waste_weigh_entries'),where('batchId','==',id),limit(500)));
  const items=result.docs.map(snap=>({id:snap.id,...snap.data()})).filter(x=>!x.voidedAt).sort((a,b)=>((a.createdAt?.seconds||0)-(b.createdAt?.seconds||0))||((a.createdAt?.nanoseconds||0)-(b.createdAt?.nanoseconds||0)));
  summaryEntryCache[id]=items;
  const canCancel=may('waste_weigh')&&row.status==='pending';
  content.innerHTML='<div class="summary-detail-heading"><strong>'+escape(row.date)+' · '+escape(row.name)+'</strong><span>'+items.length+' lượt · Tổng '+fmt(row.gross)+' kg</span></div><div class="summary-detail-scroll"><table><thead><tr><th>STT</th><th>Thời gian</th><th>Khối lượng (kg)</th><th>Trừ bì lượt (kg)</th><th>Thao tác</th></tr></thead><tbody>'+items.map((x,i)=>'<tr><td>'+(i+1)+'</td><td>'+escape(x.createdAt?.toDate?.()?.toLocaleString('vi-VN')||'—')+'</td><td>'+fmt(x.value)+'</td><td>'+fmt(x.tare||0)+'</td><td>'+(canCancel?'<button type="button" class="secondary summary-cancel-entry" data-summary-cancel="'+escape(x.id)+'" data-summary-batch="'+escape(id)+'">Hủy lượt</button>':'—')+'</td></tr>').join('')+'</tbody></table></div>'+(items.length?'':'<p class="muted">Không tìm thấy chi tiết lượt cân cho lô này.</p>');
  content.querySelectorAll('[data-summary-cancel]').forEach(button=>button.onclick=()=>cancelSavedEntry(button.dataset.summaryCancel,button.dataset.summaryBatch));
 }catch(error){content.textContent='Không tải được chi tiết lượt cân: '+error.message}
}
async function loadSummary(){
 if(!isStaff()||compactKiosk)return;
 const status=$('summaryStatus'),button=$('summaryLoad');button.disabled=true;
 status.textContent='Đang tải các lô cân theo kỳ...';
 try{
  const {start,exclusive}=summaryRange();
  const result=await getDocs(query(collection(db,'waste_weigh_batches'),where('date','>=',start),where('date','<',exclusive)));
  const term=$('summarySearch').value.trim().toLocaleLowerCase('vi');
  summaryBatches=[];
  for(const snap of result.docs){
   const x=snap.data();if(Number(x.count||0)<=0)continue;const name=String(x.name||''),group=String(x.group||''),code=String(x.code||'');
   if(term&&!(name+' '+group+' '+code).toLocaleLowerCase('vi').includes(term))continue;
   summaryBatches.push({id:snap.id,...x});
  }
  const stamp=value=>value?.toMillis?.()??(Number.isFinite(value?.seconds)?value.seconds*1000:0);
  const rows=summaryBatches.slice().sort((a,b)=>String(b.date||'').localeCompare(String(a.date||''))||stamp(b.updatedAt)-stamp(a.updatedAt)||stamp(b.createdAt)-stamp(a.createdAt)||String(a.group).localeCompare(String(b.group),'vi')||String(a.name).localeCompare(String(b.name),'vi'));
  const statusInfo=value=>{
   const key=String(value||'').trim().toLowerCase();
   if(['approved','approve','đã duyệt'].includes(key))return {label:'Đã duyệt',className:'approved'};
   if(['pending','unapproved','chờ duyệt','chưa duyệt'].includes(key))return {label:'Chưa duyệt',className:'pending'};
   if(['weighing','in_progress','in-progress','draft','đang cân'].includes(key))return {label:'Đang cân',className:'weighing'};
   if(['rejected','declined','đã từ chối'].includes(key))return {label:'Đã từ chối',className:'rejected'};
   return {label:key?String(value):'Chưa xác định',className:'unknown'};
  };
  const operatorInfo=x=>{const name=String(x.createdByName||'').trim(),email=String(x.createdByEmail||'').trim(),uid=String(x.createdBy||'').trim();const label=name||email||(uid?'UID '+uid.slice(0,8)+'…':'Chưa có dữ liệu');return {label,full:email||uid||label};};
   $('summaryRows').innerHTML=rows.map(x=>{
    const state=statusInfo(x.status),rowClass=state.className==='pending'?'summary-row-pending':state.className==='approved'?'summary-row-approved':'',operator=operatorInfo(x);
    return '<tr class="'+rowClass+'"><td class="summary-date-cell">'+escape(x.date||'—')+'</td><td>'+escape(x.group||'')+'</td><td>'+escape(x.name||'')+'</td><td class="summary-status-cell"><span class="summary-status-badge summary-status-'+state.className+'">'+state.label+'</span></td><td title="'+escape(operator.full)+'" style="max-width:190px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">'+escape(operator.label)+'</td><td class="summary-count-cell">'+fmt(x.count)+'</td><td><button type="button" class="secondary summary-view-button" data-summary-view="'+escape(x.id)+'">Xem lượt</button></td><td>'+fmt(x.gross)+'</td><td>'+fmt(x.tare)+'</td><td>'+fmt(Math.max(0,round(x.gross-x.tare)))+'</td><td><button type="button" class="secondary" data-summary-code="'+escape(x.code)+'">Chọn / trừ bì</button></td><td>'+(may('waste_weigh')&&state.className==='pending'?'<button type="button" class="primary" data-summary-approve="'+escape(x.id)+'">Phê duyệt</button>':'—')+'</td><td>'+(role==='admin'?'<button type="button" class="secondary" data-summary-delete="'+escape(x.id)+'">Xóa</button>':'—')+'</td></tr><tr class="summary-entry-detail" id="summary-detail-'+escape(x.id)+'" hidden><td colspan="13"><div class="summary-entry-content">Đang chờ mở chi tiết lượt cân…</div></td></tr>';
   }).join('')||'<tr><td colspan="13">Không có dữ liệu phù hợp.</td></tr>';
   document.querySelectorAll('[data-summary-code]').forEach(button=>button.onclick=()=>selectSummaryType(button.dataset.summaryCode));
  document.querySelectorAll('[data-summary-view]').forEach(button=>button.onclick=()=>viewSummaryEntries(button.dataset.summaryView));
  document.querySelectorAll('[data-summary-delete]').forEach(button=>button.onclick=()=>deleteWeighBatch(button.dataset.summaryDelete));
  document.querySelectorAll('[data-summary-approve]').forEach(button=>button.onclick=async()=>{
   const id=button.dataset.summaryApprove,row=summaryBatches.find(x=>x.id===id);
   if(!row||row.status!=='pending'||!may('waste_weigh'))return toast('Lô không còn ở trạng thái chờ duyệt.',true);
   if(!confirm('Phê duyệt lô '+row.date+' / '+row.name+'? Dữ liệu ròng sẽ được đưa vào Nhật ký EHS.'))return;
   button.disabled=true;
   try{
    await runTransaction(db,async tx=>{
     const ref=doc(db,'waste_weigh_batches',id),snap=await tx.get(ref);
     if(!snap.exists()||snap.data().status!=='pending')throw Error('Lô đã được xử lý');
     const x=snap.data();
     if(!Number.isFinite(x.gross)||!Number.isFinite(x.tare)||x.tare<0||x.tare>x.gross||x.count<1)throw Error('Khối lượng không hợp lệ');
     tx.update(ref,{status:'approved',net:round(x.gross-x.tare),reviewedBy:user.uid,reviewedAt:serverTimestamp(),updatedAt:serverTimestamp()});
    });
    await loadSummary();await loadPending();if(row.id===batchId())await loadCurrent();
    toast('Đã phê duyệt lô '+row.name+'. Dữ liệu ròng đã được liên kết với Nhật ký EHS.');
   }catch(error){toast('Phê duyệt thất bại: '+error.message,true);button.disabled=false}
  });
  const gross=rows.reduce((a,x)=>a+x.gross,0),tare=rows.reduce((a,x)=>a+x.tare,0);
  $('summaryTotal').textContent='Tổng cân: '+fmt(gross)+' kg · Trừ bao bì: '+fmt(tare)+' kg · Ròng: '+fmt(Math.max(0,round(gross-tare)))+' kg';
  status.textContent='Đã thống kê '+result.size+' lô trong kỳ; '+rows.length+' lô phù hợp. Đã hiển thị trạng thái từng lô; dữ liệu mới nhất được xếp trên cùng.';
  if($('summaryTareEditor').hidden===false){const code=$('summaryTareEditor').dataset.code;selectSummaryType(code)}
 }catch(e){status.textContent='Không tải được thống kê: '+e.message;}
 finally{button.disabled=false}
}
$('summaryDate').value=today();
$('summaryPeriod').onchange=()=>{$('summaryDate').type=$('summaryPeriod').value==='month'?'month':'date';$('summaryDate').value=$('summaryPeriod').value==='month'?today().slice(0,7):today()};
$('summaryLoad').onclick=loadSummary;


async function cancelSavedEntry(entryId,batchIdOverride=null){
 const sourceBatchId=batchIdOverride||batch?.id;
 const target=entries.find(x=>x.id===entryId)||recentWeights.find(x=>x.id===entryId)||(sourceBatchId&&summaryEntryCache[sourceBatchId]?.find(x=>x.id===entryId));
 if(!target)return toast('Không tìm thấy lượt cân cần hủy. Hãy tải lại chi tiết báo cáo.',true);
 if(!isStaff()){
  if(!guestMode)return toast('Cần đăng nhập tài khoản có quyền cân để hủy lượt chính thức.',true);
  const draft=readGuestQueue(),found=draft.find(x=>x.id===entryId);
  if(!found)return toast('Lượt này đã đồng bộ hoặc không còn là dữ liệu tạm.',true);
  if(!confirm('Hủy riêng lượt cân '+fmt(found.value)+' kg? Các lượt khác vẫn được giữ nguyên.'))return;
  writeGuestQueue(draft.filter(x=>x.id!==entryId));
  const idx=recentWeights.findIndex(x=>x.id===entryId);if(idx>=0)recentWeights.splice(idx,1);
  renderKioskHistory();showQueue();toast('Đã hủy riêng lượt cân tạm '+fmt(found.value)+' kg.');return true;
 }
 const targetBatch=(sourceBatchId&&summaryBatches.find(x=>x.id===sourceBatchId))||(batch?.id===sourceBatchId?batch:null);
 if(!sourceBatchId||!targetBatch||targetBatch.status!=='pending')return toast('Chỉ được hủy lượt trong lô đang chờ phê duyệt.',true);
 if(!may('waste_weigh'))return toast('Tài khoản không có quyền hủy lượt cân.',true);
 const queued=readQueue(),local=queued.find(x=>x.id===entryId);
 if(local){
  if(!confirm('Hủy riêng lượt cân chưa đồng bộ '+fmt(local.value)+' kg? Các lượt khác vẫn được giữ nguyên.'))return;
  writeQueue(queued.filter(x=>x.id!==entryId));
  const idx=recentWeights.findIndex(x=>x.id===entryId);if(idx>=0)recentWeights.splice(idx,1);
  renderKioskHistory();showQueue();toast('Đã hủy riêng lượt cân chưa đồng bộ.');return true;
 }
 if(queued.some(x=>x.batchId===sourceBatchId))return toast('Lô còn lượt cân chưa đồng bộ. Đồng bộ xong rồi mới hủy lượt đã lưu trên website.',true);
 const current=target;
 if(current.voidedAt||current.batchId!==sourceBatchId)return toast('Lượt cân đã thay đổi. Hãy tải lại chi tiết.',true);
 if(!confirm('Hủy riêng lượt cân '+fmt(current.value)+' kg? Tổng cân, số lượt và trừ bì sẽ tự tính lại; các lượt khác vẫn giữ nguyên.'))return;
 const button=document.querySelector('[data-cancel-entry="'+CSS.escape(entryId)+'"],[data-cancel-kiosk="'+CSS.escape(entryId)+'"],[data-summary-cancel="'+CSS.escape(entryId)+'"]');if(button)button.disabled=true;
 try{
  const entryRef=doc(db,'waste_weigh_entries',entryId),batchRef=doc(db,'waste_weigh_batches',sourceBatchId);
  await runTransaction(db,async tx=>{
   const [entrySnap,batchSnap]=await Promise.all([tx.get(entryRef),tx.get(batchRef)]);
   if(!entrySnap.exists()||!batchSnap.exists())throw Error('Không tìm thấy lượt cân hoặc lô cân.');
   const e=entrySnap.data(),b=batchSnap.data();
   if(b.status!=='pending'||e.voidedAt||e.batchId!==sourceBatchId)throw Error('Lô đã thay đổi hoặc được phê duyệt; không thể hủy.');
   const value=Number(e.value),tare=Number(e.tare||0),gross=round(Number(b.gross)-value),nextTare=round(Number(b.tare||0)-tare),count=Number(b.count)-1;
   if(!Number.isFinite(value)||value<=0||gross<-.001||nextTare<-.001||count<0)throw Error('Dữ liệu tổng hợp không hợp lệ.');
   let nextLast=b.lastEntryId;
   if(b.lastEntryId===entryId){
    const known=summaryEntryCache[sourceBatchId]||entries.filter(x=>x.batchId===sourceBatchId);
    const remaining=known.filter(x=>!x.voidedAt&&x.id!==entryId).sort((a,b)=>((b.createdAt?.seconds||0)-(a.createdAt?.seconds||0))||((b.createdAt?.nanoseconds||0)-(a.createdAt?.nanoseconds||0)));
    nextLast=remaining[0]?.id||null;
   }
   tx.update(entryRef,{voidedAt:serverTimestamp(),voidedBy:user.uid});
   tx.update(batchRef,{gross:Math.max(0,gross),count,tare:Math.max(0,nextTare),lastEntryId:nextLast,lastVoidedEntryId:entryId,updatedAt:serverTimestamp()});
  });
  summaryEntryCache[sourceBatchId]=(summaryEntryCache[sourceBatchId]||[]).filter(x=>x.id!==entryId);
  if(batch?.id===sourceBatchId)await loadCurrent();
  if(may('waste_weigh')&&!compactKiosk){await loadPending();await loadSummary();}
  if(kiosk)syncKioskHistoryFromEntries();
  toast('Đã hủy riêng lượt cân '+fmt(current.value)+' kg. Các lượt khác được giữ nguyên; lịch sử vẫn lưu dấu đã hủy.');return true;
 }catch(e){toast('Không hủy được lượt cân: '+e.message,true);if(button)button.disabled=false;return false}
}
async function addWeight(){
 if(submitting)return;
 if(!isStaff()&&!kiosk)return toast('Vui lòng đăng nhập để nhập cân.',true);
 if(kiosk&&$('day').value!==today()){
$('day').value=today();await loadCurrent()}
 const raw=$('weightInput').value.trim(),value=Number(raw),item=byCategory(),date=$('day').value;
 const tareRaw=$('qrHasTare').checked?$('qrTare').value.trim():'';
 const tare=tareRaw===''?0:Number(tareRaw);
 if(!raw||!dateOK(date)||!item||!Number.isFinite(value)||value<=0||value>100000)return toast('Nhập khối lượng từ 0,001 đến 100.000 kg',true);
 if(!Number.isFinite(tare)||tare<0||tare>value)return toast('Trừ bì phải từ 0 đến khối lượng lượt cân.',true);
 if(batch?.status&&batch.status!=='pending')return toast('Lô cân đã khóa, cần chọn ngày hoặc loại khác.',true);
 submitting=true;$('addWeight').disabled=true;
 try{
  const guestMode=!isStaff();
  const current=guestMode?readGuestQueue():readQueue();
  if(current.length>=300)throw Error('Bộ nhớ tạm đã có 300 lượt. Hãy đăng nhập và đồng bộ trước khi nhập thêm.');
  const record={id:crypto.randomUUID().replace(/-/g,''),batchId:date+'_'+item.code,date,code:item.code,name:item.name,group:item.group,value:round(value),tare:round(tare)};
  if(guestMode)writeGuestQueue([...current,record]);else writeQueue([...current,record]);
  recentWeights.unshift({id:record.id,batchId:record.batchId,time:new Date().toLocaleTimeString('vi-VN'),name:item.name,group:item.group,value:record.value});
  if(recentWeights.length>100)recentWeights.length=100;
  renderKioskHistory();
  $('weightInput').value='';$('qrTare').value='';
  if(guestMode){toast('Đã lưu tạm '+fmt(value)+' kg trên thiết bị. Chưa có bản ghi Firebase; hãy đăng nhập tài khoản được cấp quyền để đồng bộ.',true);}
  else{
   toast('Đang lưu '+fmt(value)+' kg vào Firebase…');
   const saved=await flushQueue(true);
   if(saved&&!readQueue().some(x=>x.id===record.id))toast('Đã lưu '+fmt(value)+' kg vào Firebase · Trạng thái: Chờ phê duyệt.');
   else toast('Chưa lưu được lên Firebase. '+fmt(value)+' kg vẫn còn trong hàng chờ trên thiết bị; không xóa dữ liệu.',true);
  }
  showQueue();$('weightInput').focus();
 }catch(e){toast('Không ghi được lượt cân: '+e.message+'. Số đang nhập được giữ nguyên.',true)}
 finally{submitting=false;$('addWeight').disabled=batch?.status==='approved';$('weightInput').focus()}
}
function updateQrTareVisibility(){
 $('qrTareField').hidden=!$('qrHasTare').checked;
 $('dialogTareField').hidden=!$('dialogHasTare').checked;
}
$('qrHasTare').onchange=updateQrTareVisibility;
$('dialogHasTare').onchange=updateQrTareVisibility;
function updateTareVisibility(){
 const enabled=$('hasTare').checked;
 $('tareField').hidden=!enabled;
 $('saveTare').hidden=!enabled;
 $('tare').disabled=!enabled||!!(batch&&batch.status!=='pending');
}
$('hasTare').onchange=updateTareVisibility;
async function saveTare(){
 if(!$('hasTare').checked)return toast('Tích chọn loại cần trừ bao bì trước khi lưu.',true);
 const tare=Number($('tare').value),id=batchId();
 if(!batch||batch.status!=='pending'||!Number.isFinite(tare)||tare<0||tare>Number(batch.gross))return toast('Bao bì phải từ 0 đến tổng khối lượng cân',true);
 try{
  await runTransaction(db,async tx=>{
   const ref=doc(db,'waste_weigh_batches',id),snap=await tx.get(ref);
   if(!snap.exists()||snap.data().status!=='pending'||tare>snap.data().gross)throw Error('Lô cân đã thay đổi hoặc khóa');
   tx.update(ref,{tare,updatedAt:serverTimestamp()});
  });
  toast('Đã lưu bao bì '+fmt(tare)+' kg; chờ Admin phê duyệt.');
  await loadCurrent();
 }catch(e){toast('Không lưu được bao bì: '+e.message,true)}
}
let pendingCursor=null;
async function deleteWeighBatch(id){
 if(role!=='admin')return toast('Chỉ Admin mới được xóa dữ liệu cân.',true);
 const row=summaryBatches.find(x=>x.id===id)||batches.find(x=>x.id===id);
 const label=row?(row.date+' · '+row.name):id;
 if(!confirm('XÓA VĨNH VIỄN lô cân '+label+'? Toàn bộ '+(row?.count||'')+' lượt chi tiết sẽ bị xóa. Thao tác không thể hoàn tác.'))return;
 try{
  const details=await getDocs(query(collection(db,'waste_weigh_entries'),where('batchId','==',id)));
  const docs=details.docs;
  for(let offset=0;offset<docs.length;offset+=450){
   const part=writeBatch(db);
   docs.slice(offset,offset+450).forEach(item=>part.delete(item.ref));
   await part.commit();
  }
  const removeBatch=writeBatch(db);
  removeBatch.delete(doc(db,'waste_weigh_batches',id));
  await removeBatch.commit();
  pendingCursor=null;
  toast('Đã xóa lô cân '+label+' và '+docs.length+' lượt chi tiết.');
  await Promise.all([loadSummary(),loadPending()]);
  if(id===batchId())await loadCurrent();
 }catch(error){toast('Xóa chưa hoàn tất: '+error.message+'. Hãy tải lại danh sách và kiểm tra lô trước khi thử lại.',true)}
}
async function loadPending(nextPage=false){
 if(!may('waste_weigh'))return;
 // Keep the query index-free until the composite index is deployed and READY.
 const clauses=[where('status','==','pending')];
 if(nextPage&&pendingCursor)clauses.push(startAfter(pendingCursor));
 clauses.push(limit(100));
 const q=await getDocs(query(collection(db,'waste_weigh_batches'),...clauses));
 pendingCursor=q.docs.length===100?q.docs[q.docs.length-1]:null;
 batches=q.docs.map(x=>({id:x.id,...x.data()})).filter(x=>Number(x.count||0)>0).sort((a,b)=>b.date.localeCompare(a.date));
 $('pending').replaceChildren();
 for(const b of batches){
  const item=document.createElement('div');item.className='pending-batch-card';
  const label=document.createElement('div');label.className='pending-batch-label';label.textContent=b.date+' · '+b.name+' · '+fmt(b.gross)+' kg · '+b.count+' lượt · Bao bì '+fmt(b.tare)+' kg';
  const tareRow=document.createElement('div');tareRow.className='pending-tare-row';
  const check=document.createElement('input');check.type='checkbox';check.checked=Number(b.tare||0)>0;check.setAttribute('aria-label','Trừ bao bì cho '+b.name);
  const tareInput=document.createElement('input');tareInput.type='number';tareInput.min='0';tareInput.max=String(b.gross);tareInput.step='0.001';tareInput.value=String(b.tare||0);tareInput.style.cssText='width:110px';
  const save=document.createElement('button');save.type='button';save.textContent='Lưu trừ bì';save.className='secondary';
  const toggle=()=>{tareInput.hidden=!check.checked;save.hidden=!check.checked};check.onchange=toggle;toggle();
  save.onclick=async()=>{
   const tare=Number(tareInput.value);if(!tareInput.value.trim()||!Number.isFinite(tare)||tare<0||tare>b.gross)return toast('Khối lượng trừ bì không hợp lệ',true);
   save.disabled=true;try{
    await runTransaction(db,async tx=>{const ref=doc(db,'waste_weigh_batches',b.id),snap=await tx.get(ref);if(!snap.exists()||snap.data().status!=='pending'||tare>snap.data().gross)throw Error('Lô đã thay đổi hoặc đã duyệt');tx.update(ref,{tare,updatedAt:serverTimestamp()})});
    await loadPending();if(b.id===batchId())await loadCurrent();toast('Đã lưu trừ bì cho '+b.name+'; lô chờ duyệt.');
   }catch(e){toast('Không lưu được trừ bì: '+e.message,true);save.disabled=false}
  };
  tareRow.append(check,document.createTextNode('Trừ bì'),tareInput,save);
  const button=document.createElement('button');button.textContent='Duyệt '+fmt(round(b.gross-b.tare))+' kg';
  button.onclick=async()=>{
   if(!confirm('Duyệt lô '+b.date+' / '+b.name+'? Sau khi duyệt, lô sẽ khóa nhập liệu.'))return;
   button.disabled=true;
   try{
    await runTransaction(db,async tx=>{
     const ref=doc(db,'waste_weigh_batches',b.id),snap=await tx.get(ref);
     if(!snap.exists()||snap.data().status!=='pending')throw Error('Lô đã được xử lý');
     const x=snap.data();
     if(!Number.isFinite(x.gross)||!Number.isFinite(x.tare)||x.tare<0||x.tare>x.gross||x.count<1)throw Error('Khối lượng không hợp lệ');
     tx.update(ref,{status:'approved',net:round(x.gross-x.tare),reviewedBy:user.uid,reviewedAt:serverTimestamp(),updatedAt:serverTimestamp()});
    });
    await loadPending();await loadCurrent();toast('Đã phê duyệt. Dữ liệu ròng được liên kết với Nhật ký EHS.');
   }catch(e){toast('Duyệt thất bại: '+e.message,true);button.disabled=false}
  };
  item.append(label,tareRow,button);
  if(role==='admin'){
   const remove=document.createElement('button');remove.type='button';remove.className='secondary';remove.textContent='Xóa dữ liệu';remove.style.marginTop='8px';
   remove.onclick=()=>deleteWeighBatch(b.id);item.append(remove);
  }
  $('pending').append(item);
 }
 if(!batches.length)$('pending').textContent=nextPage?'Đã hết lô chờ duyệt.':'Không có lô đang chờ duyệt.';
 if(pendingCursor){const more=document.createElement('button');more.type='button';more.className='secondary';more.textContent='Xem 100 lô tiếp theo';more.onclick=()=>loadPending(true);$('pending').append(more)}
}
const catalogStatus=(message,error=false)=>{
 const node=$('catalogMessage');node.textContent=message;node.classList.toggle('warn',error);
};
function addCatalogRow(item={name:'',group:'CTNH',code:''}){
 const tbody=$('catalogRows'),row=document.createElement('tr');
 const index=document.createElement('td');
 index.textContent=String(tbody.children.length+1);
 row.append(index);
 for(const field of ['name','group','code']){
  const cell=document.createElement('td'),input=document.createElement('input');
  input.dataset.catalogField=field;
  input.type='text';input.value=String(item[field]||'');
  input.maxLength=field==='code'?60:field==='group'?60:150;
  input.setAttribute('aria-label',{name:'Tên loại rác',group:'Nhóm rác',code:'Mã loại rác'}[field]+' dòng '+index.textContent);
  if(field==='name')input.placeholder='Nhập tên rác';
  if(field==='group')input.placeholder='CTNH';
  if(field==='code')input.placeholder='ma-loai-rac';
  if(field==='name')input.addEventListener('blur',()=>{
   const code=row.querySelector('[data-catalog-field="code"]');
   if(!code.value.trim())code.value=makeCode(input.value);
  });
  cell.append(input);row.append(cell);
 }
 const actionCell=document.createElement('td'),remove=document.createElement('button');
 remove.type='button';remove.className='remove-row';remove.textContent='×';
 remove.setAttribute('aria-label','Xóa dòng '+index.textContent);
 remove.onclick=()=>{
  if(tbody.children.length===1)return catalogStatus('Danh mục phải có ít nhất một dòng.',true);
  row.remove();
  [...tbody.children].forEach((tr,i)=>{
   tr.firstElementChild.textContent=String(i+1);
   tr.querySelectorAll('[data-catalog-field]').forEach(input=>input.setAttribute('aria-label',({name:'Tên loại rác',group:'Nhóm rác',code:'Mã loại rác'})[input.dataset.catalogField]+' dòng '+(i+1)));
   tr.querySelector('.remove-row').setAttribute('aria-label','Xóa dòng '+(i+1));
  });
  catalogStatus('Có thay đổi chưa lưu.');
 };
 actionCell.append(remove);row.append(actionCell);tbody.append(row);
 return row;
}
const makeCode=name=>String(name||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/đ/g,'d').replace(/Đ/g,'D').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,60);
function renderCatalogRows(items){
 $('catalogRows').replaceChildren();
 items.forEach(item=>addCatalogRow(item));
 if(!items.length)addCatalogRow();
 catalogStatus('');
}
function readCatalogRows(){
 return [...$('catalogRows').children].map(row=>Object.fromEntries(
  [...row.querySelectorAll('[data-catalog-field]')].map(input=>[input.dataset.catalogField,input.value.trim()])
 )).filter(row=>row.name||row.group||row.code);
}
async function saveCatalog(){
 if(role!=='admin')return;
 const next=readCatalogRows();
 if(!next.length||next.length>100||next.some(x=>!x.name||x.name.length>150||!x.group||x.group.length>60||!/^[a-z0-9-]{2,60}$/.test(x.code))){
  return catalogStatus('Kiểm tra các cột: Tên rác và Nhóm không được trống; mã chỉ gồm a-z, 0-9, dấu -, tối đa 60 ký tự.',true);
 }
 if(new Set(next.map(x=>x.code)).size!==next.length)return catalogStatus('Mã loại rác đang bị trùng, hãy sửa trước khi lưu.',true);
 const before=new Map(catalog.map(c=>[c.code,c.name]));
 const missing=[...before.keys()].filter(code=>!next.some(row=>row.code===code));
 if(missing.length&&!confirm('Bạn đang xóa '+missing.length+' mã loại rác cũ. QR đã in với các mã đó có thể không dùng được. Tiếp tục?'))return;
 const button=$('saveCatalog');button.disabled=true;
 try{
  const catalogBatch=writeBatch(db);
  catalogBatch.set(doc(db,'settings','waste_weigh_catalog'),{categories:next,updatedBy:user.uid,updatedAt:serverTimestamp()});
  catalogBatch.set(doc(db,'public_reports','waste_weigh_catalog'),{published:true,categories:next,updatedBy:user.uid,updatedAt:serverTimestamp()});
  await catalogBatch.commit();
  catalog=next;setOptions();await loadCurrent();
  catalogStatus('Đã lưu và công bố '+next.length+' loại rác cho QR khách.');
 }catch(e){catalogStatus('Không lưu được danh mục: '+e.message,true)}
 finally{button.disabled=false}
}

$('day').value=today();
// Render the QR kiosk immediately from the URL; do not wait for Firebase Auth restoration.
setOptions();
$('category').onchange=async()=>{
 const nextCode=$('category').value;
 if(!nextCode&&category){await finishWeighing();return}
 if(!await persistBeforeTypeSwitch(nextCode)){$('category').value=category;return}
 category=nextCode;syncCategoryControls();showQr();
 if(category)await loadCurrent();
 else{batch=null;entries=[];renderTotals();syncCategoryControls();$('kioskType').textContent='Chưa chọn loại rác';$('selectedType').textContent=''}
};

const normalizeType=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/đ/gi,'d').toLowerCase();
function showTypeSuggestions(){
 const term=normalizeType($('typeSearch').value.trim());
 const matches=catalog.filter(x=>normalizeType(x.name+' '+x.group+' '+x.code).includes(term));
 const box=$('typeSuggestions');box.replaceChildren();
 $('typeSearchCount').textContent=matches.length+' loại phù hợp';
 for(const item of matches){
  const button=document.createElement('button');button.type='button';button.className='secondary';
  button.style.cssText='display:block;width:100%;text-align:left;margin:0;border-radius:0;padding:12px 14px;white-space:normal';
  button.textContent=item.name+' · '+item.group;
  button.setAttribute('role','option');
  button.setAttribute('aria-selected',String(item.code===$('dialogCategory').value));
  button.onclick=()=>{ $('dialogCategory').value=item.code; $('typeSearch').value=item.name; showTypeSuggestions(); $('applyType').focus(); };
  box.append(button);
 }
 if(!matches.length)box.textContent='Không tìm thấy loại rác phù hợp.';
}
$('typeSearch').oninput=showTypeSuggestions;
async function persistBeforeTypeSwitch(nextCode){
 if(!category||category===nextCode)return true;
 if(isStaff()){
  if(readQueue().length){
   const saved=await flushQueue(true);
   if(!saved){toast('Chưa thể đổi loại: lượt cân cũ chưa đồng bộ. Dữ liệu vẫn được giữ.',true);return false}
  }
  if(may('waste_weigh')&&!compactKiosk){try{await loadPending()}catch(e){toast('Đã lưu lượt cân nhưng chưa tải được danh sách chờ duyệt: '+e.message,true)}}
 }
 return true;
}
async function finishWeighing(){
 const previous=byCategory()?.name||'loại rác hiện tại';
 if(isStaff()&&readQueue().length){
  const saved=await flushQueue(true);
  if(!saved){toast('Chưa thể kết thúc: các lượt cân chưa đồng bộ. Dữ liệu vẫn được giữ trên thiết bị.',true);return}
 }
 if(isStaff()&&may('waste_weigh')&&!compactKiosk){try{await loadPending()}catch(e){toast('Đã lưu lượt cân nhưng chưa tải được danh sách chờ duyệt: '+e.message,true)}}
 currentBatchUnsub?.();currentEntriesUnsub?.();currentBatchUnsub=null;currentEntriesUnsub=null;currentWatchId='';
 category='';batch=null;entries=[];
 $('category').value='';$('dialogCategory').value='';
 params.delete('type');params.delete('name');params.delete('group');
 const query=params.toString();history.replaceState(null,'',location.pathname+(query?'?'+query:'')+location.hash);
 showQr();renderTotals();syncCategoryControls();
 $('kioskType').textContent='Chưa chọn loại rác';$('selectedType').textContent='';
 toast(isStaff()
  ?'Đã kết thúc lượt cân '+previous+'. Dữ liệu đã được lưu/chờ phê duyệt. Hãy chọn loại rác để bắt đầu lượt mới.'
  :'Đã kết thúc lượt cân '+previous+'. Các lượt khách vẫn được giữ tạm trên thiết bị; hãy đăng nhập để đồng bộ. Hãy chọn loại rác để bắt đầu lượt mới.');
}
function openTypeDialog(){ $('dialogCategory').value=category;$('typeSearch').value='';showTypeSuggestions();$('typeDialog').showModal();$('typeSearch').focus(); }
$('changeType').onclick=openTypeDialog;
$('kioskChangeType').onclick=openTypeDialog;
$('selectDetailType').onclick=openTypeDialog;
$('cancelType').onclick=()=>$('typeDialog').close();
$('applyType').onclick=async()=>{
 if(!$('dialogCategory').value||!catalog.some(c=>c.code===$('dialogCategory').value))return toast('Vui lòng chọn nhóm / loại rác trước khi nhập cân.',true);
 const raw=$('dialogHasTare').checked?$('dialogTare').value.trim():'';
 const tare=raw===''?0:Number(raw);
 if(!Number.isFinite(tare)||tare<0||tare>100000)return toast('Khối lượng trừ bì không hợp lệ.',true);
 $('qrHasTare').checked=$('dialogHasTare').checked;$('qrTare').value=raw;updateQrTareVisibility();
 const nextCode=$('dialogCategory').value;
 if(!await persistBeforeTypeSwitch(nextCode))return;
 const previousType=byCategory()?.name||'loại cân hiện tại';const previousCode=category;
 category=nextCode;$('category').value=category;syncCategoryControls();
 params.set('type',category);const query=params.toString();history.replaceState(null,'',location.pathname+(query?'?'+query:'')+location.hash);
 $('typeDialog').close();showQr();await loadCurrent();
 if(previousCode&&previousCode!==category)toast('Đã tự lưu/kết thúc lượt cân '+previousType+' trước khi chuyển sang '+(byCategory()?.name||'loại mới')+'.')
};
$('day').onchange=loadCurrent;$('refresh').textContent='KẾT THÚC LƯỢT CÂN';
$('refresh').onclick=finishWeighing;
window.addEventListener('online',()=>flushQueue());
document.addEventListener('visibilitychange',()=>{if(!document.hidden)flushQueue()});
$('copyUrl').onclick=async()=>{try{await navigator.clipboard.writeText(qrUrl());toast('Đã sao chép liên kết QR.')}catch{toast(qrUrl())}};
$('addWeight').onclick=addWeight;$('weightInput').onkeydown=e=>{if(e.key==='Enter')addWeight()};
$('guestCommit').onclick=async()=>{if(!readGuestQueue().length)return;try{await setPersistence(auth,browserLocalPersistence);await signInWithPopup(auth,new GoogleAuthProvider())}catch(e){if(e.code!=='auth/popup-closed-by-user'&&e.code!=='auth/cancelled-popup-request')toast('Chưa đăng nhập. Các lượt cân vẫn chỉ lưu tạm trên thiết bị và chưa được lưu vào hệ thống website.',true)}};
$('saveTare').onclick=saveTare;$('saveCatalog').onclick=saveCatalog;
$('catalogAdd').onclick=()=>{const row=addCatalogRow();row.querySelector('[data-catalog-field="name"]').focus();catalogStatus('Có dòng mới chưa lưu.')};
$('login').onclick=async()=>{try{await setPersistence(auth,browserLocalPersistence);await signInWithPopup(auth,new GoogleAuthProvider())}catch(e){feedback('Đăng nhập lỗi: '+e.message,true)}};
$('logout').onclick=()=>signOut(auth);
if(!window.EHS_FIREBASE_CONFIG){feedback('Thiếu cấu hình Firebase EHS.',true)}
else{
 const app=getApps().length?getApp():initializeApp(window.EHS_FIREBASE_CONFIG);
 installAppCheck(app);
 auth=getAuth(app);db=getFirestore(app);
 onAuthStateChanged(auth,async u=>{
  const now=++revision;user=u;role=null;refreshVisibility();
  if(!u){
   if(kiosk&&guestMode){await loadPublicCatalog();const code=params.get('type')||'',name=params.get('name'),group=params.get('group');category=code||category;if(code&&name&&!catalog.some(x=>x.code===code))catalog=[...catalog,{code,name:name.slice(0,150),group:(group||'').slice(0,60)}];setOptions();refreshVisibility();$('day').value=today();batch=null;entries=[];recentWeights.splice(0,recentWeights.length,...readGuestQueue().slice(-100).reverse().map(x=>({time:x.date+' · Tạm lưu',name:x.name,group:x.group,value:x.value})));renderKioskHistory();renderTotals();showQueue();feedback(GUEST_NOTICE,true);$('weightInput').focus();return;}
   refreshVisibility();return feedback('Hãy đăng nhập Google bằng tài khoản EHS được cấp quyền.');
  }
  try{
   feedback('Đang xác minh quyền EHS…');
   const member=await resolveMember(db,u);if(now!==revision)return;
   role=String(member?.role||'').trim().toLowerCase()||null;await loadEhsPermissions(db,u,role);if(now!==revision)return;
   refreshVisibility();
   if(!isStaff())return feedback('Tài khoản không có quyền cân rác. Liên hệ Admin.',true);
   await loadCatalog();if(now!==revision)return;
   await loadCurrent();if(may('waste_weigh')&&!compactKiosk)await loadPending();
   const guestDraft=readGuestQueue();if(guestDraft.length){const valid=guestDraft.filter(x=>catalog.some(c=>c.code===x.code)).map(x=>{const c=catalog.find(y=>y.code===x.code);return {...x,name:c.name,group:c.group}});const invalid=guestDraft.filter(x=>!catalog.some(c=>c.code===x.code));if(valid.length){const existing=readQueue(),known=new Set(existing.map(x=>x.id));writeQueue([...existing,...valid.filter(x=>!known.has(x.id))]);writeGuestQueue(invalid);toast('Đã xác thực danh mục và chuyển '+valid.length+' lượt cân vào hàng chờ ghi nhận. Đang đồng bộ Firebase…')}if(invalid.length)toast(invalid.length+' lượt chưa chuyển vì mã QR không còn trong danh mục Firebase. Dữ liệu vẫn được giữ tạm trên thiết bị.',true)}
   showQueue();if(readQueue().length)await flushQueue(true);
   if(may('waste_weigh')&&!compactKiosk)await loadPending();
   if(kiosk)$('weightInput').focus();
   feedback('Đã đăng nhập và xác minh quyền EHS. Dữ liệu cân sẽ được lưu vào hệ thống website.');
  }catch(e){feedback('Lỗi xác minh hoặc tải dữ liệu: '+e.message,true)}
 });
}
