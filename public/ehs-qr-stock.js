import {may} from './ehs-permissions.js?v=ehs-permissions-1';
import {collection,doc,serverTimestamp,setDoc} from 'https://www.gstatic.com/firebasejs/11.6.0/firebase-firestore.js';
const $=id=>document.getElementById(id);
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt=n=>Number(n||0).toLocaleString('vi-VN',{maximumFractionDigits:3});
let db=null,user=null,role=null,getRows=()=>[],onSaved=()=>{},stream=null,scanner=null,scanLoop=0,locked=false;
const operational=x=>['stock_in','stock_out'].includes(x.kind);
const categoryOf=group=>/樹木護理用品|cây xanh|green/i.test(String(group||''))?'Cây xanh':/廢水處理物料|xlnt|wastewater/i.test(String(group||''))?'XLNT':'';
const countUnit=unit=>/(chai|cái|bao|cuộn|bộ|thùng|gói|túi|viên|hộp|can|cây|lọ|pcs|piece|set)/i.test(String(unit||''));
function catalog(){
 const rows=getRows(),category=$('qrStockGreen')?.checked?'Cây xanh':'XLNT',map=new Map();
 for(const r of rows.filter(x=>x.kind==='stock_catalog')){
  const code=String(r.code||'').trim();if(!code)continue;
  const assigned=categoryOf(r.group);
  if(assigned&&assigned!==category)continue;
  map.set(code,{code,name:String(r.name||code),unit:String(r.unit||'').trim(),price:Number(r.price||0),openingQty:Number(r.quantity||0),category:assigned||category,spec:String(r.spec||''),group:r.group||''});
 }
 for(const r of rows.filter(operational)){
  const code=String(r.code||'').trim();if(!code)continue;
  const previous=map.get(code),assigned=categoryOf(r.group)||previous?.category||'';
  if(assigned&&assigned!==category)continue;
  if(!previous||!previous.unit)map.set(code,{code,name:String(r.name||previous?.name||code),unit:String(r.unit||previous?.unit||'').trim(),price:Number(r.price||previous?.price||0),openingQty:Number(previous?.openingQty||0),category:assigned||category,spec:String(r.spec||previous?.spec||''),group:r.group||previous?.group||''});
 }
 return [...map.values()].filter(x=>x.name&&x.unit).sort((a,b)=>a.name.localeCompare(b.name,'vi'));
}
function balance(code){
 const rows=getRows(),opening=Number(rows.find(r=>r.kind==='stock_catalog'&&String(r.code||'')===code)?.quantity||0);
 return opening+rows.filter(r=>operational(r)&&String(r.code||'')===code)
  .reduce((s,r)=>s+(r.kind==='stock_in'?1:-1)*Number(r.quantity||0),0);
}
function status(message,isError=false){
 const root=$('qrStockStatus');if(root){root.textContent=message;root.dataset.error=isError?'true':'false'}
}
function refresh(){
 const list=catalog(),select=$('qrStockItem');if(!select)return;
 const before=select.value;
 select.innerHTML='<option value="">Chọn mã vật tư...</option>'+list.map(x=>'<option value="'+esc(x.code)+'">'+esc(x.code+' · '+x.name)+'</option>').join('');
 select.value=list.some(x=>x.code===before)?before:'';
 syncSelectedMaterial();suggestMaterial();updateStock();
 const history=getRows().filter(r=>operational(r)).sort((a,b)=>
  (b.createdAt?.seconds||0)-(a.createdAt?.seconds||0)).slice(0,8);
 $('qrStockRecent').innerHTML=history.map(r=>'<tr><td>'+esc(r.createdAt?.toDate?.().toLocaleString('vi-VN')||r.date||'')+'</td><td>'+esc(r.kind==='stock_in'?'Nhập':'Xuất')+'</td><td>'+esc(r.name||r.code)+'</td><td>'+fmt(r.quantity)+' '+esc(r.unit||'')+'</td></tr>').join('')||'<tr><td colspan="4">Chưa có giao dịch nhập/xuất.</td></tr>';
}
function updateStock(){
 const code=$('qrStockItem')?.value||'',item=catalog().find(x=>x.code===code),unit=$('qrStockUnit');
 if(unit)unit.value=item?item.unit:'';
 const qty=$('qrStockQuantity');
 if(qty){qty.step=item&&countUnit(item.unit)?'1':'any';qty.min=item&&countUnit(item.unit)?'1':'0.001';qty.placeholder=item?'Nhập số lượng ('+item.unit+')':'Chọn vật tư trước';qty.disabled=!item;}
 $('qrStockBalance').textContent=item?'Tồn theo sổ (tồn đầu + nhập − xuất): '+fmt(balance(code))+' '+item.unit:'Chọn một mã vật tư để xem tồn';
}
function syncSelectedMaterial(){
 const item=catalog().find(x=>x.code===$('qrStockItem')?.value);
 if(item)$('qrStockSearch').value=item.name+' · '+item.code;
 updateStock();
}
function suggestMaterial(){
 const q=String($('qrStockSearch')?.value||'').toLocaleLowerCase('vi').trim();
 const options=catalog().filter(x=>!q||[x.name,x.code].some(z=>z.toLocaleLowerCase('vi').includes(q))).slice(0,40);
 $('qrStockSuggestions').innerHTML=options.map(x=>'<option value="'+esc(x.name+' · '+x.code)+'"></option>').join('');
 const exact=catalog().find(x=>x.name+' · '+x.code===$('qrStockSearch').value||x.code===$('qrStockSearch').value||x.name.toLocaleLowerCase('vi')===String($('qrStockSearch').value||'').trim().toLocaleLowerCase('vi'));
 if(exact){$('qrStockItem').value=exact.code;$('qrStockSearch').value=exact.name;updateStock()}
}
function applyMaterialSearch(){
 const term=String($('qrStockSearch')?.value||'').trim();
 const found=catalog().find(x=>x.name+' · '+x.code===term||x.code===term||x.name.toLocaleLowerCase('vi')===term.toLocaleLowerCase('vi'));
 if(!found){status('Chưa có vật tư phù hợp. Hãy chọn tên/mã trong danh sách gợi ý hoặc quét QR.',true);return}
 $('qrStockItem').value=found.code;$('qrStockSearch').value=found.name;updateStock();status('Đã chọn '+found.name+' · mã '+found.code+' · đơn vị '+found.unit+'.');
}
function readCode(raw){
 const s=String(raw||'').trim();
 if(!s)return '';
 if(s.startsWith('{')){
  try{const d=JSON.parse(s);return String(d.code||d.sku||d.materialCode||'').trim().slice(0,100)}
  catch{return ''}
 }
 return s.replace(/^(?:EHS|SKU|MAT|VT)[:#-]/i,'').slice(0,100);
}
function selectCode(raw){
 const code=readCode(raw),list=catalog();
 if(!list.some(x=>x.code===code)){status('Mã QR '+(code||'không hợp lệ')+' chưa có trong danh mục nhập/xuất thực tế. Hãy chọn vật tư có sẵn hoặc nhập mã đúng.',true);return}
 $('qrStockItem').value=code;syncSelectedMaterial();status('Đã nhận dạng mã '+code+'. Đơn vị được tự điền theo danh mục.');
}
function stopCamera(){
 scanLoop++;
 if(stream){stream.getTracks().forEach(t=>t.stop());stream=null}
 const video=$('qrStockVideo');if(video){video.pause();video.srcObject=null;video.hidden=true}
 const stop=$('qrStockStop');if(stop)stop.hidden=true;
}
async function startCamera(){
 if(!('BarcodeDetector' in window)){status('Trình duyệt này chưa hỗ trợ quét QR trực tiếp. Dùng ô nhập/dán mã QR hoặc trình duyệt Chrome hỗ trợ BarcodeDetector.',true);return}
 if(!navigator.mediaDevices?.getUserMedia){status('Không thể mở camera: cần HTTPS và quyền camera.',true);return}
 stopCamera();
 try{
  scanner=new BarcodeDetector({formats:['qr_code']});
  stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'}},audio:false});
  const v=$('qrStockVideo');v.srcObject=stream;v.hidden=false;await v.play();$('qrStockStop').hidden=false;
  const loop=scanLoop;
  status('Đang quét QR. Đưa mã vật tư vào giữa khung hình.');
  const tick=async()=>{
   if(loop!==scanLoop||!stream)return;
   try{const codes=await scanner.detect(v);if(codes.length){selectCode(codes[0].rawValue);stopCamera();return}}
   catch(e){status('Không đọc được QR: '+e.message,true);stopCamera();return}
   requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
 }catch(e){stopCamera();status('Không mở được camera: '+e.message,true)}
}
function localDay(){const d=new Date(),pad=n=>String(n).padStart(2,'0');return d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate())}
async function submit(e){
 e.preventDefault();
 if(locked||!db||!user||!may($('qrStockKind').value==='stock_in'?'qr_in':'qr_out')){status('Bạn chưa được Admin cấp quyền cho loại giao dịch này.',true);return}
 const code=$('qrStockItem').value,kind=$('qrStockKind').value,qty=Number($('qrStockQuantity').value);
 const item=catalog().find(x=>x.code===code),unit=String($('qrStockUnit')?.value||'');
 if(!item||!['stock_in','stock_out'].includes(kind)||!Number.isFinite(qty)||qty<=0||!item.unit||unit!==item.unit){status('Chọn vật tư hợp lệ; đơn vị phải khớp với danh mục.',true);return}
 if(countUnit(item.unit)&&!Number.isInteger(qty)){status('Vật tư tính theo '+item.unit+' phải nhập số nguyên, không được nhập lẻ.',true);return}
 const available=balance(code);
 if(kind==='stock_out'&&qty>available+1e-8){status('Không đủ tồn: '+fmt(available)+' '+item.unit+'. Kiểm tra nhập kho, số dư đầu kỳ và dữ liệu Excel trước khi xuất.',true);return}
 locked=true;$('qrStockSave').disabled=true;
 try{
  const now=new Date(),note=String($('qrStockNote').value||'').trim().slice(0,1000);
  const category=item.category||($('qrStockGreen')?.checked?'Cây xanh':'XLNT');
  const payload={
   date:localDay(),kind,quantity:qty,unit:item.unit,name:item.name,code:item.code,
   spec:'',worker:'',note,price:kind==='stock_in'&&item.price>0?item.price:null,
   amount:kind==='stock_in'&&item.price>0?Number((item.price*qty).toFixed(2)):null,
   previous:null,meter:null,group:category,nameZh:'',sourceSheet:'QR',sourceRow:now.getTime(),
   sourceFile:'QR scan',year:now.getFullYear(),consumedQuantity:null,consumedUnit:'',
   costGroup:'',nameVi:'',importId:'qr_'+now.getTime(),createdBy:user.uid,createdAt:serverTimestamp()
  };
  await setDoc(doc(collection(db,'operations')),payload);
  $('qrStockQuantity').value='';$('qrStockNote').value='';
  status('Đã lưu '+(kind==='stock_in'?'NHẬP':'XUẤT')+' '+fmt(qty)+' '+item.unit+' · '+item.name+' · '+category+'. Thời gian do Firebase ghi tự động.');
  await onSaved();
  refresh();$('qrStockItem').value=code;updateStock();
 }catch(error){status('Lưu thất bại: '+error.message,true)}
 finally{locked=false;$('qrStockSave').disabled=false}
}
export function mountQrStock(database,actor,memberRole,rows,onUpdate){
 db=database;user=actor;role=memberRole;getRows=rows||(()=>[]);onSaved=onUpdate||(()=>{});
 const mount=$('qrStockMount');if(!mount)return;
 stopCamera();
 if(!user||!(may('qr_in')||may('qr_out'))){mount.innerHTML='<div class="panel"><h2>Quét QR · Vật tư</h2><p>Chưa được cấp quyền giao dịch vật tư QR. Liên hệ Admin để thiết lập.</p></div>';return}
 const intakeOnly=document.documentElement.dataset.stockIntakeOnly==='true';
 mount.innerHTML='<div class="panel qr-stock-panel"><div class="qr-stock-heading"><div><h2>'+(intakeOnly?'NHẬP VẬT TƯ BẰNG QR':'Quét QR · Nhập / Xuất vật tư')+'</h2><p class="muted">Nhập vật tư theo danh mục Cây xanh / XLNT; tên, mã và đơn vị được tự gợi ý từ danh mục đã nạp. Tự lưu thời gian giao dịch bằng Firebase.</p></div><span class="qr-tag">Giao dịch thực tế</span></div>'+
 '<form id="qrStockForm"><div class="qr-stock-controls">'+(intakeOnly?'<select id="qrStockKind" hidden><option value="stock_in">Nhập kho</option></select>':'<label>Loại giao dịch<select id="qrStockKind"><option value="stock_out">Xuất / sử dụng</option><option value="stock_in">Nhập kho</option></select></label>')+
 '<div class="qr-category-picker" role="group" aria-label="Chọn nơi sử dụng vật tư"><label><input type="checkbox" id="qrStockWater" checked> XLNT</label><label><input type="checkbox" id="qrStockGreen"> Cây xanh</label></div>'+ 
 '<label>Tên vật tư<input id="qrStockSearch" list="qrStockSuggestions" autocomplete="off" placeholder="Gõ tên hoặc mã để chọn..."><datalist id="qrStockSuggestions"></datalist></label>'+ 
 '<label>Mã vật tư<select id="qrStockItem" required></select></label>'+
 '<label>Số lượng nhập / xuất<input id="qrStockQuantity" type="number" min="0.001" step="any" inputmode="decimal" required placeholder="Chọn vật tư trước" disabled></label>'+
 '<label>Đơn vị (tự động theo mã)<input id="qrStockUnit" type="text" readonly tabindex="-1" placeholder="Tự hiện theo mã vật tư"></label>'+ 
 '<label>Ghi chú (không bắt buộc)<input id="qrStockNote" maxlength="1000" placeholder="Bộ phận / mục đích sử dụng"></label>'+
 '<button id="qrStockSave" class="primary" type="submit">Lưu giao dịch</button></div></form>'+
 '<div class="qr-qr-link"><div><strong>QR mở biểu mẫu nhập vật tư</strong><p class="muted">Chỉ tài khoản Admin/Editor được ghi; vật tư sẽ được chọn trên điện thoại.</p></div><button id="qrLinkCreate" type="button">Tạo QR link</button><a id="qrLinkText" href="?app=environment&tab=records&qr-stock=1#qrStockMount" target="_blank" rel="noopener" >Mở biểu mẫu nhập vật tư</a><div id="qrLinkImage" aria-label="Mã QR mở biểu mẫu nhập vật tư"></div></div>'+
 '<div class="qr-stock-utility"><button id="qrStockStart" type="button">Mở camera quét QR</button><button id="qrStockStop" type="button" hidden>Dừng camera</button>'+
 '<label>Nhập mã QR thủ công<input id="qrStockCode" placeholder="Mã vật tư từ QR"></label><button id="qrStockApply" type="button">Chọn mã</button></div>'+
 '<video id="qrStockVideo" playsinline muted hidden></video><p id="qrStockBalance" class="muted"></p>'+
 '<p id="qrStockStatus" role="status" aria-live="polite">Chưa ghi giao dịch.</p>'+
 '<details><summary>8 giao dịch gần nhất</summary><div class="scroll"><table><thead><tr><th>Thời gian</th><th>Loại</th><th>Vật tư</th><th>Số lượng</th></tr></thead><tbody id="qrStockRecent"></tbody></table></div></details></div>';
 const changeCategory=green=>{
  $('qrStockGreen').checked=green;$('qrStockWater').checked=!green;
  $('qrStockSearch').value='';refresh();
 };
 $('qrStockWater').onchange=()=>changeCategory(false);
 $('qrStockGreen').onchange=()=>changeCategory(true);
 $('qrStockForm').onsubmit=submit;$('qrStockItem').onchange=syncSelectedMaterial;
 $('qrStockSearch').oninput=suggestMaterial;$('qrStockSearch').onchange=applyMaterialSearch;
 $('qrStockStart').onclick=startCamera;$('qrStockStop').onclick=stopCamera;
 $('qrStockApply').onclick=()=>selectCode($('qrStockCode').value);
 $('qrLinkCreate').onclick=()=>{
  const url=intakeOnly?new URL('qr-vat-tu.html',location.href):new URL('qr-vat-tu.html',location.href);
  $('qrLinkText').href=url.href;$('qrLinkText').textContent=url.href;
  const target=$('qrLinkImage');target.innerHTML='';
  if(typeof window.QRCode==='function')new window.QRCode(target,{text:url.href,width:160,height:160,correctLevel:window.QRCode.CorrectLevel.M});
  else status('Không tải được thư viện tạo QR. Hãy sao chép liên kết phân hệ nhập vật tư.',true);
 };
 if(!may('qr_in'))$('qrStockKind').querySelector('[value="stock_in"]').remove();
 if(intakeOnly||!may('qr_out'))$('qrStockKind').querySelector('[value="stock_out"]')?.remove();
 if(may('qr_in'))$('qrStockKind').value='stock_in';
 refresh();
}
export function unmountQrStock(){stopCamera();db=null;user=null;role=null;const mount=$('qrStockMount');if(mount)mount.innerHTML=''}
