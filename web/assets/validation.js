export const FEED_URL='https://s3.amazonaws.com/datatools-511ny/public/Schoharie_County_Public_Transit.zip';
export function validateSnapshot(d){
 const fail=m=>{throw new Error(m);},object=v=>v&&typeof v==='object'&&!Array.isArray(v), date=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&!Number.isNaN(Date.parse(v+'T12:00:00Z'))&&new Date(v+'T12:00:00Z').toISOString().slice(0,10)===v;
 if(!object(d)||!object(d.meta)||d.meta.feedUrl!==FEED_URL||!date(d.meta.retrieved)||!date(d.meta.validUntil)||!/^([a-f0-9]{64})$/.test(d.meta.sha256||'')||d.meta.timezone!=='America/New_York')fail('Invalid feed provenance');
 if(d.meta.auditRevision!==undefined&&!/^[a-f0-9]{64}$/.test(d.meta.auditRevision))fail('Invalid audit revision');
 if(!object(d.stops)||Object.keys(d.stops).length<1||Object.keys(d.stops).length>1000||!object(d.shapes)||Object.keys(d.shapes).length>100||!object(d.calendar)||!Array.isArray(d.exceptions)||d.exceptions.length>10000||!Array.isArray(d.trips)||d.trips.length<1||d.trips.length>1000)fail('Invalid dataset size');
 if(d.meta.notices!==undefined){const allowedUrls=new Set(['https://ridescpt.com/index.php/routes/route-1','https://ridescpt.com/index.php/routes/route-2','https://ridescpt.com/index.php/routes/route-2a-service','https://ridescpt.com/index.php/routes/route-22','https://ridescpt.com/index.php/routes/route-3','https://ridescpt.com/index.php/suny-cobleskill','https://ridescpt.com/index.php/routes/route-20','https://ridescpt.com/index.php/announcements','https://ridescpt.com/index.php/policies']);if(!Array.isArray(d.meta.notices)||d.meta.notices.length>10||!d.meta.notices.every(n=>object(n)&&typeof n.title==='string'&&n.title.length>0&&n.title.length<=160&&typeof n.tag==='string'&&n.tag.length<=100&&typeof n.body==='string'&&n.body.length<=1600&&allowedUrls.has(n.url)))fail('Invalid reviewed notices');}
  if (d.meta.routeServiceDates !== undefined) {
    if (
      !object(d.meta.routeServiceDates) ||
      Object.keys(d.meta.routeServiceDates).some((route) => route !== "2A")
    )
      fail("Invalid route date overrides");
    for (const restriction of Object.values(d.meta.routeServiceDates)) {
      if (
        !object(restriction) ||
        !date(restriction.start) ||
        !date(restriction.end) ||
        restriction.start > restriction.end ||
        restriction.source !==
          "https://ridescpt.com/index.php/suny-cobleskill" ||
        !Array.isArray(restriction.dates) ||
        restriction.dates.length > 730 ||
        !restriction.dates.every(
          (value) =>
            date(value) &&
            value >= restriction.start &&
            value <= restriction.end,
        ) ||
        new Set(restriction.dates).size !== restriction.dates.length
      )
        fail("Invalid route date overrides");
    }
  }
 const validId=v=>typeof v==='string'&&v.length>0&&v.length<=150&&!['__proto__','constructor','prototype'].includes(v), finite=v=>typeof v==='number'&&Number.isFinite(v),coord=p=>Array.isArray(p)&&p.length===2&&finite(p[0])&&finite(p[1])&&p[0]>41&&p[0]<44&&p[1]>-76&&p[1]<-72;
 for(const [id,s] of Object.entries(d.stops))if(!validId(id)||!object(s)||s.id!==id||typeof s.name!=='string'||!s.name.trim()||s.name.length>200||!coord([s.lat,s.lon]))fail('Invalid stop');
 let pointCount=0;for(const [id,shape]of Object.entries(d.shapes)){if(!validId(id)||!Array.isArray(shape)||shape.length<2||shape.length>20000||!shape.every(coord))fail('Invalid shape');pointCount+=shape.length;}if(pointCount>50000)fail('Too much geometry');
 const compactDate=v=>typeof v==='string'&&/^\d{8}$/.test(v)&&date(`${v.slice(0,4)}-${v.slice(4,6)}-${v.slice(6,8)}`);
 let maxEnd='';for(const [id,c]of Object.entries(d.calendar)){if(!validId(id)||!compactDate(c.start)||!compactDate(c.end)||c.start>c.end||!Array.isArray(c.days)||!c.days.every(n=>Number.isInteger(n)&&n>=0&&n<=6))fail('Invalid service calendar');if(c.end>maxEnd)maxEnd=c.end;}
 for(const e of d.exceptions)if(e.exception_type==='1'&&compactDate(e.date)&&e.date>maxEnd)maxEnd=e.date;
 if(d.meta.validUntil!==`${maxEnd.slice(0,4)}-${maxEnd.slice(4,6)}-${maxEnd.slice(6,8)}`)fail('Coverage does not match calendars');
 const exceptions=new Set();for(const e of d.exceptions){const key=e.service_id+'|'+e.date;if(!Object.hasOwn(d.calendar,e.service_id)||!compactDate(e.date)||!['1','2'].includes(e.exception_type)||exceptions.has(key))fail('Invalid calendar exception');exceptions.add(key);}
 const ids=new Set(),allowed=new Set(['1','2','2A','3','22']);for(const t of d.trips){if(!validId(t.id)||ids.has(t.id)||!allowed.has(t.route)||!Object.hasOwn(d.calendar,t.service)||!Object.hasOwn(d.shapes,t.shape)||!Array.isArray(t.calls)||t.calls.length<2||t.calls.length>500)fail('Invalid trip references');if(t.reviewNote!==undefined&&(typeof t.reviewNote!=='string'||t.reviewNote.length>800))fail('Invalid trip review');ids.add(t.id);let lastTime=-1,lastSeq=-1;for(const c of t.calls){if(!Object.hasOwn(d.stops,c.stop)||!finite(c.arrival)||!finite(c.departure)||c.arrival<0||c.arrival<lastTime||c.departure<c.arrival||c.departure>=2880||!Number.isInteger(c.seq)||c.seq<=lastSeq||![0,1,2,3].includes(c.pickup)||![0,1,2,3].includes(c.dropoff))fail('Invalid stop time');if(c.unconfirmed!==undefined&&typeof c.unconfirmed!=='boolean'||c.publishedTimed!==undefined&&typeof c.publishedTimed!=='boolean'||c.reviewNote!==undefined&&(typeof c.reviewNote!=='string'||c.reviewNote.length>800))fail('Invalid call review');lastTime=c.departure;lastSeq=c.seq;}}
 return {stops:Object.keys(d.stops).length,trips:d.trips.length,shapes:Object.keys(d.shapes).length,validUntil:d.meta.validUntil,sha256:d.meta.sha256};
}
export function freshness(meta,now=new Date(),offline=false){
 const date=new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).format(now),age=Math.max(0,Math.floor((Date.parse(date+'T12:00:00Z')-Date.parse(meta.retrieved+'T12:00:00Z'))/86400000)),checkedAt=meta.checkedAt||meta.retrieved+'T12:00:00Z',checkAge=(now-Date.parse(checkedAt))/86400000;
 const daysRemaining=Math.floor((Date.parse(meta.validUntil+'T12:00:00Z')-Date.parse(date+'T12:00:00Z'))/86400000);
 const expired=date>meta.validUntil,stale=age>7||checkAge>2||meta.reviewStatus==='needs-review';
 return {age,expired,stale,offline,daysRemaining,level:expired?'expired':offline?'offline':stale?'stale':'current',text:expired?`Schedule coverage ended ${meta.validUntil}. Times are for reference only. Confirm trips with SCPT.`:offline?`Offline · saved schedule from ${meta.retrieved}. Changes and cancellations cannot be checked.`:daysRemaining<=14?`Schedule coverage ends ${meta.validUntil} (${daysRemaining===0?'today':daysRemaining===1?'tomorrow':daysRemaining+' days remaining'}). For later dates, a new calendar is needed.`:meta.reviewStatus==='needs-review'?`Source conflicts need attention · checked ${String(meta.checkedAt||meta.retrieved).slice(0,10)}. Check service notices before travel.`:stale?`Schedule needs a fresh review · downloaded ${meta.retrieved}. Confirm your trip with dispatch.`:`Schedule downloaded ${meta.retrieved} · covers dates through ${meta.validUntil}.`};
}
