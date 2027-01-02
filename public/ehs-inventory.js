import {
 collection,doc,getDocs,query,where,limit,writeBatch,addDoc,serverTimestamp
} from 'https://www.gstatic.com/firebasejs/11.6.0/firebase-firestore.js';

const $=id=>document.getElementById(id);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt=n=>Number(n||0).toLocaleString('vi-VN',{maximumFractionDigits:3});
const day=()=>new Date().toISOString().slice(0,10);
const categoryLabel=c=>c==='green'?'Cây xanh':'XLNT';
const categoryOf=s=>/樹木護理用品|cây xanh/i.test(String(s||''))?'green':/廢水處理物料|xlnt/i.test(String(s||''))?'wwtp':'';
const num=v=>{if(typeof v==='number')return Number.isFinite(v)?v:NaN;const s=String(v??'').trim().replace(/\s/g,'');if(!s)return NaN;if(s.includes(',')&&s.includes('.'))return Number(s.lastIndexOf(',')>s.lastIndexOf('.')?s.replace(/\./g,'').replace(',','.'):s.replace(/,/g,''));return Number(s.replace(',','.'))};
let db=null,user=null,role=null,catalog=[],transactions=[],openingBalances=[],refresh=null,busy=false,canManageCatalog=false;

function openingFor(item,year){return openingBalances.find(x=>x.code===item.code&&Number(x.year)===Number(year));}
function currentOpening(item){return openingBalances.filter(x=>x.code===item.code&&String(x.date||'')<=day()).sort((a,b)=>String(b.date).localeCompare(String(a.date)))[0]||null;}
function balanceOf(item){
 const latest=currentOpening(item);
 const baseDate=latest?.date||'2025-01-01',baseQty=latest?Number(latest.quantity||0):Number(item.openingQty||0);
 const moves=transactions.filter(x=>x.code===item.code&&x.date>=baseDate);
 return baseQty+moves.reduce((sum,x)=>sum+Number(x.quantity||0)*(x.kind==='stock_in'?1:-1),0);
}
function renderOpeningRows(){
 const category=$('invOpeningCategory')?.value||'green',year=Number($('invOpeningYear')?.value||new Date().getFullYear());
 const rows=catalog.filter(x=>x.category===category).sort((a,b)=>a.code.localeCompare(b.code));
 $('invOpeningRows').innerHTML=rows.map(x=>{const saved=openingFor(x,year);return '<tr><td>'+esc(x.code)+'</td><td>'+esc(x.name)+'</td><td>'+esc(x.unit)+'</td><td><input data-opening-code="'+esc(x.code)+'" type="number" min="0" step="any" value="'+(saved?esc(saved.quantity):'')+'" placeholder="Nhập tồn đầu năm" style="width:150px"></td><td>'+(saved?'<span class="badge">Đã lưu</span>':'<span class="muted">Chưa nhập</span>')+'</td></tr>'}).join('')||'<tr><td colspan="5">Chưa có danh mục cho nhóm này. Hãy nhập danh mục workbook trước.</td></tr>';
}
function selectedPeriod(date,mode){
 if(mode==='day')return date;
 const d=new Date(date+'T00:00:00Z');
 if(mode==='week'){d.setUTCDate(d.getUTCDate()-(d.getUTCDay()+6)%7);return d.toISOString().slice(0,10)}
 return date.slice(0,7);
}
function selectedRange(){return {from:$('invFrom')?.value||'2026-01-01',to:$('invTo')?.value||'2026-12-31',mode:$('invPeriod')?.value||'month'}}
function render(){
 const host=$('inventoryMount');if(!host)return;
 const category=$('invCategory')?.value||'all',search=($('invSearch')?.value||'').trim().toLocaleLowerCase('vi'),range=selectedRange();
 const inRange=x=>String(x.date||'')>=range.from&&String(x.date||'')<=range.to;
 const matches=x=>!search||[x.code,x.name,x.spec,x.group].join(' ').toLocaleLowerCase('vi').includes(search);
 const shown=catalog.filter(x=>(category==='all'||x.category===category)&&matches(x));
 const selectedMoves=transactions.filter(x=>(category==='all'||catalog.find(c=>c.code===x.code)?.category===category)&&inRange(x)&&matches({...x,name:x.name||catalog.find(c=>c.code===x.code)?.name||''})).sort((a,b)=>String(b.date).localeCompare(String(a.date)));
 const grouped=new Map();
 for(const x of selectedMoves){const item=catalog.find(c=>c.code===x.code)||{},period=selectedPeriod(x.date,range.mode),key=[period,x.kind,x.code].join('|'),old=grouped.get(key)||{...x,period,quantity:0,amount:0,count:0,name:item.name||x.name||'',unit:x.unit||item.unit||''};old.quantity+=Number(x.quantity||0);old.amount+=Number(x.amount??(x.kind==='stock_in'?Number(x.quantity||0)*Number(x.price??item.unitPrice??0):0));old.count++;grouped.set(key,old)}
 const summary=[...grouped.values()].sort((a,b)=>b.period.localeCompare(a.period)||String(a.code).localeCompare(String(b.code)));
 const costByCode=new Map();for(const x of selectedMoves.filter(x=>x.kind==='stock_in')){const item=catalog.find(c=>c.code===x.code)||{},key=x.code;const old=costByCode.get(key)||{code:key,name:item.name||x.name||'',amount:0,quantity:0,unit:item.unit||x.unit||''};old.amount+=Number(x.amount??Number(x.quantity||0)*Number(x.price??item.unitPrice??0));old.quantity+=Number(x.quantity||0);costByCode.set(key,old)}
 const totalPurchase=[...costByCode.values()].reduce((s,x)=>s+x.amount,0);
 const below=catalog.filter(x=>balanceOf(x)<Number(x.safetyStock||0));
 const yearMoves=selectedMoves;
 const inQty=yearMoves.filter(x=>x.kind==='stock_in').reduce((s,x)=>s+Number(x.quantity||0),0);
 const outQty=yearMoves.filter(x=>x.kind==='stock_out').reduce((s,x)=>s+Number(x.quantity||0),0);
 $('invStats').innerHTML=[
  ['Mã vật tư',shown.length,'Danh mục đang lọc'],
  ['Dưới tồn an toàn',below.length,'Toàn bộ danh mục'],
  ['Tổng nhập',fmt(inQty),'Trong kỳ lọc'],
  ['Tổng xuất',fmt(outQty),'Trong kỳ lọc'],
  ['Chi phí nhập',fmt(totalPurchase)+' ₫','Theo mã vật tư']
 ].map(([a,b,c])=>'<div class="stat"><div class="muted">'+esc(a)+'</div><strong>'+b+'</strong><small>'+esc(c)+'</small></div>').join('');
 $('invCatalogRows').innerHTML=shown.map(x=>{
  const bal=balanceOf(x),low=bal<Number(x.safetyStock||0);
  const ins=transactions.filter(t=>t.code===x.code&&t.kind==='stock_in'&&(t.date>=range.from&&t.date<=range.to)).reduce((s,t)=>s+Number(t.quantity||0),0);
  const outs=transactions.filter(t=>t.code===x.code&&t.kind==='stock_out'&&(t.date>=range.from&&t.date<=range.to)).reduce((s,t)=>s+Number(t.quantity||0),0);
  return '<tr><td>'+esc(x.code)+'</td><td><b>'+esc(x.name)+'</b><small class="muted" style="display:block">'+esc(x.spec||'')+'</small></td><td>'+esc(x.unit||'')+'</td><td>'+esc(categoryLabel(x.category))+'</td><td>'+fmt(x.openingQty)+'</td><td>'+fmt(ins)+'</td><td>'+fmt(outs)+'</td><td><b>'+fmt(bal)+'</b>'+(low?' <span class="badge">Dưới mức an toàn</span>':'')+'</td><td>'+fmt(x.safetyStock)+'</td><td>'+fmt(x.unitPrice)+' ₫</td></tr>';
 }).join('')||'<tr><td colspan="10">Không có vật tư phù hợp.</td></tr>';
 $('invMoveRows').innerHTML=summary.slice(0,500).map(x=>'<tr><td>'+esc(x.period)+'</td><td><span class="badge">'+(x.kind==='stock_in'?'NHẬP':'XUẤT')+'</span></td><td>'+esc(x.code)+'</td><td>'+esc(x.name)+'</td><td>'+fmt(x.quantity)+'</td><td>'+esc(x.unit)+'</td><td>'+fmt(x.amount)+' ₫</td><td>'+fmt(x.count)+'</td></tr>').join('')||'<tr><td colspan="8">Chưa có giao dịch trong kỳ.</td></tr>';
 $('invCostRows').innerHTML=[...costByCode.values()].sort((a,b)=>b.amount-a.amount).map(x=>'<tr><td>'+esc(x.code)+'</td><td>'+esc(x.name)+'</td><td>'+fmt(x.quantity)+' '+esc(x.unit)+'</td><td>'+fmt(x.amount)+' ₫</td></tr>').join('')||'<tr><td colspan="4">Không có phiếu nhập có chi phí trong kỳ.</td></tr>';
 $('invCostTotal').textContent=fmt(totalPurchase)+' VND';
 const select=$('invCode'),previous=select.value;
 select.innerHTML=catalog.filter(x=>category==='all'||x.category===category).sort((a,b)=>a.code.localeCompare(b.code)).map(x=>'<option value="'+esc(x.code)+'">'+esc(x.code)+' · '+esc(x.name)+' ('+esc(categoryLabel(x.category))+')</option>').join('');
 if(catalog.some(x=>x.code===previous))select.value=previous;
 updateItemHint();
}
function updateItemHint(){
 const item=catalog.find(x=>x.code===$('invCode')?.value),hint=$('invItemHint');
 if(!hint)return;
 hint.textContent=item?item.spec+' · '+item.unit+' · Tồn theo sổ: '+fmt(balanceOf(item))+' · Tồn an toàn: '+fmt(item.safetyStock):'Chọn mã vật tư đã có trong danh mục.';
}
async function seedCatalogFromRepository(){
 if(!canManageCatalog||!db||!user||!window.XLSX)return false;
 status('Chưa có danh mục. Đang nạp danh mục Cây xanh & XLNT từ workbook chuẩn…');
 const fileName='3.(綠化樹木和廢水處理)工作流程管理2026_XuấtNhậpVậtTư.xlsx';
 const url='https://raw.githubusercontent.com/rolthchildpham-wq/EHS-Environment-Management/main/'+encodeURIComponent(fileName);
 const response=await fetch(url,{cache:'no-store'});
 if(!response.ok)throw Error('Không tải được workbook danh mục ('+response.status+').');
 const book=window.XLSX.read(await response.arrayBuffer(),{type:'array',cellDates:true});
 const parsed=parseCatalogWorkbook(book,fileName);
 if(!parsed.items.length)throw Error('Workbook không có mã vật tư hợp lệ.');
 const batch=writeBatch(db),now=serverTimestamp();
 parsed.items.forEach(x=>batch.set(doc(db,'operations','inventory_catalog_'+x.code),{
  date:'2025-01-01',kind:'stock_catalog',quantity:x.openingQty,unit:x.unit,name:x.name,code:x.code,spec:x.spec,
  previous:x.safetyStock,price:x.unitPrice,group:x.group,note:'Danh mục tự nạp từ workbook chuẩn; tồn đầu kỳ nguồn 收发存 được giữ riêng.',
  sourceSheet:'编码中心',sourceRow:x.sourceRow,sourceFile:'Inventory Catalog',year:2025,
  importId:'inventory-catalog-'+x.code,createdBy:user.uid,createdAt:now,updatedBy:user.uid,updatedAt:now
 },{merge:true}));
 await batch.commit();
 status('Đã nạp '+parsed.items.length+' mã vật tư từ workbook chuẩn. Hãy nhập tồn đầu năm theo số kiểm kê thực tế.');
 return true;
}
async function load(){
 if(!db||!user||!role)return;
 const snap=await getDocs(query(collection(db,'operations'),where('kind','in',['stock_catalog','stock_in','stock_out','stock_opening']),limit(5000)));
 const rows=snap.docs.map(d=>({id:d.id,...d.data()}));
 catalog=rows.filter(x=>x.kind==='stock_catalog').map(x=>({id:x.id,code:x.code,name:x.name,spec:x.spec||'',unit:x.unit||'',safetyStock:Number(x.previous||0),group:x.group||'',category:categoryOf(x.group),unitPrice:Number(x.price||0),openingQty:Number(x.quantity||0)})).sort((a,b)=>String(a.code).localeCompare(String(b.code)));
 transactions=rows.filter(x=>['stock_in','stock_out'].includes(x.kind)&&x.code&&x.date&&Number.isFinite(Number(x.quantity)));
 openingBalances=rows.filter(x=>x.kind==='stock_opening'&&x.code&&x.date&&Number.isFinite(Number(x.quantity)));
 if(!catalog.length&&canManageCatalog){
  const seeded=await seedCatalogFromRepository();
  if(seeded)return load();
 }
 render();renderOpeningRows();
}
function parseCatalogWorkbook(book,fileName){
 const names=book.SheetNames||[];
 const centerName=names.find(n=>String(n).trim()==='编码中心');
 const stockName=names.find(n=>String(n).trim()==='收发存');
 if(!centerName||!stockName)throw Error('Workbook phải có đủ hai sheet 编码中心 và 收发存.');
 const matrix=window.XLSX.utils.sheet_to_json(book.Sheets[centerName],{header:1,defval:null,raw:true});
 const balances=window.XLSX.utils.sheet_to_json(book.Sheets[stockName],{header:1,defval:null,raw:true});
 const opening=new Map();
 balances.slice(5).forEach(r=>{const code=String(r?.[1]??'').trim(),qty=num(r?.[5]);if(code&&!code.startsWith('=')&&Number.isFinite(qty))opening.set(code,qty)});
 const unique=new Map(),warnings=[];
 matrix.slice(3).forEach((r,i)=>{
  const code=String(r?.[3]??'').trim(),name=String(r?.[4]??'').trim(),group=String(r?.[8]??'').trim();
  if(!code||!name)return;
  const category=categoryOf(group);if(!category){warnings.push('Dòng '+(i+4)+': không nhận diện nhóm vật tư '+group);return}
  if(unique.has(code)){warnings.push('Trùng mã '+code+' tại dòng '+(i+4)+'; giữ bản ghi đầu tiên.');return}
  unique.set(code,{code,name,spec:String(r?.[5]??'').trim(),unit:String(r?.[6]??'').trim(),safetyStock:Number.isFinite(num(r?.[7]))?num(r[7]):0,group,category,unitPrice:Number.isFinite(num(r?.[9]))?num(r[9]):0,openingQty:opening.get(code)??0,sourceFile:fileName,sourceSheet:centerName,sourceRow:i+4});
 });
 if(!unique.size)throw Error('Không tìm thấy mã vật tư hợp lệ trong 编码中心.');
 return {items:[...unique.values()],warnings,sourceSheet:centerName};
}
async function importCatalog(){
 const file=$('invFile')?.files?.[0];if(!file)return status('Chọn workbook Excel trước.');
 if(!window.XLSX)return status('Thư viện đọc Excel chưa tải được.');
 try{
  const book=window.XLSX.read(await file.arrayBuffer(),{type:'array',cellDates:true});
  const parsed=parseCatalogWorkbook(book,file.name);
  $('invImportPreview').textContent='Tìm thấy '+parsed.items.length+' mã vật tư. Tồn đầu kỳ lấy từ cột “Tồn đầu 2025” của sheet 收发存. '+parsed.warnings.join(' ');
  if(!confirm('Cập nhật '+parsed.items.length+' mã vật tư vào danh mục? Giao dịch nhập/xuất hiện có không bị thay đổi.'))return;
  const batch=writeBatch(db),now=serverTimestamp();
  parsed.items.forEach(x=>batch.set(doc(db,'operations','inventory_catalog_'+x.code),{
   date:'2025-01-01',kind:'stock_catalog',quantity:x.openingQty,unit:x.unit,name:x.name,code:x.code,spec:x.spec,
   previous:x.safetyStock,price:x.unitPrice,group:x.group,note:'Danh mục từ 编码中心; tồn đầu kỳ từ 收发存.',
   sourceSheet:'编码中心',sourceRow:x.sourceRow,sourceFile:'Inventory Catalog',year:2025,
   importId:'inventory-catalog-'+x.code,createdBy:user.uid,createdAt:now,updatedBy:user.uid,updatedAt:now
  },{merge:true}));
  await batch.commit();
  await load();
  status('Đã cập nhật '+parsed.items.length+' mã vật tư. Không ghi đè hoặc xóa giao dịch nhập/xuất.');
  $('invImportPreview').textContent+='\nCảnh báo nguồn: '+parsed.warnings.length+' dòng.';
 }catch(e){status('Không thể nhập danh mục: '+e.message)}
}
async function saveOpeningBalances(){
 if(busy)return;
 const year=Number($('invOpeningYear').value),category=$('invOpeningCategory').value;
 if(!Number.isInteger(year)||year<2020||year>2100)return status('Năm tồn đầu không hợp lệ.');
 const inputs=[...document.querySelectorAll('[data-opening-code]')].filter(el=>el.value.trim()!=='');
 if(!inputs.length)return status('Nhập ít nhất một số lượng tồn đầu năm.');
 const entries=inputs.map(el=>{const item=catalog.find(x=>x.code===el.dataset.openingCode),quantity=Number(el.value);return {item,quantity}});
 if(entries.some(x=>!x.item||!Number.isFinite(x.quantity)||x.quantity<0))return status('Số lượng tồn đầu phải là số không âm.');
 if(!confirm('Lưu tồn đầu năm '+year+' cho '+entries.length+' mã vật tư nhóm '+categoryLabel(category)+'? Tồn đầu đã lưu của các mã này sẽ được cập nhật.'))return;
 busy=true;$('invOpeningSave').disabled=true;
 try{
  const batch=writeBatch(db),now=serverTimestamp();
  for(const {item,quantity} of entries){
   const id='inventory_opening_'+year+'_'+item.code,existing=openingFor(item,year),payload={date:year+'-01-01',kind:'stock_opening',quantity,unit:item.unit,name:item.name,code:item.code,spec:item.spec||'',group:item.group||'',note:'Tồn đầu năm '+year+' · '+categoryLabel(item.category),sourceFile:'Inventory Opening',sourceSheet:'Tồn đầu năm',sourceRow:0,year,importId:'inventory-opening-'+year+'-'+item.code};
   if(existing)batch.set(doc(db,'operations',id),{...payload,updatedBy:user.uid,updatedAt:now},{merge:true});
   else batch.set(doc(db,'operations',id),{...payload,createdBy:user.uid,createdAt:now},{merge:true});
  }
  await batch.commit();await load();status('Đã lưu tồn đầu năm '+year+' cho '+entries.length+' mã vật tư.');
 }catch(e){status('Không lưu được tồn đầu năm: '+e.message)}
 finally{busy=false;if($('invOpeningSave'))$('invOpeningSave').disabled=false}
}
function status(message){if($('invStatus'))$('invStatus').textContent=message}
async function submitMove(){
 if(busy)return;
 const kind=$('invMoveKind').value,code=$('invCode').value,item=catalog.find(x=>x.code===code);
 const date=$('invDate').value,quantity=Number($('invQty').value),worker=$('invWorker').value.trim(),note=$('invNote').value.trim();
 if(!item)return status('Chưa có danh mục vật tư. Hãy nhập workbook danh mục trước.');
 if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(quantity)||quantity<=0)return status('Ngày hoặc số lượng không hợp lệ.');
 if(kind==='stock_out'&&quantity>balanceOf(item))return status('Không thể xuất vượt tồn theo sổ ('+fmt(balanceOf(item))+' '+item.unit+').');
 const price=kind==='stock_in'?Number(item.unitPrice||0):null;
 const payload={date,kind,quantity,unit:item.unit,name:item.name,code:item.code,spec:item.spec||'',worker,note,price,amount:kind==='stock_in'?quantity*price:null,group:item.group||'',sourceSheet:'Phiếu nhập/xuất',sourceRow:Date.now(),sourceFile:'Inventory UI',year:Number(date.slice(0,4)),importId:'inventory-ui-'+user.uid+'-'+Date.now(),createdBy:user.uid,createdAt:serverTimestamp()};
 busy=true;$('invSave').disabled=true;
 try{
  await addDoc(collection(db,'operations'),payload);
  $('invQty').value='';$('invNote').value='';
  await load();
  status((kind==='stock_in'?'Đã ghi phiếu nhập ':'Đã ghi phiếu xuất ')+code+' · '+fmt(quantity)+' '+item.unit+'.');
  if(refresh)await refresh();
 }catch(e){status('Không lưu được phiếu: '+e.message)}
 finally{busy=false;if($('invSave'))$('invSave').disabled=false}
}
function exportCsv(){
 const rows=[['Mã vật tư','Tên','Nhóm','Quy cách','Đơn vị','Tồn đầu kỳ','Nhập lũy kế','Xuất lũy kế','Tồn theo sổ','Tồn an toàn','Đơn giá']];
 for(const x of catalog)rows.push([x.code,x.name,categoryLabel(x.category),x.spec,x.unit,(currentOpening(x)?.quantity??x.openingQty),transactions.filter(t=>t.code===x.code&&t.kind==='stock_in').reduce((s,t)=>s+Number(t.quantity||0),0),transactions.filter(t=>t.code===x.code&&t.kind==='stock_out').reduce((s,t)=>s+Number(t.quantity||0),0),balanceOf(x),x.safetyStock,x.unitPrice]);
 const csv='\uFEFF'+rows.map(r=>r.map(v=>'"'+String(v??'').replace(/"/g,'""')+'"').join(',')).join('\r\n');
 const url=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'})),a=document.createElement('a');a.href=url;a.download='EHS_Ton_kho_vat_tu.csv';a.click();URL.revokeObjectURL(url);
}
export function mountInventory(database,actor,actorRole,onRefresh,canWrite=true){
 db=database;user=actor;role=actorRole;refresh=onRefresh;canManageCatalog=!!canWrite;
 const host=$('inventoryMount');if(!host)return;
 host.innerHTML='<div class="panel"><div class="ehs-section-label"><div><h2>Quản lý vật tư Cây xanh & XLNT</h2><p class="muted">Danh mục theo 编码中心 · Phiếu nhập theo 入库 · Phiếu xuất theo 出库 · Tồn đối chiếu 收发存.</p></div><button id="invExport" type="button">Xuất tồn kho CSV</button></div><div class="controls"><label>Nhóm<select id="invCategory"><option value="all">Tất cả</option><option value="green">Cây xanh</option><option value="wwtp">XLNT</option></select></label><label>Gom theo<select id="invPeriod"><option value="day">Ngày</option><option value="week">Tuần</option><option value="month" selected>Tháng</option></select></label><label>Từ ngày<input id="invFrom" type="date" value="2026-01-01"></label><label>Đến ngày<input id="invTo" type="date" value="2026-12-31"></label><label>Tìm mã / tên<input id="invSearch" type="search" placeholder="Mã hoặc tên vật tư"></label></div><div class="stats" id="invStats"></div></div><div class="panel"><div class="ehs-section-label"><div><h3>Tồn đầu năm</h3><p class="muted">Nhập số lượng tồn thực tế đầu năm theo từng mã; tách riêng với phiếu nhập/xuất.</p></div><button id="invOpeningSave" class="primary" type="button">Lưu tồn đầu năm</button></div><div class="controls"><label>Năm tồn<select id="invOpeningYear">'+Array.from({length:8},(_,i)=>'<option value="'+(new Date().getFullYear()-3+i)+'" '+(new Date().getFullYear()-3+i===new Date().getFullYear()?'selected':'')+'>'+(new Date().getFullYear()-3+i)+'</option>').join('')+'</select></label><label>Nhóm vật tư<select id="invOpeningCategory"><option value="green">Cây xanh</option><option value="wwtp">XLNT</option></select></label></div><div class="scroll"><table><thead><tr><th>Mã</th><th>Vật tư / hóa chất</th><th>ĐVT</th><th>Số lượng tồn đầu năm</th><th>Trạng thái</th></tr></thead><tbody id="invOpeningRows"></tbody></table></div></div><div class="grid"><div class="panel"><h3>Nhập danh mục từ workbook</h3><p class="muted">Đọc hai sheet 编码中心 và 收发存. Tồn đầu kỳ được giữ riêng; không nhập sheet ghi nhận sử dụng hoặc biến báo cáo tồn thành giao dịch.</p><div class="controls"><label>Workbook Excel<input id="invFile" type="file" accept=".xlsx,.xls"></label><button id="invImport" class="primary" type="button">Đọc & cập nhật danh mục</button><button id="invGoImport" type="button">Nạp lịch sử phiếu nhập/xuất</button></div><p id="invImportPreview" class="notice"></p></div><div class="panel"><h3>Lập phiếu nhập / xuất</h3><div class="controls"><label>Nghiệp vụ<select id="invMoveKind"><option value="stock_in">Nhập kho</option><option value="stock_out">Xuất kho</option></select></label><label>Ngày<input id="invDate" type="date" value="'+day()+'"></label><label>Mã vật tư<select id="invCode"></select></label><label>Số lượng<input id="invQty" type="number" min="0.001" step="any"></label><label>Người nhận / người phát<input id="invWorker" type="text" maxlength="100"></label><label>Ghi chú<input id="invNote" type="text" maxlength="1400"></label></div><p id="invItemHint" class="notice"></p><button id="invSave" class="primary" type="button">Lưu phiếu</button></div></div><div class="panel"><h3>Danh mục & tồn kho theo mã</h3><div class="scroll"><table><thead><tr><th>Mã</th><th>Vật tư</th><th>Đơn vị</th><th>Nhóm</th><th>Tồn đầu</th><th>Nhập kỳ</th><th>Xuất kỳ</th><th>Tồn theo sổ</th><th>Tồn an toàn</th><th>Đơn giá</th></tr></thead><tbody id="invCatalogRows"></tbody></table></div><p class="muted">Tồn theo sổ = tồn đầu kỳ trong 收发存 + tổng phiếu nhập − tổng phiếu xuất đã lưu từ 01/01/2025. Số liệu chỉ phản ánh các giao dịch đã được nạp vào hệ thống.</p></div><div class="panel"><h3>Chi phí nhập theo mã vật tư</h3><strong id="invCostTotal">0 VND</strong><div class="scroll"><table><thead><tr><th>Mã</th><th>Tên vật tư</th><th>Số lượng nhập</th><th>Chi phí nhập (VND)</th></tr></thead><tbody id="invCostRows"></tbody></table></div></div><div class="panel"><h3>Giao dịch theo kỳ</h3><div class="scroll"><table><thead><tr><th>Kỳ</th><th>Loại</th><th>Mã</th><th>Tên vật tư</th><th>Số lượng</th><th>Đơn vị</th><th>Thành tiền (VND)</th><th>Số phiếu</th></tr></thead><tbody id="invMoveRows"></tbody></table></div><p class="muted">Ngày/tuần/tháng được gom theo bộ lọc. Chi phí nhập không cộng trùng với chi phí sử dụng.</p></div><p id="invStatus" class="notice" role="status" aria-live="polite">Đang tải danh mục và giao dịch…</p>';
 $('invCategory').onchange=render;$('invOpeningCategory').onchange=renderOpeningRows;$('invOpeningYear').onchange=renderOpeningRows;$('invOpeningSave').onclick=saveOpeningBalances;$('invPeriod').onchange=render;$('invFrom').onchange=render;$('invTo').onchange=render;$('invSearch').oninput=e=>{const pos=e.target.selectionStart;render();const input=$('invSearch');input.focus();input.setSelectionRange(pos,pos)};$('invCode').onchange=updateItemHint;
 $('invImport').hidden=!canWrite;$('invSave').hidden=!canWrite;
 $('invImport').hidden=!canWrite;$('invSave').hidden=!canWrite;$('invGoImport').hidden=!canWrite;
 $('invImport').onclick=importCatalog;$('invSave').onclick=submitMove;$('invExport').onclick=exportCsv;$('invGoImport').onclick=()=>document.querySelector('[data-tab="import"]')?.click();
 void load().then(()=>{if(catalog.length)status('Đã tải '+catalog.length+' mã vật tư và '+transactions.length+' giao dịch nhập/xuất.');}).catch(e=>status('Lỗi tải kho vật tư: '+e.message));
}
export function unmountInventory(){db=null;user=null;role=null;catalog=[];transactions=[];openingBalances=[];refresh=null;busy=false;canManageCatalog=false;if($('inventoryMount'))$('inventoryMount').innerHTML='';}
