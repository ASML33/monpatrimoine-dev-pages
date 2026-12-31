'use strict';
const $=id=>document.getElementById(id),info=s=>$('status').textContent=s;
const required=b=>{if(!b)throw Error('Contrôle de sécurité ou d’intégrité non satisfait. Opération arrêtée.')};
const digest=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
const manifest={"hash":"7a9e57b59685c2b0f921abf9622e978dba2e6c05c1aef1b62bad6bc00dc7f91e","size":50582096,"keys":["contracts","assets","positions","cash_balances","cash_flows","position_snapshots","patrimonial_legacy_sources","patrimonial_daily_captures"],"end":30508,"short":"d7d5362006cb8b81a7ccbb6372518306ec1479c700b9f97f5d2ee28b2df1488a"},scope='https://www.googleapis.com/auth/drive.file',root='https://www.googleapis.com/',folder='application/vnd.google-apps.folder';
let token='',active=false;
const meta='id,parents,ownedByMe,shared,trashed,name,mimeType,appProperties,size,sha256Checksum';
async function request(path,init={},binary=false){
 const r=await fetch(root+path,{...init,cache:'no-store',redirect:'error',credentials:'omit',headers:{...init.headers,Authorization:'Bearer '+token}});
 if(!r.ok)throw Object.assign(Error('Google Drive indisponible ('+r.status+'). Reconnecte-toi pour vérifier la copie.'),{status:r.status});
 return binary?r.arrayBuffer():r.json()
}
const api=(path,init,binary)=>request('drive/v3/files'+path,init,binary);
const check=(f,key,name,parent)=>{
 required(f.ownedByMe===true&&f.shared===false&&f.trashed===false&&f.name===name&&f.appProperties?.mpdev===key&&/^[\w-]+$/.test(f.id));
 if(parent)required(f.parents?.length===1&&f.parents[0]===parent);
 required(f.mimeType===(key==='r2'?'application/octet-stream':folder));
 return f.id
}

