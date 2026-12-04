import { setupBackupAutosave } from './backup-autosave.js?v=35';

const $=id=>document.getElementById(id);
const CASH=3,INVESTMENTS=4,TRADING_CAPITAL=5,OTHER_HOLDINGS=7;
const MAX_QUOTE_AGE=7*86400;
const holdingColors=['#16803d','#ef4444','#8b5cf6','#be185d','#0f766e'];
const chartGroups=[
  {category:CASH,label:'Cash and spirit shards',color:'#d9aa20'},
  {category:INVESTMENTS,label:'Investments',color:'#0891b2'},
  {category:TRADING_CAPITAL,label:'GE trading capital',color:'#2563eb'}
];
const isInvested=holding=>holding.category===INVESTMENTS;
const hasHolding=(items,id,invested)=>items.some(item=>item.id===id&&isInvested(item)===invested);
const addToInvestments=()=>($('holdingDestination')?.value??'invested')==='invested';
const load=(k,d)=>{try{return JSON.parse(localStorage.getItem(k))??d}catch{return d}},save=(k,v)=>localStorage.setItem(k,JSON.stringify(v));
const template=[{"name":"Green partyhat","category":0,"unit":0,"quantity":0,"id":1044,"automatic":false},{"name":"Red Hallowe'en mask","category":1,"unit":0,"quantity":0,"id":1057,"automatic":false},{"name":"Santa hat","category":2,"unit":0,"quantity":0,"id":1050,"automatic":false},{"name":"Coins","category":3,"unit":1,"quantity":0,"id":995,"automatic":false},{"name":"Spirit shards","category":3,"unit":25,"quantity":0,"automatic":false,"id":12183},{"name":"Third age druidic cloak","category":6,"unit":0,"quantity":0,"id":19311,"automatic":false},{"name":"Third age platebody","category":6,"unit":0,"quantity":0,"id":10348,"automatic":false},{"name":"Third age platelegs","category":6,"unit":0,"quantity":0,"id":10346,"automatic":false},{"name":"Third age robe top","category":6,"unit":0,"quantity":0,"id":10338,"automatic":false},{"name":"Third age robe","category":6,"unit":0,"quantity":0,"id":10340,"automatic":false},{"name":"Third age amulet","category":6,"unit":0,"quantity":0,"id":10344,"automatic":false},{"name":"Third age kiteshield","category":6,"unit":0,"quantity":0,"id":10352,"automatic":false}];
let holdings=load('rs3-holdings',[]),balances=load('rs3-balances',[]),history=load('rs3-history',[]),prefs=load('rs3-prefs',{percent:1,minimum:100,ids:[1044,1057,1050]}),selected=-1,busy=false,market=load('rs3-market',null);let lastX=null,lastY=null;
let chartEntries=[];
let failedRefreshAt=null;
const savedChartHoldingLimit=load('rs3-chart-holding-limit',null);
let chartHoldingLimit=Number.isSafeInteger(savedChartHoldingLimit)&&savedChartHoldingLimit>=0?savedChartHoldingLimit:5;
let catalog=load('rs3-item-catalog',null),catalogRequest=null,removed=null;
let flips=load('rs3-flips',[]),removedFlip=null;
let legacyInvestmentGP=load('rs3-legacy-investment-gp',0);
let usingExample=localStorage.getItem('rs3-holdings')===null;
const gp=v=>Math.abs(v)>=1e9?(v/1e9).toFixed(2)+'B':Math.abs(v)>=1e6?(v/1e6).toFixed(2)+'M':Math.round(v).toLocaleString('en-US');
const holdingsValue=items=>items.reduce((sum,item)=>sum+item.unit*item.quantity,0);
const total=(items=holdings,positions=flips)=>holdingsValue(items)+tradingCapital(positions);
const values=()=>Array.from({length:OTHER_HOLDINGS+1},(_,i)=>i===TRADING_CAPITAL?tradingCapital():holdingsValue(holdings.filter(h=>h.category===i)));
const pct=(v,t)=>t?100*v/t:0;
function status(message){
  const line=$('status');
  line.textContent=message;line.hidden=!message;
}
function snapshot(){
  if(usingExample)return;
  if(holdings.length||flips.length||history.length){
    const d=new Date(),key=[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
    history=history.filter(x=>x.date!==key).concat({date:key,value:total()}).slice(-730);
    save('rs3-history',history);
  }
  queueBackup();
}
function renderMarketSummary(){
  const tracked=new Set([...holdings,...flips].map(item=>item.id));
  const freshSince=market?.at/1000-MAX_QUOTE_AGE;
  const quoted=[...tracked].filter(id=>{
    const trade=cachedTrades(id)[0]??market?.prices?.[id];
    return id!==995&&trade?.time>=freshSince;
  }).length;
  const failed=failedRefreshAt!==null,checked=new Date(failedRefreshAt??market?.at);
  const summary=`${quoted} ${failed?'saved':'live'} quotes · ${tracked.size} tracked`;
  const line=$('lastMarketCheck');
  if(Number.isFinite(checked.getTime())){
    const time=document.createElement('time');
    time.dateTime=checked.toISOString();time.textContent=checked.toLocaleString();
    line.replaceChildren(summary,failed?' · refresh failed at ':' · ',time,
      failed?' · using saved prices':' · missing/stale quotes retain saved values');
  }else line.textContent=summary+' · No price check yet';
  line.hidden=false;
}
function applyMarket(m,updates){
  save('rs3-market',m);
  market=m;
  for(const [index,holding] of holdings.entries()){
    const quote=updates[index];
    if(!holding.automatic||!quote)continue;
    const previousUnit=holding.unit;
    holding.unit=quote.unit;holding.tradeTime=quote.time;holding.method=quote.method;
    updateEditorPrice(index,previousUnit,holding);
  }
  if(!usingExample)save('rs3-holdings',holdings);
  snapshot();render();
}
const normalize=s=>String(s).toLowerCase().replace(/3rd/g,'third').replace(/[^a-z0-9]/g,'');
function validTrade(unit,time,now){
  return Number.isSafeInteger(unit)&&unit>0&&Number.isSafeInteger(time)&&time>0&&time<=now+300;
}
const tradeSides=[['Instant buy','high','highTime'],['Instant sell','low','lowTime']];
const tradeTimeFormat=new Intl.DateTimeFormat(undefined,{year:'numeric',month:'numeric',day:'numeric',hour:'numeric',minute:'2-digit'});
function reportedTrades(raw,now){
  const trades=[];
  for(const [side,priceKey,timeKey] of tradeSides){
    const unit=raw?.[priceKey],time=raw?.[timeKey];
    if(validTrade(unit,time,now))trades.push({unit,time,side});
  }
  return trades.sort((a,b)=>b.time-a.time);
}
function cachedTrades(id,quotes=market){
  if(quotes?.itemTrades)return quotes.itemTrades[id]??[];
  const trades=quotes?.trades?.filter(trade=>trade.id===id)??[];
  const latest=quotes?.latestTrades?.[id];
  return trades.length?trades.sort((a,b)=>b.time-a.time):latest?[latest]:[];
}
function tradingCapital(positions=flips,quotes=market){
  return positions.reduce((sum,item)=>sum+(cachedTrades(item.id,quotes)[0]?.unit??0)*item.quantity,0);
}
function priceFromTrade(trade){
  return trade?{unit:trade.unit,time:trade.time,method:'Latest '+trade.side.toLowerCase()}:null;
}

async function wiki(path){const r=await fetch('https://prices.runescape.wiki/api/v2/rs'+path,{headers:{Accept:'application/json'},cache:'no-store',signal:AbortSignal.timeout(15000)});if(!r.ok)throw Error('Wiki HTTP '+r.status);return r.json();}
async function refresh(){
  if(busy)return;
  if(!holdings.length&&!flips.length){renderTrades();status('Add an item under Holdings or Flipping to check prices');return;}
  busy=true;$('refresh').disabled=true;status('Checking Wiki prices…');
  try{
    const latest=(await wiki('/latest')).data;
    if(!latest||typeof latest!=='object'||Array.isArray(latest))throw Error('Unexpected price response');
    const updates=[],itemTrades={},now=Date.now()/1000;
    const freshSince=now-MAX_QUOTE_AGE;
    for(const [id,raw] of Object.entries(latest)){
      const trades=reportedTrades(raw,now);
      if(trades.length)itemTrades[id]=trades;
    }
    for(const [index,h] of holdings.entries()){
      const trade=itemTrades[h.id]?.[0],needsFirstPrice=h.automatic&&h.unit===0;
      const q=trade&&(needsFirstPrice||trade.time>=freshSince)?priceFromTrade(trade):null;
      if(h.automatic&&q&&h.id!==995&&Number.isSafeInteger(q.unit*h.quantity))updates[index]=q;
    }
    const nextMarket={at:Date.now(),itemTrades};
    const projected=holdings.reduce((s,h,index)=>s+(updates[index]?.unit??h.unit)*h.quantity,0)+tradingCapital(flips,nextMarket);
    if(!Number.isSafeInteger(projected))throw Error('Updated total too large');
    applyMarket(nextMarket,updates);updateFlipPrices();renderTrades();
    failedRefreshAt=null;status('');
  }catch(e){
    failedRefreshAt=Date.now();
    status('Live prices unavailable · saved values retained ('+e.message+')');
    $('tradeStatus').textContent='Refresh failed. Showing saved reports, if available.';
  }finally{
    renderMarketSummary();busy=false;$('refresh').disabled=false;
  }
}
function openPortfolio(){
  const firstOpen=$('app').hidden;
  $('app').hidden=false;$('refresh').disabled=busy;
  render();renderEditor();renderFlips();renderTrades();renderMarketSummary();snapshot();renderHistory();
  status(usingExample?'':'Portfolio saved on this device · tap Refresh to check prices');
  if(firstOpen)queueMicrotask(refresh);
}
async function itemCatalog(){
  if(catalog?.items?.length&&Date.now()-catalog.at<86400000)return catalog.items;
  if(!catalogRequest)catalogRequest=(async()=>{
    try{
      const items=await wiki('/mapping');
      if(!Array.isArray(items))throw Error('Unexpected item catalog');
      catalog={at:Date.now(),items:[{id:995,name:'Coins'},...items.filter(x=>Number.isSafeInteger(x.id)&&x.id>0&&x.id!==995&&typeof x.name==='string').map(({id,name})=>({id,name}))]};
      save('rs3-item-catalog',catalog);return catalog.items;
    }catch(e){if(catalog?.items?.length)return catalog.items;throw e;}
    finally{catalogRequest=null;}
  })();
  return catalogRequest;
}
async function searchItems(view){
  const isFlip=view==='flipping';
  const input=$(isFlip?'flipSearch':'itemSearch');
  const box=$(isFlip?'flipSearchResults':'searchResults');
  const message=$(isFlip?'flipSearchStatus':'searchStatus');
  const query=input.value.trim();box.replaceChildren();
  const term=normalize(query),isId=/^\d+$/.test(query);
  if(!isId&&term.length<2){message.textContent='Enter at least two characters, or an item ID.';return;}
  message.textContent='Searching item catalog…';
  try{
    const items=await itemCatalog();
    if(input.value.trim()!==query)return;
    const matches=items.filter(x=>(!isFlip||x.id!==995)&&(isId?x.id===Number(query):normalize(x.name).includes(term))).sort((a,b)=>Number(normalize(b.name)===term)-Number(normalize(a.name)===term)||a.name.localeCompare(b.name));
    const tracked=isFlip?flips:holdings;
    const invested=addToInvestments();
    const destination=invested?'Invested':'Owned';
    box.replaceChildren();
    message.textContent=matches.length?`${Math.min(matches.length,20)} of ${matches.length} matches`:'No matching items.';
    for(const item of matches.slice(0,20)){
      const row=document.createElement('div'),button=document.createElement('button');row.className='search-result';
      button.type='button';button.disabled=isFlip?tracked.some(h=>h.id===item.id):hasHolding(tracked,item.id,invested);
      button.textContent=button.disabled?'Tracked':isFlip?'Add':'Add to '+destination;
      button.setAttribute('aria-label',(button.disabled?'Tracked ':'Add ')+item.name+(isFlip?'':' to '+destination));
      button.onclick=()=>{
        if(!button.isConnected)return;
        if(isFlip)addFlip(item);else addItem(item,invested);
      };
      row.append(itemLabel(item),button);box.append(row);
    }
  }catch(e){if(input.value.trim()===query)message.textContent='Item search unavailable. Try Search again when online. ('+e.message+')';}
}
function itemLabel(item){
  const tradeable=item.id!==995;
  const label=document.createElement(tradeable?'a':'span'),icon=document.createElement('span'),image=document.createElement('img'),name=document.createElement('span');
  label.className='item-label';
  if(tradeable){
    label.href='https://prices.runescape.wiki/rs/item/'+item.id;
    label.target='_blank';label.rel='noopener noreferrer';
  }
  icon.className='item-icon';icon.setAttribute('aria-hidden','true');
  image.alt='';image.width=28;image.height=28;image.loading='lazy';image.decoding='async';image.referrerPolicy='no-referrer';
  image.onload=()=>icon.classList.add('loaded');
  image.onerror=()=>image.remove();
  image.src='https://secure.runescape.com/m=itemdb_rs/obj_sprite.gif?id='+item.id;
  name.textContent=item.name;icon.append(image);label.append(icon,name);
  return label;
}
function editedHoldings(){
  const copy=holdings.map((h,i)=>{
    const quantity=Number(document.querySelector(`[data-q="${i}"]`).value),unit=h.id===995?1:Number(document.querySelector(`[data-u="${i}"]`).value);
    if(!Number.isSafeInteger(quantity)||quantity<0||!Number.isSafeInteger(unit)||unit<0||!Number.isSafeInteger(quantity*unit))throw Error('Use nonnegative whole GP and quantities');
    return {...h,quantity,unit,automatic:h.id!==995&&!!document.querySelector(`[data-a="${i}"]`)?.checked};
  });
  if(!Number.isSafeInteger(total(copy)))throw Error('Total too large');
  return copy;
}
function savePortfolioData(){
  save('rs3-legacy-investment-gp',legacyInvestmentGP);
  save('rs3-holdings',holdings);save('rs3-balances',balances);
  if(usingExample){
    save('rs3-flips',flips);save('rs3-history',history);
    usingExample=false;$('exampleNotice').hidden=true;
  }
}
function savePortfolio(){savePortfolioData();snapshot();render();renderTrades();renderMarketSummary();}
function addItem(item,invested){
  try{
    if(hasHolding(holdings,item.id,invested))return;
    holdings=editedHoldings();
    const automatic=item.id!==995;
    const trade=automatic?cachedTrades(item.id)[0]:null;
    const q=priceFromTrade(trade);
    const holding={id:item.id,name:item.name,category:invested?INVESTMENTS:ownedCategory(item.id),quantity:1,unit:automatic?(q?.unit??0):1,automatic};
    if(!Number.isSafeInteger(total()+holding.unit))throw Error('Total too large');
    if(q){holding.tradeTime=q.time;holding.method=q.method;}
    holdings.push(holding);
    savePortfolio();renderEditor();
    const destination=$('holdingDestination');
    if(destination)destination.value='invested';
    searchItems('holdings');
    status(item.name+' added to '+(invested?'Invested':'Owned')+' · '+(automatic&&!trade?'no Wiki price in the last refresh':'quantity 1'));
  }catch(e){status(e.message);}
}
function ownedCategory(id){return template.find(item=>item.id===id)?.category??OTHER_HOLDINGS;}
function moveHolding(index){
  try{
    const copy=editedHoldings(),item=copy[index],invested=!isInvested(item),destination=invested?'Invested':'Owned';
    if(hasHolding(copy,item.id,invested))throw Error(item.name+' is already in '+destination+'. Edit the two quantities to reallocate it.');
    if(invested){
      item.ownedCategory=item.category;item.category=INVESTMENTS;
    }else{
      item.category=item.ownedCategory??ownedCategory(item.id);delete item.ownedCategory;
    }
    holdings=copy;savePortfolio();renderEditor();searchItems('holdings');
    status(item.name+' moved to '+destination);
  }catch(e){status(e.message);}
}
function removeItem(index){
  try{holdings=editedHoldings();removed={item:holdings[index],index};holdings.splice(index,1);savePortfolio();renderEditor();searchItems('holdings');$('undoRemove').hidden=false;status(removed.item.name+' removed');}catch(e){status(e.message);}
}
function readFlips(items){
  if(!Array.isArray(items))throw Error('Invalid active flips');
  const ids=new Set();
  return items.map(item=>{
    if(!item||typeof item.name!=='string'||!item.name.trim()||item.name.length>200||
       !Number.isSafeInteger(item.id)||item.id<=0||item.id===995||ids.has(item.id))throw Error('Invalid or duplicate active flip');
    const {id,name,quantity,buy=null,target=null}=item;
    if(!Number.isSafeInteger(quantity)||quantity<0||
       [buy,target].some(price=>price!==null&&(!Number.isSafeInteger(price)||price<0)))throw Error('Use nonnegative whole GP and quantities for active flips');
    ids.add(id);
    return {id,name,quantity,buy,target};
  });
}
function editedFlips(){
  return readFlips(flips.map((item,i)=>{
    const input=$('flipEditor').children[i].querySelector('input');
    if(!input.validity.valid)throw Error('Use nonnegative whole quantities for active flips');
    return {...item,quantity:input.value===''?0:input.valueAsNumber};
  }));
}
function saveFlips(positions){
  if(!Number.isSafeInteger(total(holdings,positions)))throw Error('Total too large');
  flips=positions;
  if(usingExample)savePortfolioData();
  save('rs3-flips',flips);
  snapshot();render();renderTrades();renderMarketSummary();
}
function addFlip(item){
  if(flips.some(flip=>flip.id===item.id))return;
  try{
    const positions=editedFlips();
    positions.push({id:item.id,name:item.name,quantity:1,buy:null,target:null});
    saveFlips(positions);renderFlips();searchItems('flipping');
    status(item.name+' added to active flips');
  }catch(e){status(e.message);}
}
function removeFlip(index){
  try{
    const positions=editedFlips();
    const [item]=positions.splice(index,1);
    saveFlips(positions);
    removedFlip={item,index};
    renderFlips();searchItems('flipping');
    status(item.name+' removed from active flips');
  }catch(e){status(e.message);}
}
function renderFlips(){
  const box=$('flipEditor');box.replaceChildren();
  $('saveFlips').hidden=!flips.length;
  $('undoFlipRemove').hidden=!removedFlip;
  if(!flips.length){
    const empty=document.createElement('p');empty.className='muted';empty.textContent='No active flips. Search above to add one.';box.append(empty);
  }
  flips.forEach((flip,index)=>{
    const row=document.createElement('div'),heading=document.createElement('div'),remove=document.createElement('button');
    row.className='holding flip-row';heading.className='holding-heading';
    remove.type='button';remove.textContent='Remove';remove.setAttribute('aria-label','Remove '+flip.name);remove.onclick=()=>removeFlip(index);
    heading.append(itemLabel(flip),remove);row.append(heading);
    row.insertAdjacentHTML('beforeend',`<div class="fields flip-fields">
      <label class="flip-quantity">Quantity<input type="number" min="0" step="1" value="${flip.quantity}"></label>
      <dl class="quote-details">
        <div><dt class="muted">Latest instant sell</dt><dd data-trade-side="Instant sell"></dd></div>
        <div><dt class="muted">Latest instant buy</dt><dd data-trade-side="Instant buy"></dd></div>
      </dl>
    </div>`);
    box.append(row);
  });
  updateFlipPrices();
}
function updateFlipPrices(){
  const rows=$('flipEditor').children;
  flips.forEach((flip,index)=>{
    const trades=cachedTrades(flip.id);
    for(const price of rows[index].querySelectorAll('[data-trade-side]')){
      const trade=trades.find(trade=>trade.side===price.dataset.tradeSide);
      price.textContent=trade?trade.unit.toLocaleString('en-US')+' GP':'Unavailable';
    }
  });
}
function renderTrades(){
  $('tradeStatus').textContent=market?.at?`Last checked ${new Date(market.at).toLocaleString()}`:'Tap Refresh to check for recent trades.';
  renderTradeGroup('flip',flips,'No active flips. Add an item under Flipping.');
  renderTradeGroup('holding',holdings,'No items tracked under Holdings.');
}
function renderTradeGroup(group,items,empty){
  const box=$(group+'TradeRows');box.replaceChildren();
  const names=new Map(items.map(item=>[item.id,item]));
  const reports=[...names.keys()].flatMap(id=>cachedTrades(id).map(trade=>({...trade,id})))
    .filter(trade=>trade.unit>=1000).sort((a,b)=>b.time-a.time);
  $(group+'TradeStatus').textContent=!items.length?empty:reports.length?'':'No saved trades at 1,000 GP or more per item.';
  $(group+'TradeStatus').hidden=reports.length>0;
  box.hidden=!reports.length;
  for(const report of reports){
    const row=document.createElement('li'),date=new Date(report.time*1000);
    row.className='trade-report';
    row.append(itemLabel(names.get(report.id)));
    row.insertAdjacentHTML('beforeend',`<dl class="quote-details">
      <div><dt class="muted"></dt><dd></dd></div>
      <div><dt class="muted">Reported time</dt><dd><time></time></dd></div>
    </dl>`);
    row.querySelector('dt').textContent=report.side;
    row.querySelector('dd').textContent=report.unit.toLocaleString('en-US')+' GP';
    const time=row.querySelector('time');
    time.dateTime=date.toISOString();time.textContent=tradeTimeFormat.format(date);
    box.append(row);
  }
}
function readPortfolio(items,oldBalances=[],savedInvestmentGP=0){
  if(!Array.isArray(items)||!Array.isArray(oldBalances)||!Number.isSafeInteger(savedInvestmentGP)||savedInvestmentGP<0)throw Error('Invalid backup');
  const result=[],manual=[];
  let manualInvestmentGP=0;
  for(const v of [...items,...oldBalances]){
    if(!v||typeof v.name!=='string'||!v.name.trim()||v.name.length>200||!Number.isSafeInteger(v.unit)||v.unit<0||!Number.isSafeInteger(v.quantity)||v.quantity<0||!Number.isSafeInteger(v.unit*v.quantity))throw Error('Invalid holding');
    const category=Number.isInteger(v.category)&&v.category>=0&&v.category<=OTHER_HOLDINGS?v.category:OTHER_HOLDINGS;
    if(v.name==='Investments'&&!v.id){manualInvestmentGP+=v.unit*v.quantity;continue;}
    if(v.name==='GE trading capital'&&!v.id){manual.push({name:v.name,category:TRADING_CAPITAL,unit:v.unit,quantity:v.quantity});continue;}
    const original=template.find(h=>h.name===v.name),cash=['Banked cash','Coin pouch'].includes(v.name),id=cash?995:v.id??original?.id;
    if(!Number.isSafeInteger(id)||id<=0)throw Error('Each tracked item needs a RuneScape item ID');
    const item={name:cash?'Coins':v.name,id,category:category===TRADING_CAPITAL?ownedCategory(id):category,unit:cash?1:v.unit,quantity:cash?v.unit*v.quantity:v.quantity,automatic:id!==995&&!!v.automatic};
    if(isInvested(item)&&Number.isInteger(v.ownedCategory)&&v.ownedCategory>=0&&v.ownedCategory<=OTHER_HOLDINGS&&v.ownedCategory!==INVESTMENTS&&v.ownedCategory!==TRADING_CAPITAL)item.ownedCategory=v.ownedCategory;
    if(Number.isFinite(v.tradeTime)){item.tradeTime=v.tradeTime;item.method=typeof v.method==='string'?v.method:'';}
    if(id===995){item.name='Coins';item.quantity=item.unit*item.quantity;item.unit=1;const existing=result.find(h=>h.id===995&&isInvested(h)===isInvested(item));if(existing){existing.quantity+=item.quantity;continue;}}
    else if(hasHolding(result,id,isInvested(item)))throw Error('Duplicate tracked item');
    result.push(item);
  }
  if(!Number.isSafeInteger(manualInvestmentGP)||!Number.isSafeInteger(holdingsValue(result)))throw Error('Total too large');
  return {holdings:result,balances:manual,legacyInvestmentGP:manualInvestmentGP||savedInvestmentGP};
}
function highlight(i){
  const entry=chartEntries[i],t=total();
  document.querySelectorAll('#pie .slice').forEach(slice=>slice.classList.toggle('muted',!!entry&&Number(slice.dataset.i)!==i));
  document.querySelectorAll('#legend .row').forEach(row=>row.classList.toggle('active',Number(row.dataset.i)===i));
  $('centerValue').textContent=entry?pct(entry.value,t).toFixed(1)+'%':gp(t);
  $('centerLabel').textContent=entry?entry.label:'Total wealth';
  $('centerGP').textContent=entry?gp(entry.value)+' GP':'GP';
}
function toggleSelection(i){
  selected=selected===i?-1:i;
  highlight(selected);
}
function clearSelection(){
  selected=-1;
  highlight(selected);
}
function interact(el,i){
  el.dataset.i=i;el.setAttribute('tabindex','0');el.setAttribute('role','button');
  el.addEventListener('pointermove',e=>{
    if(e.pointerType==='mouse'&&(e.movementX||e.movementY||(lastX!==null&&(lastX!==e.clientX||lastY!==e.clientY))))highlight(i);
    lastX=e.clientX;lastY=e.clientY;
  });
  el.addEventListener('pointerleave',e=>{if(e.pointerType==='mouse')highlight(selected);});
  el.addEventListener('click',()=>toggleSelection(i));
  el.addEventListener('keydown',e=>{
    if(e.key==='Enter'||e.key===' '){e.preventDefault();toggleSelection(i);}
    if(e.key==='Escape')clearSelection();
  });
  el.addEventListener('blur',()=>{if(selected<0)highlight(-1);});
}
function buildChartEntries(vs){
  const positions=holdings
    .map(item=>({label:item.name,category:item.category,value:item.unit*item.quantity}))
    .filter(item=>item.value>0)
    .sort((a,b)=>b.value-a.value);
  const owned=positions.filter(item=>item.category!==CASH&&item.category!==INVESTMENTS);
  const entries=owned.slice(0,chartHoldingLimit).map((item,i)=>({
    ...item,color:holdingColors[i]??`hsl(${i*137.508%360}, 62%, 46%)`
  }));
  for(const {category,label,color} of chartGroups){
    entries.push({label,value:vs[category],color,
      details:positions.filter(item=>item.category===category).slice(0,5)});
  }
  const other=owned.slice(chartHoldingLimit).reduce((sum,item)=>sum+item.value,0);
  entries.push({label:'Other holdings',value:other,color:'#a16207'});
  return entries.filter(entry=>entry.value>0).sort((a,b)=>b.value-a.value);
}
function render(){
  const t=total(),vs=values(),svg=$('pie'),legend=$('legend'),ns='http://www.w3.org/2000/svg';
  chartEntries=buildChartEntries(vs);
  svg.replaceChildren();legend.replaceChildren();
  let angle=-Math.PI/2;
  const point=(r,x)=>[170+r*Math.cos(x),170+r*Math.sin(x)].join(' ');
  chartEntries.forEach(({label,value,color,details},i)=>{
    const sweep=value/t*Math.PI*2,gap=Math.min(.009,sweep/4),start=angle+gap,end=angle+sweep-gap;
    const largeArc=end-start>Math.PI?1:0,percent=pct(value,t).toFixed(1)+'%';
    const slice=document.createElementNS(ns,'path');
    slice.setAttribute('d',['M',point(150,start),'A 150 150 0',largeArc,'1',point(150,end),'L',point(87,end),'A 87 87 0',largeArc,'0',point(87,start),'Z'].join(' '));
    slice.setAttribute('fill',color);
    slice.setAttribute('class','slice');
    slice.setAttribute('aria-label',[label,gp(value),'GP',percent].join(' '));
    interact(slice,i);svg.append(slice);
    angle+=sweep;

    const row=document.createElement('div');
    row.className='row';
    row.innerHTML='<span class="dot"></span><span class="legend-label"></span><span class="amount"></span><span class="pct"></span>';
    const [dot,name,amount,share]=row.children;
    dot.style.background=color;name.textContent=label;amount.textContent=gp(value);share.textContent=percent;
    if(details?.length){
      const summary=document.createElement('span');
      summary.className='legend-details muted';
      for(const item of details){
        const line=document.createElement('span'),itemName=document.createElement('span'),itemAmount=document.createElement('span');
        itemName.textContent=item.label;itemAmount.textContent=gp(item.value);
        line.append(itemName,itemAmount);summary.append(line);
      }
      row.append(summary);
    }
    interact(row,i);legend.append(row);
  });
  clearSelection();
  $('tradingCapital').textContent=gp(vs[TRADING_CAPITAL])+' GP';
  const stats=[['Total wealth',t],['Collectibles',vs[0]+vs[1]+vs[2]+vs[6]],['Cash & trading',vs[CASH]+vs[TRADING_CAPITAL]],['Investments',vs[INVESTMENTS]]];
  $('metrics').innerHTML=stats.map(([name,value])=>'<div class="metric"><small>'+name+'</small><strong>'+gp(value)+'</strong><small>'+pct(value,t).toFixed(1)+'% of wealth</small></div>').join('');
  renderHistory();
}
function editorPriceDetail(holding){
  if(holding.tradeTime)return new Date(holding.tradeTime*1000).toLocaleString()+' · '+(holding.method||'Market quote');
  return holding.automatic&&holding.unit===0?'Waiting for a Wiki trade price':'Saved estimate / manual price';
}
function updateEditorPrice(index,previousUnit,holding){
  const row=$('holdings').querySelector(`[data-holding-index="${index}"]`),unit=row?.querySelector('[data-u]');
  if(!unit||unit.valueAsNumber!==previousUnit||!row.querySelector('[data-a]')?.checked)return;
  unit.value=holding.unit;
  row.querySelector('small').textContent=editorPriceDetail(holding);
}
function renderEditor(){
  const owned=$('editor'),invested=$('investedEditor');
  owned.replaceChildren();invested?.replaceChildren();
  const legacy=$('legacyInvestmentNote');
  if(legacy){
    legacy.hidden=!legacyInvestmentGP;
    legacy.textContent=`Previous manual investment balance · ${legacyInvestmentGP.toLocaleString()} GP. This figure is for reference. Add the underlying items to count them in total wealth.`;
  }
  holdings.forEach((h,i)=>{
    const el=document.createElement('div'),heading=document.createElement('div'),name=itemLabel(h),remove=document.createElement('button');el.className='holding';heading.className='holding-heading';
    el.dataset.holdingIndex=i;
    const actions=document.createElement('div'),move=document.createElement('button'),destination=isInvested(h)?'Owned':'Invested';
    actions.className='holding-actions';
    move.type='button';move.textContent='Move to '+destination;move.setAttribute('aria-label','Move '+h.name+' to '+destination);move.onclick=()=>moveHolding(i);
    remove.type='button';remove.textContent='Remove';remove.setAttribute('aria-label','Remove '+h.name);remove.onclick=()=>removeItem(i);actions.append(move,remove);heading.append(name,actions);el.append(heading);
    el.insertAdjacentHTML('beforeend',`<div class="fields"><label>Quantity<input type="number" min="0" step="1" data-q="${i}" value="${h.quantity}"></label><label>Unit GP<input type="number" min="0" step="1" data-u="${i}" value="${h.unit}" ${h.id===995?'readonly':''}></label></div>${h.id!==995?`<label class="check"><input type="checkbox" data-a="${i}" ${h.automatic?'checked':''}>Automatic Wiki pricing</label>`:''}`);
    const detail=document.createElement('small');detail.className='muted';detail.textContent=editorPriceDetail(h);el.append(detail);
    (isInvested(h)&&invested?invested:owned).append(el);
  });
  for(const [box,label] of [[owned,'owned'],[invested,'invested']]){
    if(box&&!box.hasChildNodes()){
      const empty=document.createElement('p');empty.className='muted';empty.textContent='No '+label+' items. Use item search to add one.';box.append(empty);
    }
  }
}
function renderHistory(){const s=$('historyChart'),ns='http://www.w3.org/2000/svg';s.replaceChildren();const rows=$('historyRows');rows.replaceChildren();if(!history.length)return;const vs=history.map(x=>x.value),min=Math.min(...vs),max=Math.max(...vs),span=max-min||Math.max(max*.01,1),coords=vs.map((v,i)=>[history.length===1?160:16+i/(history.length-1)*288,140-(v-min)/span*120]);const p=document.createElementNS(ns,'polyline');p.setAttribute('points',coords.map(x=>x.join(',')).join(' '));p.setAttribute('fill','none');p.setAttribute('stroke','#16803d');p.setAttribute('stroke-width','3');s.append(p);const c=document.createElementNS(ns,'circle');c.setAttribute('cx',coords.at(-1)[0]);c.setAttribute('cy',coords.at(-1)[1]);c.setAttribute('r',4);c.setAttribute('fill','#16803d');s.append(c);history.slice(-10).reverse().forEach(h=>{const row=document.createElement('div');row.className='hist';const d=document.createElement('span'),v=document.createElement('strong');d.textContent=h.date;v.textContent=gp(h.value)+' GP';row.append(d,v);rows.append(row);});}
$('saveHoldings').onclick=()=>{try{holdings=editedHoldings();savePortfolio();status('Holdings saved locally. Automatic prices update on refresh.')}catch(e){status(e.message)}};
const backupText=()=>JSON.stringify({holdings,flips,balances,legacyInvestmentGP,history,prefs},null,2);
const backupFile=()=>new File([backupText()],'rs3-portfolio-backup.json',{type:'application/json'});
const isPublishedTracker=location.origin==='https://nwturner1.github.io'&&location.pathname.startsWith('/rs3-wealth-tracker/');
const previewFile=!isPublishedTracker&&typeof navigator.storage?.getDirectory==='function'
  ? async(create=true)=>(await navigator.storage.getDirectory()).getFileHandle('rs3-preview-backup.json',{create})
  : null;
const queueBackup=isPublishedTracker||previewFile
  ? setupBackupAutosave({serialize:()=>usingExample||$('app').hidden?null:backupText(),restore:restoreBackup,previewFile})
  : ()=>{};
function downloadBackup(file){
  const url=URL.createObjectURL(file),link=document.createElement('a');
  link.href=url;link.download=file.name;link.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
  if(usingExample)savePortfolioData();
  $('backupStatus').textContent='Download started. Move the file to OneDrive to update your shared backup.';
}
async function saveBackup(){
  const file=backupFile(),message=$('backupStatus');
  $('export').disabled=true;
  message.textContent='';
  try{
    if(previewFile||typeof window.showSaveFilePicker==='function'){
      const handle=previewFile?await previewFile():await window.showSaveFilePicker({
        id:'rs3-backup',suggestedName:file.name,types:[{description:'JSON backup',accept:{'application/json':['.json']}}]
      });
      const writable=await handle.createWritable();
      try{
        await writable.write(file);
        await writable.close();
      }catch(e){
        await writable.abort().catch(()=>{});
        throw e;
      }
      message.textContent=previewFile?'Test backup saved in this browser.':'Backup saved to your selected file.';
    }else if(typeof navigator.share==='function'&&navigator.canShare?.({files:[file]})){
      await navigator.share({files:[file]});
      message.textContent='Check OneDrive for the updated backup before switching devices.';
    }else{
      downloadBackup(file);
    }
    if(usingExample)savePortfolioData();
  }catch(e){
    if(e.name==='AbortError')message.textContent='Backup save canceled.';
    else message.textContent=previewFile?'Could not save the test backup in this browser.':'Could not save the backup here. Try Download a copy, then move it to OneDrive.';
  }finally{
    $('export').disabled=false;
  }
}
if(isPublishedTracker||previewFile){
  $('backupWrites').hidden=false;
  $('export').onclick=saveBackup;
}
if(isPublishedTracker){
  $('backupHelp').hidden=false;
  $('downloadBackup').onclick=()=>downloadBackup(backupFile());
}else{
  $('localBackupNotice').hidden=false;
  $('sharedBackupIntro').hidden=true;
  $('sharedAutosaveInfo').hidden=true;
  $('downloadBackup').hidden=true;
  if(previewFile){
    $('export').textContent='Save test backup';
    $('autoBackupHeading').textContent='Test autosave';
    $('restoreAutoBackup').textContent='Restore linked test backup';
    $('restorePreviewBackup').hidden=false;
    $('restorePreviewBackup').onclick=async()=>{
      try{
        const handle=await previewFile(false);
        restoreBackup(await (await handle.getFile()).text());
        $('backupStatus').textContent='Test backup restored.';
      }catch(error){
        $('backupStatus').textContent=error.name==='NotFoundError'?'Save a test backup first.':error.message;
      }
    };
  }else $('localBackupNotice').textContent='This browser can restore a JSON backup. Test saving requires browser storage.';
}
function replacePortfolio(x){
  const restored=readPortfolio(x.holdings,x.balances??[],x.legacyInvestmentGP??0);
  const restoredFlips=readFlips(x.flips??[]);
  if(!Number.isSafeInteger(total(restored.holdings,restoredFlips)))throw Error('Total too large');
  const restoredHistory=Array.isArray(x.history)?x.history.filter(v=>v&&/^\d{4}-\d{2}-\d{2}$/.test(v.date)&&Number.isSafeInteger(v.value)&&v.value>=0).slice(-730):[];
  holdings=restored.holdings;flips=restoredFlips;balances=restored.balances;legacyInvestmentGP=restored.legacyInvestmentGP;history=restoredHistory;removed=null;removedFlip=null;$('undoRemove').hidden=true;
}
function saveReplacement(message){
  savePortfolioData();save('rs3-flips',flips);save('rs3-history',history);
  openPortfolio();searchItems('holdings');searchItems('flipping');status(message);
}
function restoreBackup(text){
  replacePortfolio(JSON.parse(text));
  saveReplacement('Portfolio imported · saved locally');
}
async function loadExample(){
  try{
    const response=await fetch('./example-portfolio.json');
    if(!response.ok)throw Error('Example portfolio unavailable');
    replacePortfolio(await response.json());
  }catch{
    openPortfolio();
    status('Example portfolio unavailable · you can restore a backup under History');
    return;
  }
  $('exampleNotice').hidden=false;
  openPortfolio();
}
async function restore(e){
  try{
    const file=e.target.files[0];
    if(file)restoreBackup(await file.text());
  }catch(e){status(e.message);}finally{e.target.value='';}
}
$('import').onchange=restore;
$('clearPortfolio').onclick=()=>{
  const backupWarning=isPublishedTracker?' A linked autosave backup may also be updated.'
    : $('stopAutoBackup').hidden?'':' The test backup may also be updated.';
  if((!usingExample||!$('stopAutoBackup').hidden)&&!confirm('Clear all holdings, active flips, balances, and wealth history?'+backupWarning))return;
  replacePortfolio({holdings:[]});
  saveReplacement('Portfolio cleared · add items under Holdings or Flipping');
};
$('itemSearch').oninput=()=>searchItems('holdings');$('itemSearchForm').onsubmit=e=>{e.preventDefault();searchItems('holdings');};
$('holdingDestination')?.addEventListener('change',()=>searchItems('holdings'));
$('flipSearch').oninput=()=>searchItems('flipping');$('flipSearchForm').onsubmit=e=>{e.preventDefault();searchItems('flipping');};
$('saveFlips').onclick=()=>{
  try{saveFlips(editedFlips());status('Active flips saved locally');}catch(e){status(e.message);}
};
$('undoFlipRemove').onclick=()=>{
  if(!removedFlip)return;
  try{
    const {item,index}=removedFlip;
    if(flips.some(flip=>flip.id===item.id))throw Error('This item is already tracked under Flipping');
    const positions=editedFlips();positions.splice(index,0,item);
    saveFlips(positions);removedFlip=null;
    renderFlips();searchItems('flipping');status(item.name+' restored to active flips');
  }catch(e){status(e.message);}
};
$('undoRemove').onclick=()=>{
  try{if(!removed)return;if(hasHolding(holdings,removed.item.id,isInvested(removed.item)))throw Error('This item is already tracked in that section');holdings=editedHoldings();if(!Number.isSafeInteger(total()+removed.item.unit*removed.item.quantity))throw Error('Total too large');holdings.splice(removed.index,0,removed.item);savePortfolio();renderEditor();searchItems('holdings');removed=null;$('undoRemove').hidden=true;status('Item restored');}catch(e){status(e.message);}
};
const tabs=document.querySelectorAll('#app button[data-page]');
const pages=[...document.querySelectorAll('#app .page')];
const isTradingPage=page=>page==='flipping'||page==='trades';
let tradingPage=sessionStorage.getItem('rs3-trading-page')==='trades'?'trades':'flipping';
function showPage(page){
  const trading=isTradingPage(page);
  if(trading)tradingPage=page;
  $('trading').hidden=!trading;
  for(const button of tabs){
    const active=button.dataset.page===page||(trading&&button.dataset.page==='trading');
    button.classList.toggle('selected',active);
    if(button.hasAttribute('aria-pressed'))button.setAttribute('aria-pressed',String(active));
    else if(active)button.setAttribute('aria-current','page');
    else button.removeAttribute('aria-current');
  }
  pages.forEach(section=>section.hidden=section.id!==page);
}
const savedPage=sessionStorage.getItem('rs3-current-page');
showPage(pages.some(section=>section.id===savedPage)?savedPage:'dashboard');
tabs.forEach(tab=>tab.onclick=()=>{
  const page=tab.dataset.page==='trading'?tradingPage:tab.dataset.page;
  showPage(page);
  sessionStorage.setItem('rs3-current-page',page);
  if(isTradingPage(page))sessionStorage.setItem('rs3-trading-page',page);
  if(page==='holdings')renderEditor();
  window.scrollTo(0,0);
});
$('refresh').onclick=refresh;
const chartLimitInput=$('chartHoldingLimit');
chartLimitInput.value=chartHoldingLimit;
chartLimitInput.onchange=()=>{
  const limit=chartLimitInput.valueAsNumber;
  if(!Number.isSafeInteger(limit)||limit<0){chartLimitInput.value=chartHoldingLimit;return;}
  chartHoldingLimit=limit;
  save('rs3-chart-holding-limit',limit);
  render();
};
$('pie').addEventListener('pointerleave',e=>{if(e.pointerType==='mouse')highlight(selected);});
$('pie').addEventListener('pointermove',e=>{if(!e.target.classList.contains('slice')&&e.pointerType==='mouse')highlight(selected);});
$('pie').addEventListener('click',e=>{if(!e.target.classList.contains('slice'))clearSelection();});
if('serviceWorker'in navigator)navigator.serviceWorker.register('./sw.js').catch(e=>status('Offline setup failed: '+e.message));
if(usingExample)loadExample();
else{
  const restored=readPortfolio(holdings,balances,legacyInvestmentGP);
  holdings=restored.holdings;balances=restored.balances;legacyInvestmentGP=restored.legacyInvestmentGP;
  if(!Number.isSafeInteger(total()))market=null;
  savePortfolioData();openPortfolio();
}
setInterval(()=>{if(!$('app').hidden)refresh()},300000);
