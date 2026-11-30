const API = {
  async get(url)       { return (await fetch(url)).json(); },
  async post(url, d)   { return (await fetch(url,{ method:'POST',  headers:{'Content-Type':'application/json'}, body:JSON.stringify(d) })).json(); },
  async patch(url, d)  { return (await fetch(url,{ method:'PATCH', headers:{'Content-Type':'application/json'}, body:JSON.stringify(d) })).json(); },
  async del(url)       { return (await fetch(url,{ method:'DELETE' })).json(); },
};

function toast(msg, type='success') {
  let el = document.getElementById('toast');
  if (!el) { el = document.createElement('div'); el.id='toast'; document.body.appendChild(el); }
  el.textContent = msg; el.className = type;
  clearTimeout(el._t); el._t = setTimeout(() => el.classList.add('hide'), 2800);
}

function formatDate(s) {
  if (!s) return '';
  return new Date(s+'T00:00:00').toLocaleDateString('en-PH',{ weekday:'short', year:'numeric', month:'short', day:'numeric' });
}
function formatCurrency(n) { return '₱'+Number(n||0).toFixed(2); }
function categoryBadge(cat) {
  const m = { Academic:'badge-academic', Schoolwide:'badge-schoolwide', Organization:'badge-organization', Competition:'badge-competition', Ticketed:'badge-ticketed' };
  return `<span class="badge ${m[cat]||''}">${cat}</span>`;
}

async function requireLogin(redir) {
  const d = await API.get('/api/auth/me');
  if (!d.loggedIn) { window.location.href='/pages/login.html?next='+encodeURIComponent(redir||window.location.pathname); return null; }
  return d.user;
}

/* ── NOTIFICATION BELL ── */
const NOTIF_CSS = `
#np{position:absolute;right:0;top:calc(100% + 8px);width:330px;background:#fff;border:1px solid #eee;border-radius:10px;box-shadow:0 8px 24px rgba(0,0,0,.12);z-index:200;overflow:hidden;}
.np-hd{display:flex;justify-content:space-between;align-items:center;padding:13px 16px;border-bottom:1px solid #eee;font-weight:bold;font-size:14px;color:#111;}
.np-list{max-height:340px;overflow-y:auto;}
.np-item{display:flex;gap:10px;align-items:flex-start;padding:11px 15px;border-bottom:1px solid #f5f5f5;cursor:pointer;text-decoration:none;color:#111;transition:background .1s;}
.np-item:hover{background:#fafafa;}.np-item.unread{background:#f0f7ff;}
.np-dot{width:7px;height:7px;border-radius:50%;background:#2980b9;margin-top:5px;flex-shrink:0;}
.np-dot.read{background:transparent;}.np-msg{font-size:13px;line-height:1.4;color:#111;}
.np-time{font-size:11px;color:#aaa;margin-top:2px;}.np-empty{padding:24px;text-align:center;color:#6b7280;font-size:13px;background:#fff;}
.bw{position:relative;display:inline-block;}.bb{background:none;border:none;cursor:pointer;font-size:18px;padding:6px 8px;border-radius:6px;transition:background .15s;}
.bb:hover{background:#f4f4f4;}.bc{position:absolute;top:2px;right:2px;background:#e74c3c;color:#fff;border-radius:99px;font-size:10px;font-weight:bold;padding:1px 5px;min-width:15px;text-align:center;line-height:14px;pointer-events:none;}
`;

async function setupBell(container) {
  if (!document.getElementById('_nc')) { const s=document.createElement('style'); s.id='_nc'; s.textContent=NOTIF_CSS; document.head.appendChild(s); }
  const wrap = document.createElement('div'); wrap.className='bw';
  wrap.innerHTML=`<button class="bb" id="bb" title="Notifications">🔔</button>`; container.appendChild(wrap);

  async function refresh() {
    const d = await API.get('/api/notifications').catch(()=>null); if(!d||!d.ok) return;
    let b = document.getElementById('bc');
    if (d.unread>0) { if(!b){b=document.createElement('span');b.id='bc';b.className='bc';wrap.appendChild(b);} b.textContent=d.unread>9?'9+':d.unread; }
    else if(b) b.remove();
    return d;
  }

  async function open() {
    const ex=document.getElementById('np'); if(ex){ex.remove();return;}
    const d = await API.get('/api/notifications');
    const ns = d.notifications||[];
    const panel=document.createElement('div'); panel.id='np';
    panel.innerHTML=`<div class="np-hd"><span>Notifications</span>${ns.some(n=>!n.is_read)?`<button onclick="window.markAllRead()" style="font-size:12px;color:#2980b9;background:none;border:none;cursor:pointer;">Mark all read</button>`:''}</div>
    <div class="np-list">${ns.length?ns.map(n=>`<a class="np-item ${n.is_read?'':'unread'}" href="${n.link||'#'}" onclick="window.markRead(${n.id},this,event)"><div class="np-dot ${n.is_read?'read':''}"></div><div><div class="np-msg">${n.message}</div><div class="np-time">${new Date(n.created_at).toLocaleString('en-PH',{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'})}</div></div></a>`).join(''):'<div class="np-empty">No notifications yet</div>'}</div>`;
    wrap.appendChild(panel);
    setTimeout(()=>{ document.addEventListener('click',function h(e){ if(!wrap.contains(e.target)){panel.remove();document.removeEventListener('click',h);}},{once:false}); },10);
    refresh();
  }

  document.getElementById('bb').addEventListener('click',e=>{e.stopPropagation();open();});
  refresh(); setInterval(refresh,30000);
}

window.markRead = async (id,el,e)=>{ await API.patch('/api/notifications/'+id+'/read',{}); el.classList.remove('unread'); el.querySelector('.np-dot').classList.add('read'); };
window.markAllRead = async ()=>{ await API.patch('/api/notifications/read-all',{}); document.querySelectorAll('.np-item').forEach(el=>{el.classList.remove('unread');el.querySelector('.np-dot').classList.add('read');}); const b=document.getElementById('bc'); if(b)b.remove(); };

async function updateNav() {
  const nav = document.getElementById('nav-auth'); if(!nav) return;
  const d = await API.get('/api/auth/me');
  if (d.loggedIn) {
    nav.innerHTML = `<a href="/pages/profile.html">My Profile</a><a href="/pages/contact.html">Contact Admin</a>${['organizer','admin'].includes(d.user.role)?'<a href="/pages/manage-events.html">Manage Events</a>':''}${d.user.role==='admin'?'<a href="/pages/admin.html">Admin</a>':''}`;
    const bc=document.createElement('span'); nav.appendChild(bc); setupBell(bc);
    const so=document.createElement('a'); so.href='#'; so.className='btn-nav'; so.textContent='Sign Out';
    so.addEventListener('click',async e=>{ e.preventDefault(); await API.post('/api/auth/logout',{}); window.location.href='/'; });
    nav.appendChild(so);
  } else {
    nav.innerHTML=`<a href="/pages/login.html">Sign In</a><a href="/pages/register.html" class="btn-nav">Register</a>`;
  }
}

document.addEventListener('DOMContentLoaded', updateNav);
