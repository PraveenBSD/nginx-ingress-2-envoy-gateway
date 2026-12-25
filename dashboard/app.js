const el = id => document.getElementById(id);
function node(tag, text, cls = '') {
  const element = document.createElement(tag);
  element.textContent = text;
  element.className = cls;
  return element;
}
const presets = [
  ['Encoded slash', '/api/a%2Fb'],
  ['Trailing slash', '/api/'],
  ['Exact + slash', '/exact/'],
  ['HTTP/2', '/api/version', '2'],
  ['64 KiB + 1', '/upload', '1.1', 65537],
  ['1 MiB + 1', '/api', '1.1', 1048577],
  ['Query + hash', '/api/items?x=1&x=2#local'],
  ['Double slash', '/api//items'],
  ['Dot segments', '/api/a/../items'],
  ['Fixed 503', '/fixed']
];
const steps = {start:'Start Minikube',controllers:'Install controllers',backend:'Deploy echo + TLS',routes:'Apply Ingress and routes'};
const actions = {...steps, setup:'Full setup', test:'Migration tests'};
let view = 'compare', running = false, pending = false, lastLog, lastState, checks = [];
function show(name) {
  view = name;
  document.querySelectorAll('nav button').forEach(b => {
    b.classList.toggle('active', b.dataset.view === name);
    el(b.dataset.view).hidden = b.dataset.view !== name;
  });
  el('console').hidden = name === 'compare' || !lastState || lastState === 'idle';
}
document.querySelectorAll('nav button').forEach(b => b.onclick = () => show(b.dataset.view));
function message(text='') {
  el('alert').hidden = !text;
  el('alert').textContent = text;
}
function lock() {
  document.querySelectorAll('[data-action], #request input, #request select, #request textarea, #send, #presets button')
    .forEach(button => button.disabled = running || pending);
}
async function post(path, data) {
  const r = await fetch(path, {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
  const result = await r.json();
  if (!r.ok) throw Error(result.error || 'Request failed');
  return result;
}
function fields() {
  el('payload').hidden = el('method').value === 'GET';
  el('body').hidden = el('mode').selectedIndex === 0;
  el('size').hidden = !el('body').hidden;
  el('size').disabled = el('size').hidden || el('payload').hidden;
}
el('request').oninput = () => {
  fields();
  document.querySelectorAll('#presets button').forEach(b=>b.classList.remove('active'));
};
for (const [label, path, protocol='1.1', size] of presets) {
  const button = node('button', label, path === el('path').value ? 'active' : '');
  button.onclick = () => {
    el('path').value = path;
    el('version').value = protocol;
    el('method').value = size ? 'POST' : 'GET';
    el('mode').selectedIndex = 0;
    el('size').value = size || 65537;
    el('request').oninput();
    button.classList.add('active');
    el('request').requestSubmit();
  };
  el('presets').append(button);
}
function response(id, result) {
  const container = el(id);
  const top = node('div','','row');
  const title = node('strong',id === 'nginx' ? 'NGINX Ingress' : 'Envoy Gateway');
  title.prepend(node('span',id === 'nginx' ? 'N' : 'E','icon'));
  top.append(title);
  const pre = node('pre',result?.error || 'Waiting for a request…');
  container.replaceChildren(top);
  if (result?.code) {
    const {code, protocol, ms, headers, body} = result;
    const reason = {200:'OK',307:'Temporary Redirect',404:'Not Found',413:'Too Large',503:'Unavailable'};
    top.append(node('span',code+' '+(reason[code] || ''),'badge '+(code === '200'?'ok':'warn')));
    const tabs = node('div','','tabs');
    const location = headers.match(/^location:\s*(.+)$/im)?.[1];
    let formatted = body || (location ? 'Location: '+location+'\n\nEmpty response body' : 'Empty response body');
    try { formatted = JSON.stringify(JSON.parse(body), null, 2); } catch {}
    for (const [name,value] of [['Body',formatted],['Headers',headers]]) {
      const tab = node('button',name,'tab');
      tab.onclick = () => {
        for (const b of tabs.querySelectorAll('button')) b.classList.toggle('active',b === tab);
        pre.textContent = value;
      };
      tabs.append(tab);
    }
    tabs.firstChild.click();
    tabs.append(node('span','HTTP/'+protocol+' · '+ms+' ms','meta'));
    container.append(tabs);
  }
  container.append(pre);
}
el('request').onsubmit = async event => {
  event.preventDefault();
  if (pending || running) return;
  const data = {method:el('method').value,path:el('path').value,version:el('version').value};
  if (data.method === 'POST') {
    if (el('body').hidden) data.size = Number(el('size').value);
    else data.body = el('body').value;
  }
  pending = true; lock(); message();
  el('summary').textContent = 'Connecting to both proxies…';
  el('note').textContent = '';
  response('nginx'); response('envoy');
  try {
    const [a,b] = await post('/compare',data);
    response('nginx',a); response('envoy',b);
    const status = a.error || b.error ? 'Connection failed' : a.code !== b.code ? 'Different status codes' :
      a.body !== b.body ? 'Same status · different bodies' : 'Matching status and body';
    el('summary').textContent = data.method+' '+data.path.slice(0,48)+' · '+status;
    let note = '';
    if (a.error || b.error) note = 'Check the Setup tab for missing resources or rerun the full setup.';
    else if (b.code === '307') note = 'Envoy redirected this request to '+(b.headers.match(/^location:\s*(.+)$/im)?.[1] || 'a new URL')+'. Redirects are shown without following them.';
    else if (a.code === '413' && b.code === '200') note = 'NGINX rejected this upload at its default 1 MiB limit. Envoy forwarded it to the echo service.';
    else if (data.path.includes('#')) note = 'The client removes the fragment before sending the request. Use %23 for a literal hash.';
    else if (data.path === '/fixed') note = 'NGINX uses the backend. Envoy generates its response directly. Compare the X-Lab-Origin header.';
    else if (data.path.startsWith('/api') && a.code === '200') note = 'Compare target for path changes and protocol for the upstream HTTP version. The source field identifies the Envoy header filter.';
    el('note').textContent = note;
  } catch(e) {message(e.message); el('summary').textContent='Request failed';}
  finally {pending=false;lock();}
};
Object.entries(steps).forEach(([action,title],i) => {
  const row = node('div',(i+1)+'. '+title,'step');
  const button = node('button','Run');
  button.dataset.action = action;
  row.append(button);el('steps').append(row);
});
document.querySelectorAll('[data-action]').forEach(button => button.onclick = async () => {
  if (pending || running) return;
  pending=true;lock();message();
  const action=button.dataset.action;
  try {
    await post('/run',{action});
    show(action === 'test' ? 'tests' : 'setup');
    await refresh();
  } catch(e) {message(e.message);}
  finally {pending=false;lock();}
});
function drawChecks() {
  const failed = checks.filter(line=>line.startsWith('FAIL'));
  el('counts').textContent = (checks.length-failed.length)+' passed · '+failed.length+' failed · '+checks.length+'/49';
  el('checks').replaceChildren(...(el('failed').checked ? failed : checks).map(line=>node('div',line,'check')));
}
el('failed').onchange = drawChecks;
async function refresh() {
  try {
    const {cluster,job,busy} = await (await fetch('/state')).json();
    running = busy;
    const ready = Object.keys(cluster.items).length >= 11 && Object.values(cluster.items).every(Boolean);
    el('health').textContent = ready ? 'Cluster ready' : 'Check setup';
    el('health').className = ready ? 'ready' : '';
    el('updated').textContent = cluster.at ? 'Cluster checked '+new Date(cluster.at*1000).toLocaleTimeString() : '';
    el('resources').replaceChildren();
    if (cluster.error) el('resources').textContent = cluster.error;
    for (const [resource,ok] of Object.entries(cluster.items)) {
      const row = node('div',resource,'step');
      row.append(node('span',ok ? (resource.startsWith('Ingress')?'Present':'Ready') : 'Pending',ok?'good':'warn'));
      el('resources').append(row);
    }
    if (lastLog !== job.log || lastState !== job.state) {
      lastLog = job.log; lastState = job.state;
      el('job').textContent = actions[job.action] || '';
      el('state').textContent = job.state;
      el('log').textContent = job.log;
      show(view);
      el('log').scrollTop = el('log').scrollHeight;
      if (['test','setup'].includes(job.action)) {
        checks = job.log.split('\n').filter(line=>/^(PASS|FAIL) /.test(line));
        drawChecks();
      }
    }
    lock();
  } catch {el('health').textContent='Server offline'; el('health').className='';}
}
response('nginx');response('envoy');
refresh().then(()=>{if(!running && el('health').className==='ready') el('request').requestSubmit()});
setInterval(refresh,1800);
