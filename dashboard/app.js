const el = id => document.getElementById(id);
function node(tag, text, cls = '') {
  const element = document.createElement(tag);
  element.textContent = text;
  element.className = cls;
  return element;
}
const presets = [
  ['Store','Browse products','/api/products/','Both storefronts request the same catalog. Add a product to see how a cart becomes a POST request.'],
  ['Store','Search for a tote','/api/products/?q=canvas','The query reaches FastAPI. Only the canvas tote matches.'],
  ['Store','Product details','/api/products/mug','The SKU in the path identifies the ceramic mug. Prices come from the store.'],
  ['Store','Encoded product link','/api/products%2Fmug','NGINX forwards the encoded separator. FastAPI decodes it and finds the mug.', 'Envoy redirects the shopper to /api/products/mug first. Try preserving the encoded slash to avoid the extra request.'],
  ['Store','Missing product','/api/products/unknown','FastAPI returns 404 for an unknown SKU. X-Lab-Path confirms the proxy reached the store.'],
  ['Store','Preview cart','/api/cart','The store calculates prices and delivery. Add a tote to reach free delivery with a mug.',null,[{sku:'mug',quantity:1}]],
  ['Store','Demo checkout','/api/checkout','Both proxies submit the same basket. No payment is taken and inventory stays unchanged.',null,[{sku:'mug',quantity:1},{sku:'tote',quantity:1}]],
  ['Store','Not enough stock','/api/cart','Four totes were requested, but only three are available. This 409 comes from the store.',null,[{sku:'tote',quantity:4}]],
  ['Store','Checkout redirect','/api/checkout/','FastAPI redirects the POST to /api/checkout. Open Final to verify the basket survived the 307.',null,[{sku:'mug',quantity:1}]],
  ['Store','Catalog missing slash','/api/products','FastAPI adds the required slash. Both proxies pass the redirect back to the shopper.'],
  ['FastAPI', 'Regex vs prefix rewrite', '/rewrite/users/', 'The regex removes /rewrite and the final slash. FastAPI receives /users directly.', 'The prefix rule keeps the final slash. FastAPI sees /users/ and redirects to /users.'],
  ['FastAPI', 'Get user · trailing slash', '/api/get-user/', 'The registered path reaches Python unchanged. FastAPI returns 200.'],
  ['FastAPI', 'Get user · missing slash', '/api/get-user', 'FastAPI receives the slashless path and sends a 307 to /api/get-user/. The proxy passes it through.'],
  ['FastAPI', 'Get user · double slash', '/api/get-user//', 'Both slashes reach Python. FastAPI returns 404.', 'Envoy merges the two slashes internally. Python receives /api/get-user/ and returns 200.'],
  ['FastAPI', 'Get user · encoded slash', '/api/get-user%2F', 'Python receives the encoded path and matches the decoded endpoint.', 'Envoy sends a 307 to /api/get-user/ before the request reaches Python.'],
  ['FastAPI', 'Prefix removal only', '/prefix/users/', 'Only /prefix is removed. FastAPI redirects /users/ to /users.'],
  ['FastAPI', 'Extra trailing slash', '/users/', 'The proxy preserves /users/. FastAPI redirects to the registered path /users.'],
  ['FastAPI', 'Missing trailing slash', '/teams', 'FastAPI adds the slash because the endpoint is registered as /teams/.'],
  ['FastAPI', 'Redirects disabled', '/strict/users/', 'The strict router only accepts /strict/users. Python returns 404 without redirecting.'],
  ['FastAPI', 'POST with a trailing slash', '/orders/', 'FastAPI returns 307. The HTTPS replay preserves the POST method and all 24 bytes.', null, 24],
  ['FastAPI', 'Forwarded HTTPS trusted', '/users', 'Python uses the forwarded HTTPS scheme and serves the canonical URL directly.'],
  ['FastAPI', 'Forwarded HTTPS ignored', '/untrusted/', 'The demo app ignores the forwarded scheme and generates an HTTP redirect. The lab stops before following it.'],
  ['Paths', 'Encoded slash', '/api/a%2Fb', 'NGINX passes the encoded slash to the backend.', 'Envoy redirects to /api/a/b before contacting Python.'],
  ['Paths', 'Prefix with trailing slash', '/api/', 'The prefix matches and the backend receives the trailing slash.'],
  ['Paths', 'Exact path with extra slash', '/exact/', 'The exact route /exact does not match /exact/. The proxy returns 404.'],
  ['Paths', 'Query and fragment', '/api/items?x=1&x=2#local', 'The client removes #local before sending. Both query values reach the application.'],
  ['Paths', 'Double slash', '/api//items', 'The echo service receives both slashes.', 'Envoy merges adjacent slashes before forwarding.'],
  ['Paths', 'Dot segments', '/api/a/../items', 'The original target reaches the backend.', 'Envoy resolves the parent segment to /api/items.'],
  ['Protocol', 'HTTP/1.0', '/api/', 'NGINX accepts this legacy request and uses HTTP/1.1 upstream.', 'Envoy rejects HTTP/1.0 with 426 before the request reaches Python.', null, '1.0'],
  ['Protocol', 'HTTP/2', '/api/version', 'TLS negotiates HTTP/2 with the client. The echo backend still receives HTTP/1.1.', null, null, '2'],
  ['Limits', '64 KiB + 1 byte', '/upload', 'The Ingress body limit rejects 65,537 bytes.', 'The buffering policy rejects the same upload at 64 KiB.', 65537],
  ['Limits', '1 MiB + 1 byte', '/api', 'The default 1 MiB body limit rejects the upload.', 'This streaming route forwards the full upload without a body limit policy.', 1048577],
  ['Responses', 'Fixed 503', '/fixed', 'The application generates the maintenance message. Look for X-Lab-Origin in headers.', 'The gateway returns the maintenance message directly.']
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
// Only the browser stores quantities. Prices and shipping come from FastAPI.
let products = [], basket = {};
const money = value => '₹' + value.toLocaleString('en-IN');
const shopPaths = {cart:'/api/cart', checkout:'/api/checkout'};
function shopAction(path, items) {
  const index = presets.findIndex(row=>row[0] === 'Store' && row[2] === path);
  el('scenario').value = index;
  choose(items);
}
function renderShop() {
  el('products').replaceChildren();
  for (const item of products) {
    const tile = node('div','','product');
    const info = node('div');
    info.append(node('strong',item.name),node('div',money(item.price)+' · '+item.stock+' in stock','meta'));
    const qty = basket[item.sku] || 0;
    const controls = node('div','','qty');
    for (const delta of [-1,1]) {
      const button = node('button',delta === 1 ? '+' : '−');
      button.setAttribute('aria-label',(delta===1?'Add ':'Remove ')+item.name);
      button.dataset.blocked = String(delta===1 ? qty >= item.stock : !qty);
      button.onclick = () => {
        basket[item.sku] = qty + delta;
        const items = Object.entries(basket).filter(([,n])=>n).map(([sku,quantity])=>({sku,quantity}));
        shopAction(items.length ? shopPaths.cart : '/api/products/',items.length ? items : null);
      };
      controls.append(button);
      if(delta === -1) controls.append(node('span',qty));
    }
    tile.append(info,controls);
    el('products').append(tile);
  }
  const count = Object.values(basket).reduce((a,b)=>a+b,0);
  el('checkout').dataset.blocked = String(!count);
  el('cartTotal').textContent = count ? count+(count===1?' item':' items')+' · Calculating…' : 'Add an item to see the cart request.';
  lock();
}
el('checkout').onclick = () => shopAction(shopPaths.checkout,
  Object.entries(basket).filter(([,n])=>n).map(([sku,quantity])=>({sku,quantity})));
el('resetCart').onclick = () => {basket={};shopAction('/api/products/');};
function shopResult(data,a,b) {
  if (el('store').hidden) return;
  if (a.code !== '200' || a.body !== b.body) {
    el('cartTotal').textContent = 'Check the two responses below.';
    return;
  }
  const result = JSON.parse(a.body);
  if (result.products) {
    products = result.products;
    renderShop();
  } else if (result.total !== undefined) {
    const confirmed = data.path === shopPaths.checkout;
    el('cartTotal').textContent = (confirmed ? 'Demo order confirmed · ' : '') +
      money(result.subtotal)+' + '+money(result.shipping)+' delivery = '+money(result.total);
  }
}
// Compatibility experiments use one named resource at a time.
const fixes = {
  rewrite:['Exact path rewrite','Only /rewrite/users/','Send /users to Python directly, avoiding the 307.'],
  encoded:['Encoded slashes','Gateway-wide','Preserve %2F for the application. Review authorization before changing path handling.'],
  double:['Repeated slashes','Gateway-wide','Preserve both slashes like NGINX. The customer profile path will return 404.'],
  legacy:['Legacy HTTP','Gateway-wide','Allow HTTP/1.0 with Host. This compatibility option also enables HTTP/0.9 in Envoy.'],
  limit:['Upload limit','Baseline HTTPRoute','Buffer up to 1 MiB and reject larger requests with 413. Buffering uses memory.']
};
let active = '', previous = '', latest = '', selectedFix = '';
function experiment(data) {
  if (data.host === 'slash.test') return ({
    '/api/products%2Fmug':'encoded','/rewrite/users/':'rewrite','/api/get-user%2F':'encoded','/api/get-user//':'double'
  })[data.path];
  if (data.version === '1.0') return 'legacy';
  if (data.path === '/api' && data.size > 1048576) return 'limit';
  return ({'/api/a%2Fb':'encoded','/api//items':'double'})[data.path];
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
  document.querySelectorAll('[data-action], #request input, #request select, #request textarea, #send, #scenario, #groups button, #store button, #toggleFix, #removeFix')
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
  const host = el('host').value;
  const method = el('method').value;
  const lines = [method+' https://'+host+el('path').value+' HTTP/'+el('version').value,
    'Host: '+host, 'Accept: application/json'];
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
  section.open = title === 'Store' || title === 'Get user';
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
  el('store').hidden = !['Browse products','Preview cart','Demo checkout'].includes(preset?.[1]);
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
function choose(items) {
  previous = '';
  highlight();
  const preset = presets[el('scenario').value];
  if (!preset) {
    el('path').focus();
    return;
  }
  const [category,label,path,,,size,version='1.1'] = preset;
  const lines = items || (Array.isArray(size) ? size : null);
  if (category === 'Store') {
    basket = Object.fromEntries((lines || []).map(x=>[x.sku,x.quantity]));
    renderShop();
  }
  el('host').value = ['FastAPI','Store'].includes(category) ? 'slash.test' : 'lab.test';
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
    const reason = {426:'Upgrade Required',200:'OK',307:'Temporary Redirect',404:'Not Found',413:'Too Large',503:'Unavailable'};
    top.append(node('span',code+' '+(reason[code] || ''),'badge '+(code === '200'?'ok':'warn')));
    const tabs = node('div','','tabs');
    const location = headers.match(/^location:\s*(.+)$/im)?.[1];
    const preset = presets[el('scenario').value];
    if (id === 'envoy' && active && selectedFix === active) {
      container.append(node('p','Solution active. '+fixes[active][2],'explain'));
    } else if (preset) container.append(node('p',id === 'nginx' ? preset[3] : preset[4] || preset[3],'explain'));
    const read = name => headers.split('\n').find(line=>line.toLowerCase().startsWith(name+':'))?.split(': ').slice(1).join(': ').trim();
    const path = read('x-lab-path');
    if (path) {
      const trace = node('div','','trace');
      const items = [['Python path',path],['Forwarded proto',read('x-lab-proto')],['App scheme',read('x-lab-scheme')],['Location',location]];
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
  const data = {host:el('host').value,method:el('method').value,path:el('path').value,version:el('version').value};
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
    shopResult(data,a,b);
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
