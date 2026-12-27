/**
 * A stand-in for Facebook, built like its page: the box that opens in a window, the photo button, the previews
 * that arrive later, the groups that review, the list of groups. It shows what the extension does in each
 * case, not that Facebook's own page is built like this today.
 * E2E_EDITOR takes a script that replaces the plain box with another editor.
 */
const fs = require('node:fs');
const zlib = require('node:zlib');

const EDITOR = process.env.E2E_EDITOR ? fs.readFileSync(process.env.E2E_EDITOR, 'utf8') : '';

/** A picture of one color, made here. */
function png(r, g, b, side = 400) {
  const chunk = (type, data) => {
    const head = Buffer.alloc(8);
    head.writeUInt32BE(data.length);
    head.write(type, 4);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(zlib.crc32(Buffer.concat([Buffer.from(type), data])));
    return Buffer.concat([head, data, crc]);
  };
  const size = Buffer.alloc(13);
  size.writeUInt32BE(side);
  size.writeUInt32BE(side, 4);
  size.set([8, 2], 8);
  const line = Buffer.concat([Buffer.from([0]), Buffer.concat(Array(side).fill(Buffer.from([r, g, b])))]);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', size), chunk('IDAT', zlib.deflateSync(Buffer.concat(Array(side).fill(line)))), chunk('IEND', Buffer.alloc(0))]);
}
exports.file = (name, ...color) => ({ name, mimeType: 'image/png', buffer: png(...color) });

/** What each group of the stand-in does. */
const PLACES = (exports.PLACES = {
  '/': { name: 'Facebook', opener: '¿Qué estás pensando, Ana?' },
  '/groups/ventas': { name: 'Ventas de prueba', opener: 'Escribe algo...' },
  '/groups/revisa': { name: 'Grupo que revisa', opener: 'Escribe algo...', review: true },
  '/groups/mudo': { name: 'Grupo que no contesta', opener: 'Escribe algo...', silent: true },
  '/groups/tienda': { name: 'Grupo de tienda', opener: 'Vender algo' },
  '/groups/ajeno': { name: 'Grupo ajeno', opener: 'Unirte al grupo' },
  '/groups/limite': { name: 'Grupo con límite', opener: 'Escribe algo...', limit: true },
  '/groups/lento': { name: 'Grupo lento', opener: 'Escribe algo...', slow: 1200 },
});
/** A comment as Facebook marks it: whose it is and how long ago goes in its label. */
exports.comment = (who, text, ago, short) => `<div role="article" aria-label="Comentario de ${who} hace ${ago}"><a href="/profile.php?id=1">${who}</a><div>${text}</div><span role="button">Me gusta</span> <span role="button">Responder</span> <a href="?comment_id=1">${short}</a></div>`;
/** Something that is only there after pressing its button. */
exports.folded = (words, html) => `<div><div role="button" tabindex="0" data-fold>${words}</div><template>${html}</template></div>`;
/** The comments that Facebook does not show until it is told to show them all. */
exports.relevant = (html) => `<div role="button" tabindex="0" aria-haspopup="menu" data-menu>Más relevantes</div><div data-rest hidden>${html}</div>`;

