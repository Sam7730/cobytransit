// Read the same checked-in documents used in the source archive. Only the
// headings, code, tables, lists and inline links used by these guides are supported.
import {readFile} from 'node:fs/promises';
import path from 'node:path';

const guides = new Map([
  ['ROUTE_AUDIT.md','/route-audit.html'],
  ['STAFF_SETUP.md','/staff-setup.html'],
  ['GPS_SETUP.md','/gps-setup.html'],
  ['LIVE_TRACKING.md','/live-tracking.html'],
  ['docs/LIVE_TRACKING.md','/device-tracking.html']
]);
const escape = s => s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
function inline(line) {
  const tokens = /`([^`]+)`|\*\*(.+?)\*\*|\[([^\]]+)\]\(([^)]+)\)/g;
  let html='',offset=0;
  for(const match of line.matchAll(tokens)){
    const [raw,code,strong,label,url]=match;
    html+=escape(line.slice(offset,match.index));
    if(code)html+='<code>'+escape(code)+'</code>';
    else if(strong)html+='<strong>'+escape(strong)+'</strong>';
    else {
      const href=guides.get(url) || (/^https:\/\//.test(url) && url);
      html+=href?'<a href="'+escape(href)+'">'+escape(label)+'</a>':escape(label);
    }
    offset=match.index+raw.length;
  }
  return html+escape(line.slice(offset));
}

function article(lines) {
  const out=[];
  for(let i=0;i<lines.length;){
    const line=lines[i++];
    if(!line.trim())continue;
    if(line.startsWith('```')){
      const code=[];
      while(i<lines.length&&!lines[i].startsWith('```'))code.push(lines[i++]);
      i++;
      out.push('<pre><code>'+escape(code.join('\n'))+'</code></pre>');
    }else if(line.startsWith('|')){
      const cells=row=>row.split('|').slice(1,-1).map(s=>inline(s.trim()));
      const headers=cells(line);
      i++; // Markdown alignment row
      out.push('<div class="article-table" tabindex="0"><table><thead><tr>'+headers.map(h=>'<th scope="col">'+h+'</th>').join('')+'</tr></thead><tbody>');
      while(lines[i]?.startsWith('|'))out.push('<tr>'+cells(lines[i++]).map(v=>'<td>'+v+'</td>').join('')+'</tr>');
      out.push('</tbody></table></div>');
    }else if(/^#{2,3} /.test(line)){
      const tag=line.startsWith('###')?'h3':'h2';
      out.push('<'+tag+'>'+inline(line.replace(/^#+ /,''))+'</'+tag+'>');
    }else if(/^(-|\d+\.) /.test(line)){
      const ordered=!line.startsWith('-'),pattern=ordered?/^\d+\. /:/^- /;
      out.push(ordered?'<ol start="'+parseInt(line,10)+'">':'<ul>');
      i--;
      while(pattern.test(lines[i]))out.push('<li>'+inline(lines[i++].replace(pattern,''))+'</li>');
      out.push(ordered?'</ol>':'</ul>');
    }else out.push('<p>'+inline(line)+'</p>');
  }
  return out.join('\n');
}

export async function articlePages(root) {
  return Promise.all([...guides].map(async ([file,url])=>{
    const [heading,...lines]=(await readFile(path.join(root,file),'utf8')).split(/\r?\n/);
    const title=escape(heading.replace(/^# /,''));
    const rider=file==='ROUTE_AUDIT.md';
    const back=rider?'<a href="/tracker.html#about">Rider guide →</a>':'<a href="/staff">Staff tools →</a>';
    return [url,`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title} · CobyTransit</title><link rel="icon" href="/assets/favicon.svg">
<link rel="stylesheet" href="/assets/style.css"><link rel="stylesheet" href="/assets/valley.css"></head>
<body class="valley"><a href="#article" class="skip">Skip to article</a>
<header class="header"><a class="brand" href="/">CobyTransit</a>${back}</header>
<main class="valley-main"><div class="valley-hero">
<div class="valley-intro"><h1>${title}</h1></div>
<a class="valley-action" href="#article">${rider?'Read route findings':'Read the guide'} ↓</a></div>
<article class="valley-body" id="article" tabindex="-1">${article(lines)}</article></main>
<footer class="footer"><a href="/">CobyTransit</a>${back}<a href="/tracker.html#explore">Explore</a></footer>
</body></html>`];
  }));
}
