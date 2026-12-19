/** NQA Nursing Quality Assurance — Google Apps Script backend.
 * Database: the user-provided Google spreadsheet; one normalized row per monthly value.
 */
const NQA = {
  timezone: 'Asia/Bangkok',
  defaultYear: 2570,
  groupId: 'nursing_group',
  ipdIds: ['ipd_pediatrics','ipd_med_female','ipd_med_male','ipd_parichat','ipd_monk','ipd_stroke','ipd_puangchompoo','ipd_obgyn','ipd_surgery','ipd_orthopedics','ipd_rakjai','ipd_chemotherapy'],
  sheets: {
    Config: ['key','value'],
    Departments: ['departmentId','name','type','active','sourceSheet'],
    Indicators: ['indicatorId','sourceNumber','dimension','name','target','cadence','applicableUnitCount','sourceUnitList','sourceNote','groupApplicable','resultType','multiplier','numeratorDefinition','denominatorDefinition','aggregationRule','mappingStatus','mappingConfidence','formulaSourceSheet','formulaSourceName','formulaCandidateName','active'],
    IndicatorDepartments: ['indicatorId','departmentId','departmentName','sourceSheet','active','isIpd'],
    AggregationRules: ['indicatorId','rule','mappingStatus','source'],
    MonthlyValues: ['recordKey','fiscalYear','monthKey','monthIndex','departmentId','indicatorId','numerator','denominator','calculatedValue','note','updatedBy','updatedAt'],
    AuditLog: ['eventId','timestamp','actor','departmentId','fiscalYear','monthKey','indicatorId','action','oldValue','newValue']
  }
};

