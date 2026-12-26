const $=id=>document.getElementById(id);
const fmt=v=>Number(v||0).toLocaleString('vi-VN',{maximumFractionDigits:2});
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let records=[];
let filters={group:'all',period:'month',from:'2026-01-01',to:'2026-12-31'};
const GROUPS=['XLNT','Cây xanh','Rác thải'];
const dt=x=>String(x.date||'').slice(0,10);
function groupOf(x){
 const k=String(x.kind||''),n=String(x.name||x.nameVi||''),g=String(x.group||x.costGroup||'');
 if(k==='water_in'||k==='water_out'||k.startsWith('water_cost'))return 'XLNT';
 if(k==='green_cost_detail'||k==='green_cost_total')return 'Cây xanh';
 if(['waste','waste_finance_month','waste_detail_reference','scrap_detail_reference'].includes(k)||(k==='monthly_master'&&(/waste|scrap|rac/i.test(n)||['industrial_cost','domestic_cost','hazardous_cost','scrap_revenue'].includes(n))))return 'Rác thải';
 if(k==='cost'&&/water|xlnt|nuoc thai/i.test(n+' '+g))return 'XLNT';
 if(k==='cost'&&/green|cay xanh/i.test(n+' '+g))return 'Cây xanh';
 if(k==='cost'&&/waste|rac/i.test(n+' '+g))return 'Rác thải';
 return '';
}
function rowOf(x,g){
 const k=String(x.kind||''),u=String(x.unit||x.consumedUnit||''),v=Number(x.value??x.quantity??0);
 const flow=g==='XLNT'&&(k==='water_in'||k==='water_out'),waste=g==='Rác thải'&&k==='waste';
 let q=(flow||waste)?v:(x.consumedQuantity==null?null:Number(x.consumedQuantity));
 let unit=flow?(u||'m³'):waste?(u||'kg'):(x.consumedUnit||'');
 let cost=Number(x.amount||0);
 if(!cost&&/VND|VNĐ/i.test(u))cost=v;
 if(!cost&&['water_cost_total','green_cost_total'].includes(k))cost=v;
 if(k==='monthly_master'&&(/cost$/.test(String(x.name||''))||x.name==='scrap_revenue'))cost=Math.abs(v);
 if(k==='waste_finance_month')cost=Number(x.amount??x.quantity??x.value??0);
 return {date:dt(x),group:g,indicator:flow?(k==='water_in'?'Nước thải đầu vào':'Nước thải đầu ra'):waste?'Khối lượng chất thải':g==='XLNT'?'Chi phí xử lý XLNT':g==='Cây xanh'?'Chi phí chăm sóc cây xanh':(k==='monthly_master'&&x.name==='scrap_revenue'?'Doanh thu phế liệu':'Chi phí / doanh thu rác'),code:String(x.code||x.wasteCode||''),name:String(x.nameVi||x.name||x.group||'Chưa phân loại'),quantity:Number.isFinite(q)?q:null,unit,cost:Number.isFinite(cost)?cost:0,source:String(x.source||x.sourceFile||k)};
}
function periodOf(d,m){
 if(m==='day')return d;
 if(m==='year')return d.slice(0,4);
 if(m==='week'){const z=new Date(d+'T00:00:00');z.setDate(z.getDate()-(z.getDay()+6)%7);return z.getFullYear()+'-'+String(z.getMonth()+1).padStart(2,'0')+'-'+String(z.getDate()).padStart(2,'0')}
 return d.slice(0,7);
}
function filtered(){
 return records.map(x=>{const g=groupOf(x);return g?rowOf(x,g):null})
 .filter(x=>x&&x.date>=filters.from&&x.date<=filters.to&&(filters.group==='all'||filters.group===x.group));
}
function aggregate(rows,m){
 const map=new Map();
 for(const x of rows){
  const p=periodOf(x.date,m),key=[p,x.group,x.indicator,x.code,x.name,x.unit].join('|');
  const a=map.get(key)||{period:p,group:x.group,indicator:x.indicator,code:x.code,name:x.name,quantity:null,unit:x.unit,cost:0,count:0};
  if(x.quantity!==null)a.quantity=(a.quantity||0)+x.quantity;
  a.cost+=x.cost;a.count++;map.set(key,a);
 }
 return [...map.values()].sort((a,b)=>b.period.localeCompare(a.period)||a.name.localeCompare(b.name,'vi')||a.code.localeCompare(b.code));
}
function total(rows,key){return rows.reduce((s,x)=>s+Number(x[key]||0),0)}
function exportWorkbook(group){
 if(!window.XLSX)return alert('Không tải được thư viện Excel.');
 const rows=filtered().filter(x=>!group||x.group===group),detail=aggregate(rows,filters.period);
 const book=XLSX.utils.book_new();
 const add=(name,data)=>{const ws=XLSX.utils.aoa_to_sheet(data);ws['!cols']=[{wch:14},{wch:14},{wch:28},{wch:18},{wch:34},{wch:18},{wch:12},{wch:24},{wch:28}];XLSX.utils.book_append_sheet(book,ws,name)};
 const summary=[['Kỳ','Nhóm','Chỉ tiêu','Mã loại','Loại / hạng mục','Khối lượng','ĐVT','Chi phí / doanh thu (VND)','Số dòng']];
 detail.forEach(x=>summary.push([x.period,x.group,x.indicator,x.code,x.name,x.quantity,x.unit,x.cost,x.count]));
 const raw=[['Ngày','Nhóm','Chỉ tiêu','Mã loại','Loại / hạng mục','Khối lượng','ĐVT','Chi phí / doanh thu (VND)','Nguồn']];
 rows.forEach(x=>raw.push([x.date,x.group,x.indicator,x.code,x.name,x.quantity,x.unit,x.cost,x.source]));
 add('Tong quan',summary);add('Chi tiet',raw);
 const qr=rows.filter(x=>x.group==='Rác thải'&&x.source==='qr-weigh-approved');
 if(!group||group==='Rác thải'){
  const q=[['Ngày','Mã loại','Loại chất thải','Khối lượng tịnh','ĐVT','Trạng thái nguồn']];
  qr.forEach(x=>q.push([x.date,x.code,x.name,x.quantity,x.unit,'Đã duyệt']));
  add('QR da duyet',q);
 }
 XLSX.writeFile(book,'EHS_Bao_cao_'+(group?group.replace(/\s/g,'_'):'tong_hop')+'_'+filters.from+'_'+filters.to+'.xlsx');
}
function render(){
 const root=$('unifiedReportMount');if(!root)return;
 const rows=filtered(),detail=aggregate(rows,filters.period);
 const cards=GROUPS.filter(g=>filters.group==='all'||filters.group===g).map((g,i)=>{
  const a=rows.filter(x=>x.group===g),d=detail.filter(x=>x.group===g);
  const units=new Map();a.forEach(x=>{if(x.quantity!==null&&x.unit)units.set(x.unit,(units.get(x.unit)||0)+x.quantity)});
  const qr=a.filter(x=>x.source==='qr-weigh-approved');
  const body=d.map(x=>'<tr><td>'+esc(x.period)+'</td><td>'+esc(x.indicator)+'</td><td>'+esc(x.code||'—')+'</td><td>'+esc(x.name)+'</td><td>'+(x.quantity===null?'—':fmt(x.quantity))+'</td><td>'+esc(x.unit||'—')+'</td><td>'+fmt(x.cost)+'</td></tr>').join('');
  return '<article class="ehs-report-card ehs-report-card-'+i+'"><header class="ehs-report-card-head"><div><span class="ehs-report-eyebrow">BÁO CÁO '+String(i+1).padStart(2,'0')+'</span><h3>'+g+'</h3><p>'+a.length+' dòng dữ liệu trong kỳ đã chọn</p></div><button type="button" data-export-group="'+esc(g)+'">Xuất Excel</button></header><div class="ehs-report-kpis"><div><span>Khối lượng / lưu lượng</span><strong>'+([...units].map(([u,v])=>fmt(v)+' '+esc(u)).join(' · ')||'—')+'</strong></div><div><span>Chi phí / doanh thu</span><strong>'+fmt(total(a,'cost'))+' VND</strong></div><div><span>Số hạng mục</span><strong>'+d.length+'</strong></div></div>'+(g==='Rác thải'?'<p class="ehs-report-qr-inline"><strong>QR đã duyệt (QR cân rác đã duyệt):</strong> '+fmt(total(qr,'quantity'))+' kg · '+qr.length+' lượt cân <span>Đã gộp trong số liệu rác thải, không cộng thành nhóm riêng.</span></p>':'')+'<div class="ehs-report-table-wrap"><table><thead><tr><th>Kỳ</th><th>Chỉ tiêu</th><th>Mã loại</th><th>Loại / hạng mục</th><th>Khối lượng</th><th>ĐVT</th><th>Chi phí / doanh thu (VND)</th></tr></thead><tbody>'+(body||'<tr><td colspan="7" class="ehs-report-empty">Chưa có dữ liệu thuộc nhóm này trong kỳ đã chọn.</td></tr>')+'</tbody></table></div></article>';
 }).join('');
 root.innerHTML='<div class="ehs-report-shell"><div class="ehs-report-toolbar"><div><span class="ehs-report-eyebrow">EHS · MANAGEMENT REPORTS</span><h2>Báo cáo tổng hợp môi trường</h2><p>Ba nhóm dữ liệu vận hành trên cùng một bộ lọc. Chỉ dữ liệu QR đã phê duyệt mới được đưa vào báo cáo.</p></div><button class="primary" id="rptExportAll" type="button">Xuất toàn bộ Excel</button></div><div class="ehs-report-filters"><label>Nhóm báo cáo<select id="rptGroup"><option value="all">Tất cả nhóm</option><option value="XLNT">XLNT</option><option value="Cây xanh">Cây xanh</option><option value="Rác thải">Rác thải</option></select></label><label>Gom theo<select id="rptPeriod"><option value="day">Ngày</option><option value="week">Tuần</option><option value="month" selected>Tháng</option><option value="year">Năm</option></select></label><label>Từ ngày<input id="rptFrom" type="date" value="'+filters.from+'"></label><label>Đến ngày<input id="rptTo" type="date" value="'+filters.to+'"></label></div><div class="ehs-report-cards">'+(cards||'<div class="ehs-report-empty">Không có dữ liệu trong kỳ đã chọn.</div>')+'</div><p class="ehs-report-footnote">Nguồn: nhật ký môi trường, dữ liệu Excel / nhập tay đã lưu và các lượt cân QR đã duyệt. Dữ liệu chờ duyệt không được tính.</p></div>';
 $('rptGroup').value=filters.group;$('rptPeriod').value=filters.period;
 $('rptGroup').addEventListener('change',e=>{filters.group=e.target.value;render()});
 $('rptPeriod').addEventListener('change',e=>{filters.period=e.target.value;render()});
 $('rptFrom').addEventListener('change',e=>{filters.from=e.target.value;render()});
 $('rptTo').addEventListener('change',e=>{filters.to=e.target.value;render()});
 $('rptExportAll').onclick=()=>exportWorkbook('');
 root.querySelectorAll('[data-export-group]').forEach(b=>b.addEventListener('click',()=>exportWorkbook(b.dataset.exportGroup)));
}
function exportExcel(){exportWorkbook('')}
export function initUnifiedReport(){const root=$('unifiedReportMount');if(root){root.dataset.ready='true';render()}}
export function setUnifiedReportRecords(rows){records=Array.isArray(rows)?rows.slice():[];if($('unifiedReportMount')?.dataset.ready==='true')render()}
