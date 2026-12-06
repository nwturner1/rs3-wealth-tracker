// Autosave must update the selected file. The separate restore picker only reads.
const fileAccess={mode:'readwrite'};
const filename='rs3-portfolio-backup.json';
export const backupPickerOptions={
  id:'rs3-backup',
  types:[{description:'JSON backup',accept:{'application/json':['.json']}}]
};

export function backupPortfolios(backup){
  if(!backup||typeof backup!=='object'||Array.isArray(backup))throw Error('Invalid backup');
  const source=Object.hasOwn(backup,'portfolios')?backup.portfolios:{[backup.game??'rs3']:backup};
  if(!source||typeof source!=='object'||Array.isArray(source))throw Error('Invalid backup');
  const portfolios={};
  for(const [id,portfolio] of Object.entries(source)){
    if(id!=='rs3'&&id!=='osrs')throw Error('Unrecognized game in backup');
    if(portfolio===null)continue;
    if(!Array.isArray(portfolio?.holdings))throw Error('Invalid portfolio in backup');
    portfolios[id]=portfolio;
  }
  if(!Object.keys(portfolios).length)throw Error('No portfolios in backup');
  return portfolios;
}

export async function pickBackupFile(openPicker){
  const [handle]=await openPicker(backupPickerOptions);
  return handle?handle.getFile():null;
}

export function usesSharedBackup(location){
  return location.origin==='https://nwturner1.github.io'&&location.pathname.startsWith('/rs3-wealth-tracker/');
}

function backupStore(name){
  const database=new Promise((resolve,reject)=>{
    const request=indexedDB.open(name,1);
    request.onupgradeneeded=()=>request.result.createObjectStore('settings');
    request.onsuccess=()=>resolve(request.result);
    request.onerror=()=>reject(request.error);
  });
  return async (mode,operation)=>{
    const db=await database;
    return new Promise((resolve,reject)=>{
      const tx=db.transaction('settings',mode);
      const request=operation(tx.objectStore('settings'));
      tx.oncomplete=()=>resolve(request.result);
      tx.onabort=()=>reject(tx.error);
    });
  };
}

async function checksum(text){
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text));
  return Array.from(new Uint8Array(bytes),byte=>byte.toString(16).padStart(2,'0')).join('');
}