const names={root:'MonPatrimoine Dev',data:'Données Financières',r2:'Dev-R2-anonyme.ndjson'}
let dataRoot=null;let fullData=null,lastVerified=0
let verifiedToken=null,preview=null
async function locate(){
 if(verifiedToken!==token){
 preview=null
 const about=await request('drive/v3/about?fields=user(emailAddress)')
 required(await digest(new TextEncoder().encode(about.user.emailAddress.toLowerCase()))==='b57ed14a4bd35fafdaa1d58f8f72687210e1b1f16c5a32c2a84ce9c4e8bffbd0')
 verifiedToken=token
 }
 const q='trashed=false and ('+Object.entries(names).map(([k,n])=>"appProperties has { key='mpdev' and value='"+k+"' } or name='"+n+"'").join(' or ')+')'
 const result=await api('?'+new URLSearchParams({q,fields:'files('+meta+'),nextPageToken,incompleteSearch',spaces:'drive'}))
 required(!result.nextPageToken&&!result.incompleteSearch&&result.files.length===3)
 let parent,file
 for(const [k,n] of Object.entries(names)){
  file=result.files.find(f=>f.appProperties?.mpdev===k)
  required(file);parent=check(file,k,n,parent);if(k==="root")dataRoot=parent
 }
 required(file.sha256Checksum===manifest.hash&&Number(file.size)===manifest.size)
 return parent
}
function parse(data,all){
 const keys=all?manifest.keys:manifest.keys.slice(0,6)
 const groups=Object.fromEntries(keys.map(k=>[k,[]]))
 for(const line of new TextDecoder().decode(data).trim().split('\n')){
  const {kind,ordinal,data:r}=JSON.parse(line)
  required(keys.includes(kind)&&groups[kind].length+1===ordinal)
  groups[kind].push(kind.startsWith('patrimonial_')?null:r)
 }
 for(const k of keys)required(groups[k].length)
 const {contracts,assets,positions}=groups
 for(const p of positions)required(contracts.some(c=>c.id===p.contract_id)&&assets.some(a=>a.id===p.asset_id))
 return groups
}
function el(tag,text){const n=document.createElement(tag);n.textContent=text;return n}
function render(g){
 const labels=['Contrats','Actifs','Positions','Soldes','Mouvements','Instantanés de positions','Sources historiques','Captures publiées']
 const stats=el('div','');stats.className='stats'
 Object.values(g).forEach((list,i)=>{let item=el('article','');item.append(el('b',list.length),labels[i]);stats.append(item)})
 const panel=el('div',''),selector=el('select','')
 selector.id='contract'
 const label=el('label','Explorer un contrat');label.htmlFor=selector.id
 g.contracts.forEach((c,i)=>{
  const count=g.positions.filter(p=>p.contract_id===c.id).length
  selector.append(el('option','Contrat '+String(i+1).padStart(2,'0')+' · '+count+' position'+(count>1?'s':'')))
 })
 selector.selectedIndex=g.contracts.findIndex(c=>g.positions.some(p=>p.contract_id===c.id))
 selector.onchange=()=>{
  const id=g.contracts[selector.selectedIndex].id
  panel.replaceChildren()
  const positions=g.positions.filter(p=>p.contract_id===id)
  for(const p of positions){
   const asset=g.assets.findIndex(a=>a.id===p.asset_id)+1
   const row=el('article','Position '+(g.positions.indexOf(p)+1))
   row.append(el('b','Actif '+String(asset).padStart(2,'0')));panel.append(row)
  }
  if(!positions.length)panel.append(el('p','Aucune position pour ce contrat.'))
  const flows=g.cash_flows.filter(f=>f.source_contract_id===id||f.destination_contract_id===id).length
  panel.append(el('p','Mouvements associés · '+flows))
 }
 selector.onchange()
 $('report').replaceChildren(stats,label,selector,panel)
}
async function openDrive(full=false){
 if(active)return
 active=true;fullData=null;$('simulate').hidden=true
 const t=performance.now()
 $('report').replaceChildren();$('title').textContent='Contrôle en cours'
 $('refresh').hidden=$('full').hidden=true
 info('Vérification du compte et de la copie privée…')
 try{
  const id=await locate()
  const path='/'+id+'?alt=media'
  const duration=()=>Math.round(performance.now()-t).toLocaleString('fr-FR')+' ms'
  if(!full&&preview?.id===id){
   render(preview.groups)
   $('title').textContent='Portefeuille vérifié hors historique'
   info('Empreinte et accès vérifiés sur Drive en '+duration()+' · Données inchangées réutilisées dans cet onglet')
   $('full').hidden=false
   return
  }
  let bytes
  if(!full){
   try{bytes=await api(path,{headers:{Range:'bytes=0-'+(manifest.end-1)}},true)}
   catch(e){if(![400,416].includes(e.status))throw e;full=true}
  }
  if(full){info('Lecture de la copie complète…');bytes=await api(path,{},true)}
  const all=bytes.byteLength===manifest.size
  required(all||(!full&&bytes.byteLength===manifest.end))
  required(await digest(bytes)===(all?manifest.hash:manifest.short))
  const g=parse(bytes,all)
  preview={id,dir:dataRoot,groups:Object.fromEntries(manifest.keys.slice(0,6).map(k=>[k,g[k]]))}
  if(all)fullData=g
  render(g)
  $('title').textContent=all?'Copie complète vérifiée':'Portefeuille vérifié hors historique'
  const volume=all?'50,58 Mo':'30,51 ko'
  info(volume+' lus sur Drive en '+Math.round(performance.now()-t).toLocaleString('fr-FR')+' ms · '+(all?'Historique inclus':'Historique à la demande'))
  $('full').hidden=all
 }catch(e){
  preview=null;verifiedToken=null
  $('report').replaceChildren();$('title').textContent='Lecture interrompue'
  info(e.message.startsWith('Google Drive')?e.message:'Impossible de vérifier le compte, le dossier privé ou le fichier. Aucune donnée affichée.')
 }finally{$('simulate').hidden=!preview;active=false;lastVerified=preview?Date.now():0;$('refresh').hidden=false}
}
$('full').onclick=()=>openDrive(true)
$('refresh').onclick=()=>openDrive()
$('exit').onclick=()=>location.reload()
$('connect').onclick=()=>{
 if(!window.google?.accounts?.oauth2){info('Connexion Google indisponible. Recharge la page.');return}
 google.accounts.oauth2.initTokenClient({client_id:'69532560867-9jtng33ngh7le44a46aijhdisl9sklme.apps.googleusercontent.com',scope,include_granted_scopes:false,callback:r=>{
 if(!r.access_token||!google.accounts.oauth2.hasGrantedAllScopes(r,scope)){info('Connexion non autorisée.');return}
 preview=null;verifiedToken=null;token=r.access_token;$('exit').hidden=false;$('connect').hidden=true;$('drive').classList.add('verified');openDrive().then(()=>{if(preview)$('simulate').click()})
 }}).requestAccessToken({prompt:'select_account'})
}
let scriptReady=false
function switchView(sim){
 $('driveStyle').disabled=sim;$('siteStyle').disabled=!sim
 $('drive').hidden=sim;$('b45').hidden=!sim
 window.scrollTo(0,0)
}
window.backToDrive=failed=>{
 window.clearSimulation?.()
 history.replaceState(null,'',location.pathname)
 switchView(false)
 if(failed)info('Simulation interrompue. Vérifie la copie Drive avant de réessayer.')
}
$('simulate').onclick=async()=>{
 if(active)return
 $('simulate').disabled=true
 try{
  if(preview&&Date.now()-lastVerified>60000)await openDrive()
  required(preview&&manifest.hash==='7a9e57b59685c2b0f921abf9622e978dba2e6c05c1aef1b62bad6bc00dc7f91e')
  // La simulation ne consomme que la structure et le nombre de captures de la version réconciliée.
  const source=fullData||{...preview.groups,simulatedDays:355}
  const checked=preview
  if(!scriptReady){
   await new Promise((ok,fail)=>{const s=document.createElement('script');s.src='./site.js';s.onload=ok;s.onerror=fail;document.head.append(s)})
   scriptReady=true
  }
  required(checked===preview)
  history.replaceState(null,'',location.pathname)
  switchView(true)
  window.mountSimulation({...source,cloud:snapshotsFor(checked)})
 }catch{window.backToDrive(true)}finally{$('simulate').disabled=false}
}

