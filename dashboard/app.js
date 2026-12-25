const el = id => document.getElementById(id);
function node(tag, text, cls = '') {
  const element = document.createElement(tag);
  element.textContent = text;
  element.className = cls;
  return element;
}
const presets = [
  ['Products','Product catalog','/api/products/','GET lists the products in stock. Compare the product IDs and prices returned through each proxy.'],
  ['Products','Search with a query','/api/products/?q=canvas#reviews','Only q=canvas reaches the API. The client keeps #reviews locally, so the result contains the canvas tote.'],
  ['Products','Look up a product','/api/products/mug','The mug SKU selects one product. Both proxies forward the path unchanged.'],
  ['Products','Encoded product link','/api/products%2Fmug','NGINX forwards the encoded separator. FastAPI decodes it and finds the mug.', 'Envoy redirects to /api/products/mug before contacting the API. Apply the solution to preserve the encoded slash.'],
  ['Products','Unknown SKU','/api/products/unknown','The API returns 404 because the SKU does not exist. The Python path header proves the request reached the application.'],
  ['Products','Catalog missing slash','/api/products','FastAPI adds the required slash. Both proxies pass through its 307 redirect.'],
  ['Cart & checkout','Calculate delivery','/api/cart','One mug costs ₹350. The API adds ₹75 delivery. Edit the JSON quantity to see when delivery becomes free.',null,[{sku:'mug',quantity:1}]],
  ['Cart & checkout','Checkout with free delivery','/api/checkout','The mug and tote total ₹1,000. Delivery is free. This POST simulates an order without taking payment.',null,[{sku:'mug',quantity:1},{sku:'tote',quantity:1}]],
  ['Cart & checkout','Stock conflict','/api/cart','The request asks for four totes. The API has three in stock and returns 409. Neither proxy rejected the request.',null,[{sku:'tote',quantity:4}]],
  ['Cart & checkout','Checkout POST redirect','/api/checkout/','FastAPI redirects the POST to /api/checkout. Open Final to verify that the order details survived the 307.',null,[{sku:'mug',quantity:1}]],
  ['Rewrites','Legacy customer URL','/legacy/customers/','The regex strips /legacy and the trailing slash. FastAPI receives /customers directly.', 'The prefix rule strips /legacy but leaves /customers/. FastAPI redirects to /customers.'],
  ['Rewrites','Remove API version','/v1/customers/','Both proxies remove /v1. The remaining slash causes FastAPI to redirect to /customers.'],
  ['Customers', 'Get user · trailing slash', '/api/get-user/', 'The registered path reaches Python unchanged. FastAPI returns 200.'],
  ['Customers', 'Get user · missing slash', '/api/get-user', 'FastAPI receives the slashless path and sends a 307 to /api/get-user/. The proxy passes it through.'],
  ['Customers', 'Get user · double slash', '/api/get-user//', 'Both slashes reach Python. FastAPI returns 404.', 'Envoy merges the two slashes internally. Python receives /api/get-user/ and returns 200.'],
  ['Customers', 'Get user · encoded slash', '/api/get-user%2F', 'Python receives the encoded path and matches the decoded endpoint.', 'Envoy sends a 307 to /api/get-user/ before the request reaches Python.'],
  ['Customers','Customer URL with extra slash','/customers/','The profile endpoint is /customers. FastAPI replies with a 307 to remove the final slash.'],
  ['Customers','Strict customer lookup','/strict/customers/','The strict router only accepts /strict/customers. Python returns 404 without redirecting.'],
  ['Customers','Trusted HTTPS forwarding','/customers','The customer API trusts the forwarded HTTPS scheme and serves the profile directly.'],
  ['Customers','Returns redirect over HTTP','/api/returns/','The demo returns API ignores the forwarded HTTPS scheme and redirects to HTTP. The lab stops before following it.'],
  ['Paths','Categories missing slash','/api/categories','The categories API requires a trailing slash. A 307 sends the client to /api/categories/.'],
  ['Paths','Exact shipping rates path','/shipping/rates/','Only /shipping/rates matches. The extra slash causes a proxy 404 before the shipping service is reached.'],
  ['Paths','Double slash in catalog','/api//products','The diagnostic backend records both slashes.','Envoy merges the slashes before the diagnostic backend records the path.'],
  ['Paths','Relative product path','/api/orders/../products','The diagnostic backend sees the original request target.','Envoy resolves the parent segment to /api/products before forwarding.'],
  ['Protocol','Legacy product lookup','/api/products/mug','NGINX accepts HTTP/1.0 and requests the mug over HTTP/1.1 upstream.', 'Envoy rejects HTTP/1.0 with 426 before reaching the product API.',null,'1.0'],
  ['Protocol','HTTP/2 product lookup','/api/products/mug','The client negotiates HTTP/2. The upstream HTTP version shows how the proxy speaks to the product API.',null,null,'2'],
  ['Uploads','Review photo limit','/api/reviews/photo','The review photo exceeds the 64 KiB Ingress limit by one byte.', 'The route buffering policy enforces the same limit and returns 413.',65537],
  ['Uploads','Product image limit','/api/products/mug/image','The image exceeds the default 1 MiB limit by one byte.', 'The streaming route accepts the image. Apply the 1 MiB policy to match NGINX.',1048577],
  ['Responses','Checkout maintenance','/api/store/maintenance','The backend sends the 503 maintenance message. Check X-Lab-Origin.', 'Envoy generates the same message directly without calling the backend.']
];
const steps = {start:'Start Minikube',controllers:'Install controllers',backend:'Deploy backends + TLS',routes:'Apply Ingress and routes'};
const actions = {...steps, setup:'Full setup', test:'Migration tests'};
let view = 'compare', running = false, pending = false, lastLog, lastState, checks = [];
function show(name) {
  view = name;
  el('removeFix').hidden = name === 'compare' && !el('solution').hidden && !!active;
  document.querySelectorAll('nav button').forEach(b => {
    b.classList.toggle('active', b.dataset.view === name);
    el(b.dataset.view).hidden = b.dataset.view !== name;
  });
  highlight();
  el('console').hidden = name === 'compare' || !lastState || lastState === 'idle';
}
document.querySelectorAll('nav button').forEach(b => b.onclick = () => { show(b.dataset.view); window.scrollTo(0,0); });
function message(text='') {
  el('alert').hidden = !text;
  el('alert').textContent = text;
}
// Compatibility experiments use one named resource at a time.
const fixes = {
  rewrite:['Exact path rewrite','Only /legacy/customers/','Send /customers to Python directly, avoiding the 307.'],
  encoded:['Encoded slashes','Gateway-wide','Preserve %2F for the application. Review authorization before changing path handling.'],
  double:['Repeated slashes','Gateway-wide','Preserve both slashes like NGINX. The customer profile path will return 404.'],
  legacy:['Legacy HTTP','Gateway-wide','Allow HTTP/1.0 with Host. This compatibility option also enables HTTP/0.9 in Envoy.'],
  limit:['Upload limit','Baseline HTTPRoute','Buffer up to 1 MiB and reject larger requests with 413. Buffering uses memory.']
};
let active = '', previous = '', latest = '', selectedFix = '';
function experiment(data) {
  if (data.version === '1.0') return 'legacy';
  if (data.path === '/api/products/mug/image' && data.size > 1048576) return 'limit';
  return ({
    '/api/products%2Fmug':'encoded','/legacy/customers/':'rewrite','/api/get-user%2F':'encoded',
    '/api/get-user//':'double','/api//products':'double'
  })[data.path];
}
function activeBanner(key) {
  active = key;
  el('removeFix').hidden = !!key && view === 'compare' && !el('solution').hidden && selectedFix === key;
  el('activeFix').hidden = !key;
  if (key) el('fixTitle').textContent = fixes[key][0]+' active · '+fixes[key][1];
}
function describe(r) {
  if (!r.code) return 'Unavailable';
  let path;
  try { const body = JSON.parse(r.body); path = body.target || body.path; } catch {}
  return r.code + (path ? ' '+path : '');
}
function solution(data,b) {
  selectedFix = experiment(data);
  latest = describe(b);
  activeBanner(b.active || '');
  const key = selectedFix;
  el('solution').hidden = !key || !b.solutions?.[key] || !!(active && active !== key);
  if (el('solution').hidden) return;
  const [name,scope,tip] = fixes[key];
  el('fixName').textContent = name+' · '+scope;
  el('fixTip').textContent = tip;
  el('fixYaml').textContent = b.solutions[key];
  el('toggleFix').textContent = active ? 'Remove solution' : 'Apply solution';
  el('removeFix').hidden = !!active && view === 'compare';
  el('delta').textContent = previous ? 'Envoy before: '+previous+' → after: '+latest : '';
}
async function toggleSolution() {
  if (pending || running) return;
  const key = active || selectedFix;
  pending = true; lock(); message();
  el('progress').textContent = active ? 'Restoring baseline…' : 'Applying and checking Envoy…';
  try {
    const result = await post('/solution',{key,enable:!active});
    previous = key === selectedFix ? latest : '';
    activeBanner(result.active);
    pending=false; running=false; lock();
    el('request').requestSubmit();
  } catch(e) { pending=false; message(e.message); lock(); }
  finally {el('progress').textContent='';}
}
el('removeFix').onclick = el('toggleFix').onclick = toggleSolution;
function lock() {
  document.querySelectorAll('[data-action], #request input, #request select, #request textarea, #send, #scenario, #groups button, #toggleFix, #removeFix')
    .forEach(button => button.disabled = running || pending || button.dataset.blocked === "true" || (!!active && !!button.dataset.action));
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
function preview() {
  const method = el('method').value;
  const lines = [method+' '+el('path').value+' HTTP/'+el('version').value,
    'Accept: application/json'];
  if (method === 'POST') {
    const size = el('body').hidden ? el('size').value : new TextEncoder().encode(el('body').value).length;
    lines.push('Content-Type: '+(el('mode').value === 'JSON' ? 'application/json' : 'application/octet-stream'),'Content-Length: '+size);
  }
  el('wire').textContent = lines.join('\n');
}
el('request').oninput = () => {
  fields();
  el('scenario').value = 'custom';
  el('solution').hidden = true;
  el('removeFix').hidden = false;
  highlight();
  preview();
};
// The sidebar and phone selector share the same scenario IDs and actions.
const groups = new Map();
presets.forEach(([category, label], index) => {
  const title = label.startsWith('Get user ·') ? 'Get user' : category;
  if (!groups.has(title)) groups.set(title, []);
  groups.get(title).push([label.replace('Get user · ', ''), index]);
});
el('total').textContent = presets.length;
function addScenario(container, label, index) {
  const button = node('button', label);
  button.dataset.index = index;
  button.onclick = () => {
    el('scenario').value = index;
    show('compare');
    el('scenario').onchange();
    window.scrollTo(0,0);
  };
  container.append(button);
}
for (const [title, entries] of groups) {
  const group = document.createElement('optgroup');
  group.label = title;
  const section = node('details');
  const summary = node('summary',title);
  summary.append(node('span',entries.length));
  section.append(summary);
  section.open = title === 'Products' || title === 'Get user';
  for (const [label,index] of entries) {
    const text = label[0].toUpperCase()+label.slice(1);
    group.append(new Option(text,index));
    addScenario(section,text,index);
  }
  el('groups').append(section);
  el('scenario').append(group);
}
el('scenario').append(new Option('Custom request','custom'));
addScenario(el('groups'),'Custom request','custom');
function highlight() {
  const key = el('scenario').value;
  const preset = presets[key];
  el('title').textContent = preset?.[1] || 'Custom request';
  el('category').textContent = preset ? 'Scenario  /  '+preset[0] : 'Request builder';
  for (const b of document.querySelectorAll('#groups button')) {
    const current = b.dataset.index === key && view === 'compare';
    b.classList.toggle('current',current);
    if (current) b.setAttribute('aria-current','page');
    else b.removeAttribute('aria-current');
  }
}
highlight();
el('scenario').onchange = () => choose();
function choose() {
  previous = '';
  highlight();
  const preset = presets[el('scenario').value];
  if (!preset) {
    el('path').focus();
    return;
  }
  const [category,label,path,,,size,version='1.1'] = preset;
  const lines = Array.isArray(size) ? size : null;
  el('path').value = path;
  el('version').value = version;
  el('method').value = size ? 'POST' : 'GET';
  el('mode').selectedIndex = lines ? 2 : 0;
  if (lines) el('body').value = JSON.stringify({items:lines}, null, 2);
  el('size').value = typeof size === 'number' ? size : 65537;
  fields();
  preview();
  el('request').requestSubmit();
};
preview();
function yamlPanel(id, docs) {
  const panel = node('details', '', 'yaml-panel');
  const label = id === 'nginx' ? 'Ingress YAML' : 'HTTPRoute & supporting YAML';
  panel.append(node('summary', label));
  if (!docs?.length) {
    panel.append(node('p','Source manifests unavailable. Check the lab files.','explain'));
    return panel;
  }
  const picker = node('select');
  picker.setAttribute('aria-label', id === 'nginx' ? 'NGINX resource' : 'Envoy resource');
  docs.forEach((doc,i) => picker.append(new Option(doc.name, i)));
  const file = node('span','','yaml-file');
  const copy = node('button','Copy YAML','tab');
  const tools = node('div','','row');
  tools.append(file,copy);
  const code = node('pre');
  code.tabIndex = 0;
  code.setAttribute('aria-label',label);
  picker.onchange = () => {
    const doc = docs[picker.selectedIndex];
    file.textContent = doc.file;
    code.textContent = doc.yaml;
    code.scrollTop = code.scrollLeft = 0;
    copy.textContent = 'Copy YAML';
  };
  copy.onclick = async () => {
    try {
      await navigator.clipboard.writeText(code.textContent);
      copy.textContent = 'Copied';
    } catch {
      // Mobile browsers on plain HTTP may lack the Clipboard API.
      const selection = window.getSelection();
      selection.selectAllChildren(code);
      copy.textContent = document.execCommand('copy') ? 'Copied' : 'Select & copy';
    }
  };
  picker.onchange();
  panel.append(picker,tools,code);
  return panel;
}

function response(id, result) {
  const container = el(id);
  const top = node('div','','row');
  const title = node('strong',id === 'nginx' ? 'NGINX Ingress' : 'Envoy Gateway');
  const logo = document.createElement('img');
  logo.src = '/logos/' + id + '.svg';
  logo.alt = '';
  logo.className = 'icon';
  title.prepend(logo);
  top.append(title);
  const pre = node('pre',result?.error || 'Waiting for a request…');
  container.replaceChildren(top);
  if (result?.code) {
    const {code, protocol, ms, headers, body} = result;
    const reason = {409:'Conflict',422:'Invalid request',426:'Upgrade Required',200:'OK',307:'Temporary Redirect',404:'Not Found',413:'Too Large',503:'Unavailable'};
    top.append(node('span',code+' '+(reason[code] || ''),'badge '+(code === '200'?'ok':'warn')));
    const tabs = node('div','','tabs');
    const location = headers.match(/^location:\s*(.+)$/im)?.[1]?.replace(/^https:\/\/localhost(?=\/)/, '');
    const preset = presets[el('scenario').value];
    if (id === 'envoy' && active && selectedFix === active) {
      container.append(node('p','Solution active. '+fixes[active][2],'explain'));
    } else if (preset) container.append(node('p',id === 'nginx' ? preset[3] : preset[4] || preset[3],'explain'));
    const read = name => headers.split('\n').find(line=>line.toLowerCase().startsWith(name+':'))?.split(': ').slice(1).join(': ').trim();
    const path = read('x-lab-path');
    if (path) {
      const trace = node('div','','trace');
      const items = [['API path',path],['Upstream HTTP',read('x-lab-upstream')],['Forwarded proto',read('x-lab-proto')],['App scheme',read('x-lab-scheme')],['Location',location]];
      if (result.final) items.push(['After redirect',result.final.code || 'Replay failed']);
      for (const [key,value] of items) {
        if (!value) continue;
        const row=node('div',key,'row');
        row.append(node('code',value));
        trace.append(row);
      }
      container.append(trace);
    }
    let formatted = body || (location ? 'Location: '+location+'\n\nEmpty response body' : 'Empty response body');
    try { formatted = JSON.stringify(JSON.parse(body), null, 2); } catch {}
    const views = [['Body',formatted],['Headers',headers]];
    if (result.final) {
      const final = result.final;
      views.push(['Final', final.error || final.body]);
    }
    for (const [name,value] of views) {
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
  if (result) container.append(yamlPanel(id, result.manifests));
}
el('request').onsubmit = async event => {
  event.preventDefault();
  if (pending || running) return;
  const data = {method:el('method').value,path:el('path').value,version:el('version').value};
  if (data.method === 'POST') {
    if (el('body').hidden) data.size = Number(el('size').value);
    else { data.body = el('body').value; data.json = el('mode').value === 'JSON'; }
  }
  pending = true; lock(); message();
  el('solution').hidden = true;
  el('removeFix').hidden = false;
  el('summary').textContent = 'Connecting to both proxies…';
  el('note').textContent = '';
  response('nginx'); response('envoy');
  try {
    const [a,b] = await post('/compare',data);
    solution(data,b);
    response('nginx',a); response('envoy',b);
    previous = '';
    const status = a.error || b.error ? 'Connection failed' : a.code !== b.code ? 'Different status codes' :
      a.body !== b.body ? 'Same status · different bodies' : 'Matching status and body';
    el('summary').textContent = a.error || b.error ? status : 'NGINX '+a.code+' · Envoy '+b.code+' · '+status;
    let note = '';
    if (a.error || b.error) note = 'Check the Setup tab for missing resources or rerun the full setup.';
    else if (a.final || b.final) note = 'Final shows the response after one HTTPS replay. The status above is the first response.';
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
  el('counts').textContent = (checks.length-failed.length)+' passed · '+failed.length+' failed · '+checks.length+'/97';
  el('checks').replaceChildren(...(el('failed').checked ? failed : checks).map(line=>node('div',line,'check')));
}
el('failed').onchange = drawChecks;
async function refresh() {
  try {
    const {cluster,job,busy} = await (await fetch('/state')).json();
    running = busy;
    if (!pending && cluster.active !== undefined) activeBanner(cluster.active);
    const ready = Object.keys(cluster.items).length >= 16 && Object.values(cluster.items).every(Boolean);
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