export function setupBackupAutosave({serialize,restore,previewFile}){
  const panel=document.getElementById('backupAutosave');
  if(!panel||(!previewFile&&typeof window.showSaveFilePicker!=='function')||!window.indexedDB||!window.crypto?.subtle)return ()=>{};

  const choose=document.getElementById('chooseAutoBackup');
  const resume=document.getElementById('resumeAutoBackup');
  const accessNotice=document.getElementById('autosaveAccessNotice');
  const resumeNotice=document.getElementById('resumeAutoBackupNotice');
  const restoreFile=document.getElementById('restoreAutoBackup');
  const stop=document.getElementById('stopAutoBackup');
  const message=document.getElementById('autoBackupStatus');
  const clear=document.getElementById('clearPortfolio');
  const clearHelp=document.getElementById('clearPortfolioHelp');
  panel.hidden=false;

  let link=null,busy=false,queued=false,conflict=false,permissionNeeded=false;
  const transaction=backupStore(previewFile?'rs3-preview-backup-settings':'rs3-backup-settings');
  const tell=text=>{message.textContent=text;};
  const read=async handle=>(await handle.getFile()).text();
  function showControls(){
    choose.textContent=previewFile?'Enable test autosave':link?'Choose another file':'Enable autosave';
    choose.hidden=!!(previewFile&&link);
    resume.hidden=!link||!permissionNeeded;
    accessNotice.hidden=!link||!permissionNeeded;
    resumeNotice.disabled=busy;
    restoreFile.hidden=!link||!conflict||permissionNeeded;
    stop.hidden=!link;
    clear.disabled=busy||!!link;
    clearHelp.hidden=!clear.disabled;
    clearHelp.textContent=link?'Turn off autosave before clearing all items.':'Checking autosave before clearing items…';
    for(const button of [choose,resume,restoreFile,stop])button.disabled=busy;
  }
  async function remember(record){
    const saved=previewFile&&record?{hash:record.hash}:record;
    await transaction('readwrite',store=>saved?store.put(saved,'backup'):store.delete('backup'));
    link=record;
  }
  function changedOnDisk(){
    conflict=true;
    tell(previewFile?'Test autosave paused. Restore the linked test backup to continue.':'Autosave paused. The shared backup differs. Download a copy to keep local changes before restoring the shared file.');
  }
  async function checkPermission(){
    permissionNeeded=(await link.handle.queryPermission(fileAccess))!=='granted';
    if(permissionNeeded)tell('Allow file access to resume autosave.');
    return !permissionNeeded;
  }
  async function sync(){
    if(!link||!await checkPermission())return;
    const {handle,hash}=link;
    const existing=await read(handle),data=serialize();
    if(data===null){
      if(existing)changedOnDisk();
      else if(previewFile)tell('Test autosave on · saves after you start a portfolio');
      return;
    }
    const existingHash=await checksum(existing);
    if(existing===data){
      if(hash!==existingHash)await remember({handle,hash:existingHash});
      conflict=false;
      tell('Autosave on · '+handle.name);
      return;
    }
    if(existingHash!==hash){changedOnDisk();return;}

    const dataHash=await checksum(data);
    const stream=await handle.createWritable({mode:'exclusive'});
    try{
      await stream.write(data);
      if(await read(handle)!==existing){
        await stream.abort();
        changedOnDisk();
        return;
      }
      await stream.close();
    }catch(error){
      await stream.abort().catch(()=>{});
      throw error;
    }
    await remember({handle,hash:dataHash});
    conflict=false;
    tell('Backup saved · '+handle.name);
  }
  async function run(task){
    if(busy)return;
    busy=true;
    showControls();
    try{
      await task();
    }catch(error){
      if(link&&['NotAllowedError','SecurityError'].includes(error.name)){
        permissionNeeded=true;
        tell('Allow file access to resume autosave.');
      }else if(error.name!=='AbortError')tell('Autosave could not update the backup. Check file access or choose another file.');
    }finally{
      busy=false;
      showControls();
      if(queued)queueMicrotask(flush);
    }
  }
  function flush(){
    if(busy||!queued)return;
    queued=false;
    return run(sync);
  }
  function queue(){
    if(!queued){queued=true;queueMicrotask(flush);}
  }
  choose.onclick=()=>run(async()=>{
    const handle=previewFile?await previewFile():await window.showSaveFilePicker({...backupPickerOptions,suggestedName:filename});
    const existing=await read(handle);
    await remember({handle,hash:existing===''?await checksum(existing):null});
    conflict=false;
    await sync();
  });
  resume.onclick=resumeNotice.onclick=()=>run(async()=>{
    permissionNeeded=(await link.handle.requestPermission(fileAccess))!=='granted';
    if(permissionNeeded){tell('File access is required to resume autosave.');return;}
    await sync();
  });
  restoreFile.onclick=()=>run(async()=>{
    if(!await checkPermission())return;
    const {handle}=link;
    const text=await read(handle);
    const hash=await checksum(text);
    try{restore(text);}catch{tell('The file is not a valid portfolio backup.');return;}
    await remember({handle,hash});
    conflict=false;
    tell(previewFile?'Test backup restored · autosave on':'Shared backup restored · autosave on');
  });
  stop.onclick=()=>run(async()=>{
    await remember(null);
    conflict=false;
    permissionNeeded=false;
    tell('Autosave off.');
  });
  window.addEventListener('focus',()=>{if(link)queue();});
  document.addEventListener('visibilitychange',()=>{if(link&&!document.hidden)queue();});
  run(async()=>{
    const saved=await transaction('readonly',store=>store.get('backup'));
    if(saved)link=previewFile?{handle:await previewFile(),hash:saved.hash}:saved;
    if(link)await sync();
  });
  return queue;
}