// Snapshots of simulated edits only. Never modify the source file.
function snapshotsFor(session) {
 const fields=meta+',createdTime'
 const assertPrivate=(f,p,k)=>{
  required(f.ownedByMe===true&&f.shared===false&&f.trashed===false&&f.parents?.length===1&&f.parents[0]===p&&f.appProperties?.mpdev===k&&/^[\w-]+$/.test(f.id))
  if(k==='saves1')required(f.name==='Sauvegardes'&&f.mimeType===folder)
  else required(f.mimeType==='application/json'&&/^Simulation-D1-[\da-f-]{36}\.json$/.test(f.name)&&Number(f.size)>0&&Number(f.size)<300000&&f.sha256Checksum===f.appProperties.hash&&/^[a-f0-9]{64}$/.test(f.sha256Checksum))
  return f
 }
 async function listFiles(p,k){
  const q="trashed=false and '"+p+"' in parents and "+(k==='saves1'?"name='Sauvegardes'":"appProperties has { key='mpdev' and value='d1' }")
  const r=await api('?'+new URLSearchParams({q,fields:'files('+fields+'),nextPageToken,incompleteSearch',spaces:'drive',pageSize:'1000',orderBy:'createdTime desc'}))
  required(!r.nextPageToken&&!r.incompleteSearch)
  return r.files.map(f=>assertPrivate(f,p,k))
 }
 async function parent(create=false){
  required(preview===session&&session.id===await locate()&&session.dir===preview.dir)
  let a=await listFiles(session.dir,'saves1')
  if(!a.length&&create){
   await api('?fields=id',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:'Sauvegardes',parents:[session.dir],mimeType:folder,appProperties:{mpdev:'saves1'}})})
   a=await listFiles(session.dir,'saves1')
  }
  required(a.length<=1)
  return a[0]?.id
 }
 return {
  async list(){const p=await parent();return p?listFiles(p,'d1'):[]},
  async read(f){
   const p=await parent()
   required(p&&/^[\w-]+$/.test(f.id))
   const file=assertPrivate(await api('/'+f.id+'?fields='+fields),p,'d1')
   required(file.sha256Checksum===f.sha256Checksum)
   const bytes=await api('/'+f.id+'?alt=media',{},true)
   required(bytes.byteLength===Number(file.size)&&await digest(bytes)===file.sha256Checksum)
   return new TextDecoder().decode(bytes)
  },
  async save(data){
   const p=await parent(true);required(p&&data.length<300000)
   const hash=await digest(new TextEncoder().encode(data)),id=crypto.randomUUID(),boundary='dev'+id
   const metadata={name:'Simulation-D1-'+id+'.json',appProperties:{mpdev:'d1',hash},parents:[p],mimeType:'application/json'}
   const body=['--'+boundary,'Content-Type: application/json; charset=UTF-8','',JSON.stringify(metadata),'--'+boundary,'Content-Type: application/json','',data,'--'+boundary+'--',''].join('\r\n')
   const saved=await request('upload/drive/v3/files?uploadType=multipart&fields='+fields,{method:'POST',headers:{'Content-Type':'multipart/related; boundary='+boundary},body})
   assertPrivate(saved,p,'d1');required(saved.sha256Checksum===hash&&saved.name===metadata.name)
   required(await this.read(saved)===data)
   return saved
  }
 }
}

