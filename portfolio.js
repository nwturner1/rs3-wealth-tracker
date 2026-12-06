const TRADING_CAPITAL=5,OTHER_HOLDINGS=7;
export const INVESTMENTS=4;
const games={
  rs3:{id:'rs3',name:'RuneScape 3',tag:'RS3',market:'rs',iconMarket:'rs',wiki:'runescape.wiki'},
  osrs:{id:'osrs',name:'Old School RuneScape',tag:'OSRS',market:'osrs',iconMarket:'oldschool',wiki:'oldschool.runescape.wiki'}
};
export const trackerGame=id=>id==='osrs'?games.osrs:games.rs3;
const MAX_QUOTE_AGE=7*86400;
const holdingColors=['#16803d','#ef4444','#8b5cf6','#be185d','#0f766e'];
const chartGroups=[
  {group:'cash',label:'Cash and spirit shards',color:'#d9aa20'},
  {group:'investments',label:'Investments',color:'#0891b2'},
  {group:'trading',label:'GE trading capital',color:'#2563eb'}
];

const template=[
  {"id":1044,"name":"Green partyhat","category":0},
  {"id":1057,"name":"Red Hallowe'en mask","category":1},
  {"id":1050,"name":"Santa hat","category":2},
  {"id":995,"name":"Coins","category":3},
  {"id":12183,"name":"Spirit shards","category":3},
  {"id":19311,"name":"Third age druidic cloak","category":6},
  {"id":10348,"name":"Third age platebody","category":6},
  {"id":10346,"name":"Third age platelegs","category":6},
  {"id":10338,"name":"Third age robe top","category":6},
  {"id":10340,"name":"Third age robe","category":6},
  {"id":10344,"name":"Third age amulet","category":6},
  {"id":10352,"name":"Third age kiteshield","category":6}
];

export const isInvested=holding=>holding.category===INVESTMENTS;
export const hasHolding=(items,id,invested)=>items.some(item=>item.id===id&&isInvested(item)===invested);
export function ownedCategory(id,game='rs3'){
  if(id===995)return 3;
  return game==='rs3'?(template.find(item=>item.id===id)?.category??OTHER_HOLDINGS):OTHER_HOLDINGS;
}
export const holdingsValue=items=>items.reduce((sum,item)=>sum+item.unit*item.quantity,0);

function holdingGroup(item,game){
  if(isInvested(item))return 'investments';
  if(item.id===995||(game==='rs3'&&item.id===12183))return 'cash';
  return 'owned';
}
export function portfolioValues(holdings,trading,game='rs3'){
  const values={owned:0,cash:0,investments:0,trading};
  for(const item of holdings)values[holdingGroup(item,game)]+=item.unit*item.quantity;
  return {...values,total:values.owned+values.cash+values.investments+values.trading};
}

function validTrade(unit,time,now){
  return Number.isSafeInteger(unit)&&unit>0&&Number.isSafeInteger(time)&&time>0&&time<=now+300;
}
const tradeSides=[['Instant buy','high','highTime'],['Instant sell','low','lowTime']];
export function reportedTrades(raw,now){
  const trades=[];
  for(const [side,priceKey,timeKey] of tradeSides){
    const unit=raw?.[priceKey],time=raw?.[timeKey];
    if(validTrade(unit,time,now))trades.push({unit,time,side});
  }
  return trades.sort((a,b)=>b.time-a.time);
}
export function cachedTrades(id,quotes){
  if(quotes?.itemTrades)return quotes.itemTrades[id]??[];
  const trades=quotes?.trades?.filter(trade=>trade.id===id)??[];
  const latest=quotes?.latestTrades?.[id];
  return trades.length?trades.sort((a,b)=>b.time-a.time):latest?[latest]:[];
}
export function tradingCapital(positions,quotes){
  return positions.reduce((sum,item)=>sum+(cachedTrades(item.id,quotes)[0]?.unit??0)*item.quantity,0);
}
export function priceFromTrade(trade){
  return trade?{unit:trade.unit,time:trade.time,method:'Latest '+trade.side.toLowerCase()}:null;
}

export function holdingPriceUpdates(holdings,itemTrades,now){
  const updates=[];
  for(const [index,item] of holdings.entries()){
    const trade=itemTrades[item.id]?.[0];
    if(item.automatic&&item.id!==995&&trade&&(item.unit===0||trade.time>=now-MAX_QUOTE_AGE)&&
       Number.isSafeInteger(trade.unit*item.quantity))updates[index]=priceFromTrade(trade);
  }
  return updates;
}
export function marketQuoteCounts(holdings,flips,market){
  const tracked=new Set([...holdings,...flips].map(item=>item.id));
  const freshSince=market?.at/1000-MAX_QUOTE_AGE;
  const quoted=[...tracked].filter(id=>{
    const trade=cachedTrades(id,market)[0]??market?.prices?.[id];
    return id!==995&&trade?.time>=freshSince;
  }).length;
  return {quoted,tracked:tracked.size};
}
export function recentTrades(ids,market){
  return [...ids].flatMap(id=>cachedTrades(id,market).map(trade=>({...trade,id})))
    .filter(trade=>trade.unit>=1000).sort((a,b)=>b.time-a.time);
}