exports.page = (p) => `<!doctype html><html lang="es"><meta charset="utf-8"><title>(3) ${p.name} | Facebook</title>
<style>body{margin:0;font:15px system-ui;background:#f0f2f5}[role=main]{width:480px;margin:16px}[aria-posinset]{background:#fff;border-radius:10px;padding:14px;margin-bottom:14px;white-space:pre-wrap}
[role=button]{display:inline-block;background:#e4e6eb;border-radius:8px;padding:8px 14px;margin:6px 0;cursor:pointer}[aria-disabled=true]{opacity:.5}
.box{border:1px solid #bbb;border-radius:8px;padding:8px 12px;min-height:60px;white-space:pre-wrap}[role=dialog]{position:fixed;left:60px;top:70px;width:400px;background:#fff;border-radius:10px;padding:16px;box-shadow:0 8px 40px #0005}
[role=dialog] img{width:90px;height:90px;object-fit:cover;margin:4px}</style>
<div role="main"><h1>${p.name}</h1><div role="button" tabindex="0" id="opener"><span>${p.opener}</span></div>
<div role="feed" id="feed"><div aria-posinset="1"><b>Marta Prueba</b> ¿Alguien vende una bicicleta? <div role="button" aria-label="Escribe un comentario">Comentar</div><div class="box" contenteditable="true" role="textbox" aria-label="Escribe un comentario público…"></div></div>${(p.posts ?? []).map((t, i) => `<div aria-posinset="${i + 2}">${t}</div>`).join('')}</div></div>
<script>
const place=${JSON.stringify(p)};window.log={opened:0,published:[],faked:[]};
addEventListener('click',e=>{if(!e.isTrusted)log.faked.push(e.target.closest('[role=button]')?.ariaLabel||e.target.innerText||e.target.tagName)},true);
const later=(ms,f)=>setTimeout(f,ms);
addEventListener('click',e=>{
  const fold=e.target.closest('[data-fold]'),menu=e.target.closest('[data-menu]'),item=e.target.closest('[role=menuitem]');
  if(fold)later(150,()=>fold.parentElement.replaceChildren(fold.nextElementSibling.content));
  if(menu)later(150,()=>{const m=document.createElement('div');m.setAttribute('role','menu');m.innerHTML='<div role="menuitem">Más relevantes</div><div role="menuitem">Más recientes</div><div role="menuitem">Todos los comentarios Muestra todos, incluido el posible spam</div>';document.body.append(m)});
  if(item){item.parentElement.remove();if(/^Todos/.test(item.textContent))later(150,()=>document.querySelectorAll('[data-rest]').forEach(r=>r.hidden=false))}
});
// More posts come when going down, as in the real one.
const more=place.more||[];addEventListener('scroll',()=>{if(more.length&&scrollY+innerHeight>document.body.scrollHeight-200){const n=document.createElement('div');n.setAttribute('aria-posinset','9');n.textContent=more.shift();later(100,()=>document.getElementById('feed').append(n))}});
document.getElementById('opener').onclick=()=>{log.opened++;if(!/Escribe|pensando/.test(place.opener))return;later(place.slow||400,open_)};
function open_(){
  const d=document.createElement('div');d.setAttribute('role','dialog');d.setAttribute('aria-label','Crear publicación');
  d.innerHTML='<h2>Crear publicación</h2><div class="box" contenteditable="true" role="textbox" aria-label="Crea una publicación pública…"></div><div id="previews"></div><div role="button" aria-label="Foto/video">📷</div><div role="button" aria-label="Publicar" aria-disabled="true">Publicar</div>';
  document.body.append(d);
  const box=d.querySelector('.box'),pub=d.querySelector('[aria-label=Publicar]'),shots=d.querySelector('#previews');
  const check=()=>pub.setAttribute('aria-disabled',String(!(box.innerText.trim()||shots.querySelector('img'))||!!d.querySelector('[role=progressbar]')));
  new MutationObserver(check).observe(d,{subtree:true,childList:true,characterData:true});
  window.setup(box);
  d.querySelector('[aria-label="Foto/video"]').onclick=()=>later(200,()=>{
    if(d.querySelector('input'))return;
    const i=document.createElement('input');i.type='file';i.multiple=true;i.accept='image/*,video/*';d.append(i);
    i.onchange=()=>{for(const f of i.files){const w=document.createElement('div');w.setAttribute('role','progressbar');w.textContent='…';shots.append(w);
      later(500,()=>{const m=new Image();m.src=URL.createObjectURL(f);m.alt='';m.dataset.name=f.name;m.dataset.size=f.size;m.onload=()=>w.replaceWith(m)})}};
  });
  pub.onclick=()=>{
    if(pub.getAttribute('aria-disabled')==='true')return;
    log.published.push({text:box.innerText,photos:[...shots.querySelectorAll('img')].map(m=>m.dataset.name)});
    if(place.tells)fetch('/published',{method:'POST',body:JSON.stringify({at:location.pathname.replace(/\\/$/,''),...log.published.at(-1)})});
    const say=(role,t)=>{const n=document.createElement('div');n.setAttribute('role',role);n.style.cssText='position:fixed;bottom:20px;left:20px;background:#fff;padding:10px';n.textContent=t;document.body.append(n)};
    later(600,()=>{
      if(place.limit)return d.remove(),say('alertdialog','No puedes usar esta función en este momento. Limitamos la frecuencia con la que publicas.');
      if(place.silent)return d.remove();
      if(place.review)return d.remove(),say('alert','Tu publicación está pendiente de aprobación por un administrador.');
      const n=document.createElement('div');n.setAttribute('aria-posinset','0');n.innerHTML='<b>Ana</b> <a href="'+location.pathname.replace(/\\/$/,'')+'/posts/987/?__cft__=x">Ahora mismo</a><p></p>';n.querySelector('p').textContent=box.innerText;
      n.append(...shots.querySelectorAll('img'));document.getElementById('feed').prepend(n);d.remove();
    });
  };
}
</script><script>${EDITOR ? `${EDITOR}` : `window.setup=b=>b.addEventListener('paste',e=>{e.preventDefault();document.execCommand('insertText',false,e.clipboardData.getData('text/plain'))})`}</script></html>`;