if(self!==top){document.body.replaceChildren()}
else if(location.origin==='https://dev.monpatrimoine.rondolat.com'){
 $('demo').hidden=false; $('demo').onclick=()=>{location.hash='demo';location.reload()}; if(location.hash==='#demo'){demoMode()}else{const sdk=document.createElement('script');sdk.src='https://accounts.google.com/gsi/client';document.head.append(sdk)}
}else if(location.protocol==='https:'||location.hostname==='127.0.0.1'){demoMode()}else{document.body.replaceChildren()}
function demoMode(){ $('demo').hidden=true;
 $('connect').remove();$('drive').classList.add('demo')
 document.querySelector('main > p:not(.label)').textContent='Cette démonstration génère un portefeuille fictif dans ce navigateur. Aucune connexion à Google Drive.'
 $('title').textContent='Simulation sur GitHub Pages'
 info('Aucun accès aux fichiers privés.')
 $('simulate').hidden=false
 $('simulate').onclick=async()=>{
 const rows=(n,fn)=>Array.from({length:n},(_,i)=>fn(i))
 const demo={simulatedDays:355,contracts:rows(15,i=>({id:'c'+i,envelope_type_id:'e'+(i%5)})),assets:rows(17,i=>({id:'a'+i})),positions:rows(15,i=>({id:'p'+i,contract_id:'c'+i,asset_id:'a'+i})),cash_balances:rows(6,i=>({id:'b'+i,contract_id:'c'+i}))}
 $('simulate').disabled=true
 try{
 if(!window.mountSimulation)await new Promise((ok,fail)=>{const s=document.createElement('script');s.src='./site.js';s.onload=ok;s.onerror=fail;document.head.append(s)})
 history.replaceState(null,'',location.pathname);switchView(true);window.mountSimulation(demo)
 }catch{window.backToDrive(false);info('Simulation indisponible.')}finally{$('simulate').disabled=false}
 }
}