export function buildChartEntries(holdings,values,limit,game='rs3'){
  const positions=holdings
    .map(item=>({label:item.name,group:holdingGroup(item,game),value:item.unit*item.quantity}))
    .filter(item=>item.value>0)
    .sort((a,b)=>b.value-a.value);
  const owned=positions.filter(item=>item.group==='owned');
  const entries=owned.slice(0,limit).map((item,i)=>({
    ...item,color:holdingColors[i]??`hsl(${i*137.508%360}, 62%, 46%)`
  }));
  for(const {group,label,color} of chartGroups){
    entries.push({label:group==='cash'&&game==='osrs'?'Cash':label,value:values[group],color,
      details:positions.filter(item=>item.group===group).slice(0,limit)});
  }
  const other=owned.slice(limit).reduce((sum,item)=>sum+item.value,0);
  entries.push({label:'Other holdings',value:other,color:'#a16207'});
  return entries.filter(entry=>entry.value>0).sort((a,b)=>b.value-a.value);
}

export function readPortfolio(items,oldBalances=[],savedInvestmentGP=0,game='rs3'){
  if(!Array.isArray(items)||!Array.isArray(oldBalances)||!Number.isSafeInteger(savedInvestmentGP)||savedInvestmentGP<0)throw Error('Invalid backup');
  const result=[],manual=[];
  let manualInvestmentGP=0;
  for(const v of [...items,...oldBalances]){
    if(!v||typeof v.name!=='string'||!v.name.trim()||v.name.length>200||!Number.isSafeInteger(v.unit)||v.unit<0||!Number.isSafeInteger(v.quantity)||v.quantity<0||!Number.isSafeInteger(v.unit*v.quantity))throw Error('Invalid holding');
    const category=Number.isInteger(v.category)&&v.category>=0&&v.category<=OTHER_HOLDINGS?v.category:OTHER_HOLDINGS;
    if(v.name==='Investments'&&!v.id){manualInvestmentGP+=v.unit*v.quantity;continue;}
    if(v.name==='GE trading capital'&&!v.id){manual.push({name:v.name,category:TRADING_CAPITAL,unit:v.unit,quantity:v.quantity});continue;}
    const original=game==='rs3'?template.find(h=>h.name===v.name):null;
    const cash=['Banked cash','Coin pouch'].includes(v.name),id=cash?995:v.id??original?.id;
    if(!Number.isSafeInteger(id)||id<=0)throw Error('Each tracked item needs a RuneScape item ID');
    const item={name:cash?'Coins':v.name,id,category:category===TRADING_CAPITAL?ownedCategory(id,game):category,unit:cash?1:v.unit,quantity:cash?v.unit*v.quantity:v.quantity,automatic:id!==995&&!!v.automatic};
    if(v.cost!=null){if(!Number.isSafeInteger(v.cost)||v.cost<0)throw Error('Invalid cost basis');item.cost=v.cost;}
    if(isInvested(item)&&Number.isInteger(v.ownedCategory)&&v.ownedCategory>=0&&v.ownedCategory<=OTHER_HOLDINGS&&v.ownedCategory!==INVESTMENTS&&v.ownedCategory!==TRADING_CAPITAL)item.ownedCategory=v.ownedCategory;
    if(Number.isFinite(v.tradeTime)){item.tradeTime=v.tradeTime;item.method=typeof v.method==='string'?v.method:'';}
    if(id===995){item.name='Coins';item.quantity=item.unit*item.quantity;item.unit=1;const existing=result.find(h=>h.id===995&&isInvested(h)===isInvested(item));if(existing){existing.quantity+=item.quantity;continue;}}
    else if(hasHolding(result,id,isInvested(item)))throw Error('Duplicate tracked item');
    result.push(item);
  }
  if(!Number.isSafeInteger(manualInvestmentGP)||!Number.isSafeInteger(holdingsValue(result)))throw Error('Total too large');
  return {holdings:result,balances:manual,legacyInvestmentGP:manualInvestmentGP||savedInvestmentGP};
}

export function readFlips(items){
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

export function saleValues(sale){
  const proceeds=sale.price*sale.quantity,cost=sale.cost==null?null:sale.cost*sale.quantity;
  const profit=cost===null?null:proceeds-cost;
  return {proceeds,cost,profit,roi:cost>0?profit/cost*100:null};
}

export function salesSummary(sales){
  let proceeds=0,cost=0,profit=0,known=0;
  for(const sale of sales){
    const values=saleValues(sale);
    proceeds+=values.proceeds;
    if(values.cost!==null){cost+=values.cost;profit+=values.profit;known++;}
  }
  return {proceeds,profit:known?profit:null,roi:cost>0?profit/cost*100:null};
}

export function readSales(sales){
  if(!Array.isArray(sales))throw Error('Invalid sales history');
  const ids=new Set();
  return sales.map(sale=>{
    if(!sale||typeof sale.saleId!=='string'||!sale.saleId||sale.saleId.length>128||ids.has(sale.saleId)||
       typeof sale.date!=='string'||!Number.isFinite(Date.parse(sale.date))||
       typeof sale.name!=='string'||!sale.name.trim()||sale.name.length>200||
       !Number.isSafeInteger(sale.id)||sale.id<=0||sale.id===995||
       !Number.isInteger(sale.category)||sale.category<0||sale.category>OTHER_HOLDINGS||
       !Number.isSafeInteger(sale.quantity)||sale.quantity<=0||
       !Number.isSafeInteger(sale.price)||sale.price<0||!Number.isSafeInteger(sale.price*sale.quantity)||
       (sale.cost!=null&&(!Number.isSafeInteger(sale.cost)||sale.cost<0||!Number.isSafeInteger(sale.cost*sale.quantity))))throw Error('Invalid sale');
    ids.add(sale.saleId);
    const {saleId,date,id,name,category,quantity,price,cost=null}=sale;
    return {saleId,date,id,name,category,quantity,price,cost};
  });
}