/** The list of the groups that the person is in, with one that Facebook only suggests. */
exports.myGroups = (mine, suggested) => `<!doctype html><html lang="es"><meta charset="utf-8"><title>Grupos | Facebook</title><style>[role=listitem]{padding:20px;border:1px solid #ccc}</style>
<div role="main"><h1>Todos los grupos a los que te uniste</h1><div role="list">
${mine.map(([path, name]) => `<div role="listitem"><a href="${path}/">${name}</a><div>Última visita: hace 2 días</div><a href="${path}/" aria-label="Ver grupo">Ver grupo</a></div>`).join('')}
<div role="listitem"><a href="${suggested[0]}/">${suggested[1]}</a><div>12 mil miembros</div><div role="button" aria-label="Unirte al grupo" onclick="window.joined=true">Unirte</div></div></div></div></html>`;
/** The notifications: each one is a link to what somebody said, with what Facebook adds to follow people. */
exports.notifications = (items) => `<!doctype html><html lang="es"><meta charset="utf-8"><title>(2) Notificaciones | Facebook</title><style>a{display:block;padding:14px;color:#111}</style>
<div role="main"><h1>Notificaciones</h1><div role="grid">${items.map(([href, text, ago]) => `<div role="row"><a href="${href}&notif_id=1&ref=notif"><span>${text}</span><br><span>${ago}</span></a></div>`).join('')}</div></div></html>`;
exports.signIn = '<!doctype html><title>Facebook</title><form><input name="email"><input name="pass" type="password"></form>';

/**
 * Messenger, inside Facebook: the list of chats at the left, that draws the next ones when it is scrolled, and the
 * chat that is open. `chats`: [path, name, last message, how long ago, not read, its messages]. With `pin`, nothing is
 * drawn until somebody types it. With `opens`, it goes to that chat by itself. `window.touched` is what was pressed or
 * written there: Juanita must leave it empty.
 */
exports.messenger = (chats, { at, pin, opens } = {}) => `<!doctype html><html lang="es"><meta charset="utf-8"><title>(1) ${chats[0][1]} te envió un mensaje</title>
<style>body{margin:0;display:flex;height:100vh;font:15px sans-serif}#list{width:300px;height:420px;overflow-y:auto;border-right:1px solid #ccc}[role=row]{height:64px}a{display:block;color:#111;text-decoration:none;padding:8px}.new{font-weight:600}.name{display:block}.sr{position:absolute;width:1px;height:1px;overflow:hidden}[role=main]{flex:1;padding:12px}</style>
<div role="navigation" aria-label="Lista de conversaciones"><h1>Chats</h1><div role="button" aria-label="Nuevo mensaje">+</div><div id="list"><div role="grid" aria-label="Chats"></div></div></div>
<div role="main"></div>
<script>
const chats=${JSON.stringify(chats)}, main=document.querySelector('[role=main]'), grid=document.querySelector('[role=grid]'), list=document.getElementById('list');
window.touched=[];
document.addEventListener('click',e=>touched.push(e.target.textContent.slice(0,40)),true);document.addEventListener('input',e=>touched.push('input'),true);
const row=([path,name,last,ago,unread])=>'<div role="row"><a role="link" href="'+path+'/">'+(unread?'<span class="sr">Mensaje no leído:</span>':'')+'<span class="name'+(unread?' new':'')+'">'+name+'</span><span class="'+(unread?'new':'')+'">'+last+'</span><span aria-hidden="true"> · </span><span>'+ago+'</span></a></div>';
let drawn=0;
const more=()=>{grid.insertAdjacentHTML('beforeend',chats.slice(drawn,drawn+8).map(row).join(''));drawn+=8};
const open=path=>{const c=chats.find(x=>x[0]===path);if(!c)return;
  main.innerHTML='<h2>'+c[1]+'</h2><div role="log" aria-label="Mensajes de la conversación con '+c[1]+'">'+c[5].map(m=>'<div role="row">'+m+'</div>').join('')+'</div><div role="textbox" contenteditable="true" aria-label="Mensaje"></div><div role="button" aria-label="Enviar">Enviar</div>'};
const start=()=>{more();list.onscroll=()=>{if(drawn<chats.length&&list.scrollTop+list.clientHeight>list.scrollHeight-80)setTimeout(more,150)};
  const at=${JSON.stringify(at ?? null)},opens=${JSON.stringify(opens ?? null)};
  if(at)open(at);else if(opens){history.replaceState(null,'',opens+'/');open(opens)}else main.innerHTML='<div>Para: <input aria-label="Enviar mensaje a"></div>'};
if(${Boolean(pin)}){const d=document.createElement('div');d.setAttribute('role','dialog');d.style.cssText='position:fixed;inset:100px;background:#fff;border:1px solid';d.innerHTML='<h2>Introduce tu PIN</h2><p>Escribe tu PIN para restaurar el historial de chats.</p><input id="pin" aria-label="PIN">';document.body.append(d);
  d.querySelector('input').oninput=e=>{if(e.target.value.length===6){d.remove();fetch('/pin',{method:'POST'});start()}}}
else setTimeout(start,400);
</script></html>`;