function doGet() {
  return HtmlService.createHtmlOutputFromFile('Index').setTitle('NQA | Nursing Quality Assurance').setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

/** Form-post bridge for the GitHub Pages frontend (avoids browser CORS preflight). */
function doPost(e) {
  let request={};
  try {
    request=JSON.parse((e&&e.parameter&&e.parameter.payload)||(e&&e.postData&&e.postData.contents)||'{}');
    return postMessageResult_({nonce:request.nonce,result:dispatchApi_(request.action,request.args||[])});
  } catch(err) { return postMessageResult_({nonce:request.nonce,error:String(err&&err.message||err)}); }
}
function dispatchApi_(action,args) {
  const fn={login,logout,getBootstrap,getIndicators,updateIndicator,getMonthlyEntries,saveMonthlyEntries,getReport,exportReport}[action];
  if(!fn)throw new Error('ไม่รองรับคำสั่งนี้');
  return fn.apply(null,args);
}
function postMessageResult_(message) {
  const safeJson=JSON.stringify(message).replace(/</g,'\\u003c');
  return HtmlService.createHtmlOutput('<!doctype html><meta charset="utf-8"><script>window.top.postMessage('+safeJson+',"*");</script>').setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

/** Run once from Apps Script to create/seed the database tabs. Safe to rerun. */
function setupNQADatabase() {
  const ss = SpreadsheetApp.openById(spreadsheetId_());
  Object.keys(NQA.sheets).forEach(name => {
    let sh = ss.getSheetByName(name);
    if (!sh) sh = ss.insertSheet(name);
    const headers = NQA.sheets[name];
    if (sh.getLastRow() === 0) sh.getRange(1,1,1,headers.length).setValues([headers]);
    else {
      const existing = sh.getRange(1,1,1,Math.max(headers.length, sh.getLastColumn())).getDisplayValues()[0];
      if (headers.some((h,i) => existing[i] !== h)) throw new Error('โครงสร้างชีต ' + name + ' ไม่ตรงกับระบบ กรุณาตรวจสอบก่อนตั้งค่า');
    }
    sh.setFrozenRows(1); sh.getRange(1,1,1,headers.length).setFontWeight('bold').setBackground('#e8f1fb');
  });
  const catalog = buildCatalogFromSource_(ss);
  const p = PropertiesService.getScriptProperties();
  if (!p.getProperty('NQA_PIN_HASH')) throw new Error('กรุณากำหนด NQA_PIN_HASH ใน Script Properties ก่อนเริ่มใช้งาน');
  const ss2 = SpreadsheetApp.openById(spreadsheetId_());
  seedSheet_(ss2.getSheetByName('Departments'), catalog.departments.map(d => [d.id,d.name,d.type,true,d.source]).concat([[NQA.groupId,'กลุ่มการพยาบาล','GROUP',true,'กลุ่มการ']]));
  seedSheet_(ss2.getSheetByName('Indicators'), catalog.indicators.map(i => [i.indicatorId,i.sourceNumber,i.dimension,i.name,i.target,i.cadence,i.applicableUnitCount,i.sourceUnitList,i.sourceNote,i.groupApplicable,i.resultType,i.multiplier,i.numeratorDefinition,i.denominatorDefinition,i.aggregationRule,i.mappingStatus,i.mappingConfidence,i.formulaSourceSheet,i.formulaSourceName,i.formulaCandidateName,i.active]));
  seedSheet_(ss2.getSheetByName('IndicatorDepartments'), catalog.indicatorDepartments.map(x => [x.indicatorId,x.departmentId,x.departmentName,x.sourceSheet,x.active,x.isIpd]));
  seedSheet_(ss2.getSheetByName('AggregationRules'), catalog.indicators.map(i => [i.indicatorId,i.aggregationRule,i.mappingStatus,i.formulaSourceSheet]));
  const cfg = ss2.getSheetByName('Config');
  if (cfg.getLastRow() < 2) cfg.getRange(2,1,4,2).setValues([['schemaVersion','1.0'],['hospital','โรงพยาบาลสมเด็จพระยุพราชสว่างแดนดิน'],['timezone',NQA.timezone],['defaultFiscalYear',NQA.defaultYear]]);
  [ss2.getSheetByName('MonthlyValues'),ss2.getSheetByName('AuditLog')].forEach(s => s.setFrozenRows(1));
  return {ok:true,departments:catalog.departments.length+1,indicators:catalog.indicators.length,mappings:catalog.indicatorDepartments.length,spreadsheet:ss2.getUrl()};
}

function buildCatalogFromSource_(ss) {
  const departments=[
    {id:'ipd_pediatrics',name:'กุมารเวชกรรม',type:'IPD',source:'กุมารฯ'}, {id:'ipd_med_female',name:'อายุรกรรมหญิง',type:'IPD',source:'อญ'},
    {id:'ipd_med_male',name:'อายุรกรรมชาย',type:'IPD',source:'อช.'}, {id:'ipd_parichat',name:'พิเศษปาริฉัตร',type:'IPD',source:'ปาริฉัตร'},
    {id:'ipd_monk',name:'หอสงฆ์อาพาธ',type:'IPD',source:'สงฆ์อาพาธ'}, {id:'ipd_stroke',name:'Stroke unit',type:'IPD',source:'Stroke'},
    {id:'ipd_puangchompoo',name:'พิเศษพวงชมพู',type:'IPD',source:'พวงชมพู'}, {id:'ipd_obgyn',name:'สูติ-นรีเวช',type:'IPD',source:'สูติ-นรีเวช'},
    {id:'ipd_surgery',name:'ศัลยกรรมทั่วไป',type:'IPD',source:'ศัลยกรรม'}, {id:'ipd_orthopedics',name:'ออร์โธปิดิกส์',type:'IPD',source:'Ortho'},
    {id:'ipd_rakjai',name:'รักษ์ใจปันสุข',type:'IPD',source:'รักษ์ใจ'}, {id:'ipd_chemotherapy',name:'เคมีบำบัด',type:'IPD',source:'เคมีบำบัด'},
    {id:'unit_ic',name:'IC',type:'OTHER',source:'IC'}, {id:'unit_icu',name:'ICU',type:'OTHER',source:'ICU'}, {id:'unit_nicu',name:'NICU',type:'OTHER',source:'NICU'},
    {id:'unit_er',name:'ER',type:'OTHER',source:'ER'}, {id:'unit_opd',name:'OPD',type:'OTHER',source:'OPD'}, {id:'unit_anesthesia',name:'Anes',type:'OTHER',source:'Anes'},
    {id:'unit_or',name:'OR',type:'OTHER',source:'OR'}, {id:'unit_lr',name:'LR',type:'OTHER',source:'LR'}, {id:'unit_anc',name:'ANC',type:'OTHER',source:'ANC'},
    {id:'unit_capd',name:'CAPD',type:'OTHER',source:'CAPD'}, {id:'unit_hd',name:'HD',type:'OTHER',source:'HD'}, {id:'unit_endoscopy',name:'ส่องกล้อง',type:'OTHER',source:'ส่องกล้อง'}
  ];
  const sourceToDept={}; departments.forEach(d=>sourceToDept[d.source.trim()]=d);
  const summary=ss.getSheetByName('สรุปตัวชี้วัดรวม'); if(!summary)throw new Error('ไม่พบชีตต้นทาง “สรุปตัวชี้วัดรวม” ในไฟล์ฐานข้อมูล');
  const grid=summary.getDataRange().getValues(), headers=grid[3]||[], sheets={};
  ss.getSheets().forEach(sh=>{if(sh.getName()==='สรุปตัวชี้วัดรวม')return; sheets[sh.getName()]=parseSourceIndicators_(sh.getDataRange().getValues(),sh.getName());});
  const indicators=[], indicatorDepartments=[];
  for(let r=4;r<grid.length;r++){
    const row=grid[r], num=Number(row[0]); if(!Number.isInteger(num)||num<1||!row[2])continue;
    const applicable=[];
    for(let c=9;c<Math.min(34,row.length);c++)if(row[c]==='✓'){const d=sourceToDept[String(headers[c]||'').trim()];if(d)applicable.push(d);}
    const groupApplicable=row[8]==='✓', search=[]; if(groupApplicable)search.push('กลุ่มการ');
    applicable.forEach(d=>search.push(d.source)); if(applicable.some(d=>d.type==='IPD'))search.push('IPDรวมทุกตึก');
    const wanted=normalizeName_(row[2]); let best=null;
    Array.from(new Set(search)).forEach(sheetName=>(sheets[sheetName]||[]).forEach(x=>{if(normalizeName_(x.name)===wanted)best=x;}));
    const name=String(row[2]), looksCount=name.startsWith('จำนวน'), percent=/ร้อยละ|อัตรา|ผลิตภาพ/.test(name);
    let type, multiplier, aggregation, status, numerator='', denominator='';
    if(best&&best.numerator&&best.denominator){type=percent?'PERCENT':'RATIO';multiplier=percent?100:1;aggregation=percent?'WEIGHTED_RATE':'WEIGHTED_AVERAGE';status='VERIFIED';numerator=best.numerator;denominator=best.denominator;}
    else if(looksCount){type='COUNT';multiplier=1;aggregation='SUM';status='DIRECT_COUNT';numerator=best&&best.numerator||name;}
    else {type=percent?'PERCENT':'DIRECT';multiplier=percent?100:1;aggregation='REVIEW_REQUIRED';status='REVIEW_FORMULA';numerator='รอผู้รับผิดชอบยืนยันตัวตั้งจากนิยามต้นฉบับ';denominator=percent?'รอผู้รับผิดชอบยืนยันตัวหารจากนิยามต้นฉบับ':'';}
    const id='NQA-'+String(num).padStart(3,'0');
    indicators.push({indicatorId:id,sourceNumber:num,dimension:row[1],name,target:row[3],cadence:row[4],applicableUnitCount:row[5],sourceUnitList:row[6],sourceNote:row[7],groupApplicable,resultType:type,multiplier,numeratorDefinition:numerator||'รอระบุตัวตั้งจากนิยามต้นฉบับ',denominatorDefinition:denominator,aggregationRule:aggregation,mappingStatus:status,mappingConfidence:best?1:0,formulaSourceSheet:best?best.sheet:'',formulaSourceName:best?best.name:'',formulaCandidateName:best?best.name:'',active:true});
    applicable.forEach(d=>indicatorDepartments.push({indicatorId:id,departmentId:d.id,departmentName:d.name,sourceSheet:d.source,active:true,isIpd:d.type==='IPD'}));
  }
  if(!indicators.length)throw new Error('อ่านตัวชี้วัดจากชีตสรุปไม่สำเร็จ กรุณาตรวจตำแหน่งข้อมูลในไฟล์ต้นฉบับ');
  return {departments,indicators,indicatorDepartments};
}
function parseSourceIndicators_(grid,sheetName){const out=[];for(let r=0;r<grid.length;r++){const row=grid[r];if(typeof row[0]!=='string'||!row[0].includes('ตัวชี้วัดที่')||row[2]!=='นิยาม')continue;const next=grid[r+1]||[],next2=grid[r+2]||[];out.push({sheet:sheetName,name:String(row[3]||''),numerator:next[2]==='ตัวตั้ง'?next[3]:'',denominator:next2[2]==='ตัวหาร'?next2[3]:'',target:row[4]});}return out;}
function normalizeName_(v){return String(v||'').toLowerCase().replace(/[\s\u200b.,()\-_/\\:;]+/g,'');}

function seedSheet_(sheet, rows) {
  if (sheet.getLastRow() > 1 || !rows.length) return;
  sheet.getRange(2,1,rows.length,rows[0].length).setValues(rows);
  sheet.getDataRange().setWrap(true);
}

function login(departmentId, pin) {
  ensureDatabase_();
  if (!departmentId || sha256_(String(pin || '')) !== PropertiesService.getScriptProperties().getProperty('NQA_PIN_HASH')) throw new Error('รหัสผ่านไม่ถูกต้อง');
  const dep = readObjects_('Departments').find(d => d.departmentId === departmentId && String(d.active) !== 'false');
  if (!dep) throw new Error('ไม่พบหน่วยงานหรือหน่วยงานถูกปิดใช้งาน');
  const token = Utilities.getUuid() + Utilities.getUuid();
  CacheService.getScriptCache().put('session:' + token, JSON.stringify({departmentId:dep.departmentId,type:dep.type,name:dep.name}), 21600);
  return {token,departmentId:dep.departmentId,name:dep.name,type:dep.type,role:dep.type === 'GROUP' ? 'group' : 'unit'};
}
function logout(token) { if (token) CacheService.getScriptCache().remove('session:' + token); return true; }

function getBootstrap(token) {
  const u = auth_(token); ensureDatabase_();
  return {user:u,departments:readObjects_('Departments').filter(d=>String(d.active)!=='false'),years:[2570,2569,2568,2567],indicators:getIndicatorList_(u),months:monthList_(2570)};
}

function getIndicators(token) { return getIndicatorList_(auth_(token)); }
function updateIndicator(token, indicatorId, patch) {
  const user=auth_(token); if(user.type!=='GROUP')throw new Error('เฉพาะกลุ่มการพยาบาลที่จัดการนิยามกลางได้');
  const allowed=['target','cadence','numeratorDefinition','denominatorDefinition','mappingStatus','aggregationRule','active'];
  const sh=SpreadsheetApp.openById(spreadsheetId_()).getSheetByName('Indicators'), values=sh.getDataRange().getValues(), headers=values[0], idCol=headers.indexOf('indicatorId');
  const row=values.findIndex((r,i)=>i>0&&r[idCol]===indicatorId); if(row<1)throw new Error('ไม่พบตัวชี้วัด');
  allowed.forEach(k=>{if(Object.prototype.hasOwnProperty.call(patch,k)){const c=headers.indexOf(k);if(c>=0)sh.getRange(row+1,c+1).setValue(patch[k]);}});
  return {ok:true};
}
function getIndicatorList_(user) {
  const inds = readObjects_('Indicators').filter(i=>String(i.active)!=='false');
  const links = readObjects_('IndicatorDepartments');
  if (user.type === 'GROUP') return inds.filter(i => String(i.groupApplicable) === 'true' || String(i.groupApplicable) === 'TRUE');
  const ids = new Set(links.filter(x=>x.departmentId===user.departmentId && String(x.active)!=='false').map(x=>x.indicatorId));
  return inds.filter(i=>ids.has(i.indicatorId));
}

function getMonthlyEntries(token, fiscalYear, monthIndex, departmentId) {
  const user=auth_(token), year=validYear_(fiscalYear), month=validMonth_(monthIndex);
  const depId=authorizedDepartment_(user,departmentId);
  const inds=readObjects_('Indicators'), links=readObjects_('IndicatorDepartments');
  let applicable;
  if (depId===NQA.groupId) applicable=inds.filter(i=>String(i.groupApplicable)==='true'||String(i.groupApplicable)==='TRUE');
  else { const ids=new Set(links.filter(x=>x.departmentId===depId&&String(x.active)!=='false').map(x=>x.indicatorId)); applicable=inds.filter(i=>ids.has(i.indicatorId)); }
  const values=indexValues_(year,month,depId), allLinks=readObjects_('IndicatorDepartments');
  const monthKey=monthList_(year)[month].key;
  const monthValues=readObjects_('MonthlyValues').filter(x=>Number(x.fiscalYear)===year&&x.monthKey===monthKey);
  return applicable.filter(i=>String(i.active)!=='false').map(i=>{
    const v=values[i.indicatorId]||{};
    let record={indicatorId:i.indicatorId,sourceNumber:i.sourceNumber,name:i.name,dimension:i.dimension,target:i.target,cadence:i.cadence,resultType:i.resultType,multiplier:Number(i.multiplier)||1,numeratorDefinition:i.numeratorDefinition,denominatorDefinition:i.denominatorDefinition,mappingStatus:i.mappingStatus,aggregationRule:i.aggregationRule,numerator:v.numerator??'',denominator:v.denominator??'',calculatedValue:v.calculatedValue??'',note:v.note||'',updatedAt:v.updatedAt||'',isAutoDerived:false,sourceCoverage:''};
    if(depId===NQA.groupId && i.mappingStatus==='VERIFIED' && i.resultType!=='DIRECT') {
      const links=allLinks.filter(x=>x.indicatorId===i.indicatorId&&String(x.active)!=='false');
      if(links.length) {
        const sourceIds=new Set(links.map(x=>x.departmentId)), sourceRows=monthValues.filter(x=>x.indicatorId===i.indicatorId&&sourceIds.has(x.departmentId));
        if(sourceRows.length) {
          const numerator=sourceRows.reduce((a,x)=>a+Number(x.numerator||0),0), denominator=sourceRows.reduce((a,x)=>a+Number(x.denominator||0),0);
          record.numerator=numerator; record.denominator=i.resultType==='COUNT'?'':denominator;
          record.calculatedValue=i.resultType==='COUNT'?numerator:(denominator?numerator/denominator*(Number(i.multiplier)||1):'');
          record.isAutoDerived=true; record.sourceCoverage=`${sourceRows.length}/${links.length}`; record.note=`ระบบคำนวณจาก ${sourceRows.length} จาก ${links.length} หน่วยงาน`;
        }
      }
    }
    return record;
  });
}

function saveMonthlyEntries(token, payload) {
  const user=auth_(token); ensureDatabase_();
  const year=validYear_(payload.fiscalYear), month=validMonth_(payload.monthIndex), depId=authorizedDepartment_(user,payload.departmentId);
  if (!Array.isArray(payload.entries)) throw new Error('รูปแบบข้อมูลไม่ถูกต้อง');
  const allowed=new Map(getMonthlyEntries(token,year,month,depId).map(i=>[i.indicatorId,i]));
  const lock=LockService.getScriptLock(); lock.waitLock(20000);
  try {
    const ss=SpreadsheetApp.openById(spreadsheetId_()), sh=ss.getSheetByName('MonthlyValues'), rows=sh.getDataRange().getValues(), keyToRow=new Map();
    for(let r=1;r<rows.length;r++) keyToRow.set(String(rows[r][0]),r+1);
    const writes=[], audits=[];
    payload.entries.forEach(e=>{
      const ind=allowed.get(e.indicatorId); if(!ind) throw new Error('ไม่มีสิทธิ์บันทึก '+e.indicatorId);
      if(depId===NQA.groupId && ind.isAutoDerived) throw new Error(ind.indicatorId+' ระบบคำนวณจากข้อมูลหน่วยงานต้นทาง ไม่ต้องบันทึกซ้ำ');
      const num=parseOptionalNumber_(e.numerator,'ตัวตั้ง'), den=parseOptionalNumber_(e.denominator,'ตัวหาร');
      const isCount=ind.resultType==='COUNT', hasAny=num!==''||den!==''||String(e.note||'').trim()!=='';
      if (!hasAny) return;
      if (num==='' || (!isCount && den==='')) throw new Error(ind.indicatorId+' กรุณากรอก'+(num===''?'ตัวตั้ง':'ตัวหาร'));
      if (!isCount && Number(den)===0) throw new Error(ind.indicatorId+' ตัวหารต้องมากกว่า 0');
      const calc=isCount?Number(num):(Number(num)/Number(den))*(Number(ind.multiplier)||1);
      const monthKey=monthList_(year)[month].key, key=[year,monthKey,depId,ind.indicatorId].join('|'), rowNo=keyToRow.get(key);
      const old=rowNo?rows[rowNo-1].slice(5,10):[];
      const updatedAt=new Date();
      const row=[key,year,monthKey,month,depId,ind.indicatorId,num,den,calc,String(e.note||''),user.name,updatedAt];
      if(rowNo) writes.push({rowNo,row}); else writes.push({rowNo:0,row});
      audits.push([Utilities.getUuid(),updatedAt,user.name,depId,year,monthKey,ind.indicatorId,rowNo?'UPDATE':'INSERT',JSON.stringify(old),JSON.stringify([num,den,calc,String(e.note||'')])]);
    });
    // Upsert once per month: batch append new rows; update existing row ranges.
    const updates=writes.filter(x=>x.rowNo), inserts=writes.filter(x=>!x.rowNo);
    updates.forEach(x=>sh.getRange(x.rowNo,1,1,x.row.length).setValues([x.row]));
    if(inserts.length) sh.getRange(sh.getLastRow()+1,1,inserts.length,12).setValues(inserts.map(x=>x.row));
    if(audits.length) { const a=ss.getSheetByName('AuditLog'); a.getRange(a.getLastRow()+1,1,audits.length,10).setValues(audits); }
    return {ok:true,saved:writes.length};
  } finally { lock.releaseLock(); }
}

function getReport(token, fiscalYear, scope, departmentId) {
  const user=auth_(token), year=validYear_(fiscalYear);
  let mode=scope||'unit', depId=departmentId||user.departmentId;
  if(user.type!=='GROUP') { mode='unit'; depId=user.departmentId; }
  const months=monthList_(year), links=readObjects_('IndicatorDepartments');
  const inds=mode==='ipd'?readObjects_('Indicators').filter(i=>String(i.active)!=='false'&&links.some(l=>l.indicatorId===i.indicatorId&&NQA.ipdIds.includes(l.departmentId))):getIndicatorList_(user.type==='GROUP'&&depId!==NQA.groupId?{type:'unit',departmentId:depId}:user);
  const allVals=readObjects_('MonthlyValues').filter(v=>Number(v.fiscalYear)===year);
  const rows=inds.map(i=>{
    const relevant=mode==='ipd'?links.filter(l=>l.indicatorId===i.indicatorId&&NQA.ipdIds.includes(l.departmentId)):[];
    const monthly=months.map(m=>{
      if(mode!=='ipd') { const v=allVals.find(x=>x.departmentId===depId&&x.indicatorId===i.indicatorId&&x.monthKey===m.key); return v?{value:Number(v.calculatedValue),numerator:Number(v.numerator),denominator:Number(v.denominator),status:'reported'}:null; }
      const matches=allVals.filter(x=>x.monthKey===m.key&&x.indicatorId===i.indicatorId&&relevant.some(l=>l.departmentId===x.departmentId));
      if(!matches.length||i.mappingStatus!=='VERIFIED') return null;
      if(i.resultType==='COUNT') return {value:matches.reduce((a,v)=>a+Number(v.numerator||0),0),status:matches.length===relevant.length?'reported':'partial',coverage:matches.length,total:relevant.length};
      const n=matches.reduce((a,v)=>a+Number(v.numerator||0),0), d=matches.reduce((a,v)=>a+Number(v.denominator||0),0);
      return d?{value:n/d*(Number(i.multiplier)||1),numerator:n,denominator:d,status:matches.length===relevant.length?'reported':'partial',coverage:matches.length,total:relevant.length}:null;
    });
    const present=monthly.filter(Boolean);
    let total='';
    if(i.resultType==='COUNT') total=present.reduce((a,v)=>a+v.value,0);
    else if(present.length && i.mappingStatus==='VERIFIED' && i.resultType!=='DIRECT') {
      const n=present.reduce((a,v)=>a+Number(v.numerator||0),0), d=present.reduce((a,v)=>a+Number(v.denominator||0),0);
      total=d?n/d*(Number(i.multiplier)||1):'';
    } else if(present.length) total=present[present.length-1].value;
    return {indicatorId:i.indicatorId,name:i.name,target:i.target,resultType:i.resultType,mappingStatus:i.mappingStatus,months:monthly,total,sourceCount:relevant.length};
  });
  return {fiscalYear:year,scope:mode,departmentId:depId,months,rows};
}

function exportReport(token, fiscalYear, scope, departmentId) {
  const report=getReport(token,fiscalYear,scope,departmentId), temp=SpreadsheetApp.create('NQA_export_'+report.fiscalYear+'_'+Date.now());
  const sh=temp.getSheets()[0]; sh.setName('NQA Report');
  const header=['รหัสตัวชี้วัด','ชื่อตัวชี้วัด','เกณฑ์'].concat(report.months.map(m=>m.label),['รวม / สรุป','สถานะสูตร']);
  const data=[header].concat(report.rows.map(r=>[r.indicatorId,r.name,r.target].concat(r.months.map(m=>m?m.value:''),[r.total,r.mappingStatus])));
  sh.getRange(1,1,data.length,header.length).setValues(data); sh.setFrozenRows(1); sh.getRange(1,1,1,header.length).setFontWeight('bold').setBackground('#e8f1fb'); sh.autoResizeColumns(1,header.length);
  SpreadsheetApp.flush();
  const blob=DriveApp.getFileById(temp.getId()).getAs(MimeType.MICROSOFT_EXCEL).setName('NQA_'+report.fiscalYear+'_'+report.scope+'.xlsx');
  const out={fileName:blob.getName(),mimeType:blob.getContentType(),base64:Utilities.base64Encode(blob.getBytes())}; DriveApp.getFileById(temp.getId()).setTrashed(true); return out;
}

function ensureDatabase_() {
  const p=PropertiesService.getScriptProperties();
  if(!p.getProperty('NQA_SPREADSHEET_ID'))throw new Error('กรุณากำหนด NQA_SPREADSHEET_ID ใน Script Properties ก่อนเริ่มใช้งาน');
}
function spreadsheetId_(){const id=PropertiesService.getScriptProperties().getProperty('NQA_SPREADSHEET_ID');if(!id)throw new Error('ไม่พบ NQA_SPREADSHEET_ID ใน Script Properties');return id;}
function auth_(token) {
  if(!token) throw new Error('เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่');
  const raw=CacheService.getScriptCache().get('session:'+token); if(!raw) throw new Error('เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่'); return JSON.parse(raw);
}
function authorizedDepartment_(user, departmentId) {
  const requested=departmentId||user.departmentId;
  if(user.type!=='GROUP'&&requested!==user.departmentId) throw new Error('ไม่มีสิทธิ์เข้าถึงหน่วยงานนี้');
  if(user.type==='GROUP'&&requested!==NQA.groupId&&!readObjects_('Departments').some(d=>d.departmentId===requested)) throw new Error('ไม่พบหน่วยงาน');
  return requested;
}
function readObjects_(name) {
  const sh=SpreadsheetApp.openById(spreadsheetId_()).getSheetByName(name); if(!sh||sh.getLastRow()<2)return[];
  const values=sh.getRange(1,1,sh.getLastRow(),sh.getLastColumn()).getValues(), headers=values.shift();
  return values.filter(r=>r.some(v=>v!==''&&v!==null)).map(r=>headers.reduce((o,h,i)=>(o[h]=r[i],o),{}));
}
function indexValues_(year,month,depId) {
  const key=monthList_(year)[month].key, out={};
  readObjects_('MonthlyValues').forEach(v=>{if(Number(v.fiscalYear)===year&&v.monthKey===key&&v.departmentId===depId)out[v.indicatorId]=v;}); return out;
}
function monthList_(fy) { const y=Number(fy)-544, names=['ต.ค.','พ.ย.','ธ.ค.','ม.ค.','ก.พ.','มี.ค.','เม.ย.','พ.ค.','มิ.ย.','ก.ค.','ส.ค.','ก.ย.']; return names.map((n,i)=>{const date=new Date(Date.UTC(y+(i>2?1:0),i<3?i+9:i-3,1));return {index:i,label:n,year:date.getUTCFullYear()+543,key:Utilities.formatDate(date,NQA.timezone,'yyyy-MM')};}); }
function validYear_(v) { const n=Number(v); if(!Number.isInteger(n)||n<2560||n>2600)throw new Error('ปีงบประมาณไม่ถูกต้อง'); return n; }
function validMonth_(v) { const n=Number(v); if(!Number.isInteger(n)||n<0||n>11)throw new Error('เดือนไม่ถูกต้อง'); return n; }
function parseOptionalNumber_(v,label) { if(v===''||v===null||typeof v==='undefined')return ''; const n=Number(v); if(!Number.isFinite(n)||n<0)throw new Error(label+' ต้องเป็นตัวเลขตั้งแต่ 0 ขึ้นไป'); return n; }
function sha256_(s) { return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,s,Utilities.Charset.UTF_8).map(b=>('0'+((b+256)%256).toString(16)).slice(-2)).join(''); }
