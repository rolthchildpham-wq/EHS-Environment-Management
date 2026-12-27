import {initializeApp} from 'https://www.gstatic.com/firebasejs/11.6.0/firebase-app.js';
import {getAuth,onAuthStateChanged,GoogleAuthProvider,signInWithPopup,signOut,setPersistence,browserLocalPersistence} from 'https://www.gstatic.com/firebasejs/11.6.0/firebase-auth.js';
import {getFirestore,collection,getDocs,query,limit} from 'https://www.gstatic.com/firebasejs/11.6.0/firebase-firestore.js';
import {resolveMember} from './member-admin.js?v=20261112f';
import {loadEhsPermissions,may} from './ehs-permissions.js?v=20261227qrgrant1';
import {mountQrStock,unmountQrStock} from './ehs-qr-stock.js?v=20261227intakeonly1';
import {installAppCheck} from './app-check.js';
const $=id=>document.getElementById(id);
const config=window.EHS_FIREBASE_CONFIG;
let auth=null,db=null,actor=null,role=null,rows=[];
const status=message=>$('pageStatus').textContent=message;
async function readOperations(){
 const snap=await getDocs(query(collection(db,'operations'),limit(5000)));
 rows=snap.docs.map(d=>({id:d.id,...d.data()}));
}
async function refreshRows(){await readOperations()}
function showAuth(){ $('authPanel').hidden=false;$('accessPanel').hidden=true;$('qrStockMount').hidden=true;unmountQrStock(); }
async function openIntake(user,membership){
 actor=user;role=membership?.role||null;
 await loadEhsPermissions(db,user,role);
 if(!role||!may('qr_in')){
  unmountQrStock();$('authPanel').hidden=true;$('accessPanel').hidden=false;$('qrStockMount').hidden=true;return;
 }
 try{
  await readOperations();
  $('authPanel').hidden=true;$('accessPanel').hidden=true;$('qrStockMount').hidden=false;
  mountQrStock(db,actor,role,()=>rows,refreshRows);
 }catch(error){status('Không tải được danh mục vật tư: '+error.message);$('authPanel').hidden=false;}
}
if(!config){status('Thiếu cấu hình Firebase.');}
else{
 const app=initializeApp(config);installAppCheck(app);auth=getAuth(app);db=getFirestore(app);
 $('loginButton').onclick=async()=>{
  try{await setPersistence(auth,browserLocalPersistence);await signInWithPopup(auth,new GoogleAuthProvider());}
  catch(error){status('Đăng nhập không thành công: '+error.message);}
 };
 $('logoutButton').onclick=()=>signOut(auth);
 onAuthStateChanged(auth,async user=>{
  actor=user;role=null;
  if(!user){await loadEhsPermissions(null,null,null);showAuth();return;}
  status('Đang xác minh quyền nhập vật tư…');
  try{const membership=await resolveMember(db,user);await openIntake(user,membership);}
  catch(error){showAuth();status('Không xác minh được tài khoản: '+error.message);}
 });
}