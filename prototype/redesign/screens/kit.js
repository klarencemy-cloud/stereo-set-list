/* Stereo Set redesign: icons, made-up data and the bars every screen shares. Load it at the end of <body>, before the screen's own script. */
const ICONS={
calendar:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
note:'<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>',
disc:'<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="2"/>',
sliders:'<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/>',
plus:'<path d="M12 5v14M5 12h14"/>',
chevronDown:'<path d="M6 9l6 6 6-6"/>',
check:'<path d="M5 12l5 5 9-10"/>',
info:'<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
key:'<circle cx="8" cy="15" r="5"/><path d="M12 11l9-9M17 6l3 3"/>',
monitor:'<rect x="2" y="4" width="20" height="13" rx="2"/><path d="M8 21h8M12 17v4"/>',
chevronRight:'<path d="M9 18l6-6-6-6"/>',
chevronLeft:'<path d="M15 18l-6-6 6-6"/>',
more:'<g stroke-width="3"><path d="M5 12h.01M12 12h.01M19 12h.01"/></g>',
download:'<path d="M12 3v12M7 10l5 5 5-5M5 21h14"/>',
close:'<path d="M18 6L6 18M6 6l12 12"/>',
grip:'<g stroke-width="3"><path d="M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01"/></g>',
play:'<path d="M8 5l12 7-12 7z" fill="currentColor" stroke="none"/>',
pause:'<path d="M7 5h4v14H7zM13 5h4v14h-4z" fill="currentColor" stroke="none"/>',
pencil:'<path d="M4 20h4L19 9l-4-4L4 16z"/>',
headphones:'<path d="M3 14v-2a9 9 0 0 1 18 0v2"/><rect x="3" y="14" width="4" height="6" rx="1"/><rect x="17" y="14" width="4" height="6" rx="1"/>',
search:'<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/>',
upload:'<path d="M12 15V3M7 8l5-5 5 5M5 21h14"/>',
volume:'<path d="M11 5L6 9H3v6h3l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13"/>',
mail:'<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/>',
people:'<circle cx="9" cy="8" r="4"/><path d="M2 21a7 7 0 0 1 14 0M16 4a4 4 0 0 1 0 8M22 21a7 7 0 0 0-5-6.700"/>',
ticket:'<path d="M3 9V6h18v3a3 3 0 0 0 0 6v3H3v-3a3 3 0 0 0 0-6z"/><path d="M14 6v12"/>',
pin:'<path d="M12 21s7-6.5 7-12a7 7 0 1 0-14 0c0 5.500 7 12 7 12z"/><circle cx="12" cy="9" r="2.500"/>',
clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
list:'<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
trash:'<path d="M3 6h18M8 6V4h8v2M6 6l1 15h10l1-15M10 11v6M14 11v6"/>',
upDown:'<path d="M8 9l4-4 4 4M8 15l4 4 4-4"/>',
dot:'<circle cx="12" cy="12" r="4" fill="currentColor"/>',
copy:'<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1"/>',
muted:'<path d="M11 5L6 9H3v6h3l5 4z"/><path d="M16 9l6 6M22 9l-6 6"/>',
chevronUp:'<path d="M6 15l6-6 6 6"/>',
chords:'<path d="M5 4h14v17M5 4v17M12 4v17M5 9h14M5 15h14"/>',
metronome:'<path d="M8 3h8l4 18H4zM12 15l5-9"/>',
print:'<path d="M7 8V3h10v5M7 17H4V8h16v9h-3M7 14h10v7H7z"/>',
image:'<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 16l5-5 5 5 3-3 5 5"/>',
warn:'<path d="M12 3l10 18H2zM12 10v5M12 18h.01"/>',
link:'<path d="M10 14a4 4 0 0 0 6 0l4-4a4 4 0 0 0-6-6l-1 1M14 10a4 4 0 0 0-6 0l-4 4a4 4 0 0 0 6 6l1-1"/>',
reset:'<path d="M4 4v6h6M4 10a8 8 0 1 1 0 5"/>',
stop:'<rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor"/>',
offline:'<path d="M2 8a15 15 0 0 1 20 0M5 12a10 10 0 0 1 14 0M9 16a5 5 0 0 1 6 0M12 20h.01M3 3l18 18"/>'};
/** An icon: I('plus'), I('plus',18). In HTML write <i data-i="plus" data-s="18"></i>. */
const I=(n,s=20)=>{if(!ICONS[n])throw Error('No icon '+n);return`<svg class="i" width="${s}" height="${s}" viewBox="0 0 24 24" aria-hidden="true">${ICONS[n]}</svg>`};
const GOOGLE='<svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.500c3.500 0 6.700 1.200 9.200 3.600l6.900-6.900C35.900 2.400 30.500 0 24 0 14.600 0 6.500 5.400 2.600 13.200l8 6.200C12.400 13.700 17.700 9.500 24 9.500z"/><path fill="#4285F4" d="M47 24.600c0-1.600-.2-3.100-.4-4.600H24v9h12.900c-.6 3-2.200 5.500-4.700 7.200l7.700 6C44.400 38 47 32 47 24.600z"/><path fill="#FBBC05" d="M10.500 28.600a14.500 14.500 0 0 1 0-9.200l-8-6.200a24 24 0 0 0 0 21.600z"/><path fill="#34A853" d="M24 48c6.500 0 11.900-2.100 15.900-5.800l-7.700-6c-2.200 1.500-4.900 2.300-8.200 2.300-6.300 0-11.600-4.200-13.500-9.900l-8 6.200C6.500 42.600 14.600 48 24 48z"/></svg>';

/* ---- the logo's parts ---- */
const RING='<path d="M226 60A200 200 0 0 0 176 440M357 85A200 200 0 0 1 220 456" fill="none" stroke="currentColor" stroke-width="32"/>';
const BOLT='<path d="M258 47q4-2 10 0l64 19q6 3 3 9L256 224q-1 5 5 4l101-21q26-3 33 21 4 18-11 32L204 446q-8 8-11 0l82-156q1-4-5-3l-92 19q-28 3-37-22-5-18 5-36z" fill="currentColor"/>';
/** The whole logo, in currentColor. */
const mark=(s=64)=>`<svg width="${s}" height="${s}" viewBox="38 38 438 438" aria-hidden="true" style="flex:none">${RING}${BOLT}</svg>`;
const bolt=(s=26)=>`<svg width="${s*.66}" height="${s}" viewBox="130 40 275 415" aria-hidden="true" style="flex:none">${BOLT}</svg>`;
/** Days to go inside the ring: days(6), days(1). */
const days=(n,z=98)=>`<div class="days" style="--z:${z}px"><svg viewBox="38 38 438 438" aria-hidden="true">${RING}</svg><div>${n?`<b>${n}</b><span>${n==1?'day to go':'days to go'}</span>`:'<b style="font-size:calc(var(--z)*.2)">Today</b>'}</div></div>`;

/* ---- drawn stand-ins for photos ---- */
const svg=b=>`<svg class="art" viewBox="0 0 300 200" preserveAspectRatio="xMidYMid slice" aria-hidden="true">${b}</svg>`;
const ART={
lamps:svg('<rect width="300" height="200" fill="#17171b"/><circle cx="150" cy="215" r="150" fill="#2a2a31"/><circle cx="150" cy="215" r="100" fill="#3d3d46"/><path d="M0 24Q150 78 300 18" fill="none" stroke="#77777f" stroke-width="3"/><g fill="#fff200"><ellipse cx="48" cy="72" rx="23" ry="28"/><ellipse cx="124" cy="92" rx="30" ry="36"/><ellipse cx="203" cy="84" rx="25" ry="30"/><ellipse cx="268" cy="60" rx="19" ry="23"/></g><path d="M0 200v-26q14-20 28 0 10-24 26-2 14-22 30 0 14-26 32 0 14-20 28 0 12-26 30 0 14-18 26 0 14-24 30 0 12-20 28 0 14-22 28 0 16-18 44 4v26z" fill="#0b0b0d"/>'),
harbour:svg('<rect width="300" height="200" fill="#f3a65a"/><circle cx="210" cy="96" r="38" fill="#fff04d"/><rect y="112" width="300" height="88" fill="#1d718c"/><path d="M150 122h120M170 136h86M184 150h52" stroke="#fff04d" stroke-width="5" stroke-linecap="round"/><path d="M40 128h92l-14 24H56z" fill="#7a2432"/><path d="M84 124V44l40 70zM78 124V60L48 114z" fill="#fff"/>'),
rooftop:svg('<rect width="300" height="200" fill="#5a2a5e"/><circle cx="235" cy="48" r="24" fill="#ffd9e6"/><path d="M0 200V96h52v-24h44v50h38V60h62v52h44V84h60v116z" fill="#2a1534"/><g fill="#fff04d"><path d="M14 112h10v12H14zM32 112h10v12H32zM64 88h10v12H64zM150 78h12v14h-12zM172 78h12v14h-12zM150 104h12v14h-12zM254 100h10v12h-10zM274 122h10v12h-10z"/></g>'),
campus:svg('<rect width="300" height="200" fill="#5db3cc"/><path d="M0 150q80-40 160-10t140-14v74H0z" fill="#2f8f5b"/><path d="M92 150V84l58-34 58 34v66z" fill="#f4e9d0"/><path d="M84 88l66-40 66 40-6 9-60-37-60 37z" fill="#b34612"/><path d="M138 150v-34h24v34z" fill="#0b4c63"/>')};
const hqPhoto=h=>`<span class="ph">${h.art?ART[h.art]:h.name[0]}</span>`;

/* ---- made-up data: use these names everywhere. Today is Friday 25 December 2026 ---- */
const D={
me:{name:'Nadia',email:'nadia@example.com'},
hqs:[{name:'The Paper Lanterns',role:'Owner',art:'rooftop'},{name:'Low Tide Trio',role:'Member'},{name:'Sunday Choir Band',role:'Admin',art:'campus'}],
members:[{name:'Nadia',role:'Owner',you:true},{name:'Mia',role:'Admin'},{name:'Theo',role:'Member'},{name:'Sol',role:'Member'},{name:'Ravi',role:'Member'}],
gigs:[
{name:'Lantern Room NYE',date:'Thu, 31 Dec 2026',time:'21:00',place:'14 Mill Street',songs:7,days:6,art:'lamps'},
{name:'Harbour Sessions',date:'Sat, 9 Jan 2027',time:'18:30',place:'Pier 4',songs:9,days:15,art:'harbour'},
{name:'Campus Fair',date:'Fri, 22 Jan 2027',time:'16:00',place:'Main lawn',songs:6,days:28,art:'campus'},
{name:'Rooftop Valentine',date:'Sat, 13 Feb 2027',time:'',place:'',songs:11,days:50}],
past:[
{name:'Quay Market',date:'Sat, 19 Dec 2026',time:'20:00',place:'Quay Market Hall',songs:8,art:'harbour'},
{name:'Open Mic at the Fern',date:'Fri, 27 Nov 2026',time:'19:00',place:'The Fern',songs:3},
{name:'Street Food Night',date:'Sat, 31 Oct 2026',time:'18:00',place:'Station Square',songs:10}],
/* key '' = not known; orig = the band wrote it; chords false = none yet */
songs:[
{title:'Carry the Lamps',artist:'',key:'F#m',orig:true,chords:true},
{title:'Glass Harbour',artist:'',key:'C',orig:true,chords:true},
{title:'Halfway to Tuesday',artist:'The Marrow Kings',key:'E',chords:true},
{title:'Kitchen Radio',artist:'Pella Voss',key:'',chords:false},
{title:'Long Way to Morning',artist:'Ines Calder',key:'G',chords:true},
{title:'Night Bus',artist:'The Marrow Kings',key:'Am',chords:true},
{title:'Paper Boats',artist:'',key:'D',orig:true,chords:true},
{title:'Salt on the Radio',artist:'Dune Arcade',key:'D',chords:true},
{title:'Second Sunrise',artist:'',key:'A',orig:true,chords:false},
{title:'Slow Weather',artist:'Pella Voss',key:'Bb',chords:true},
{title:'Switchboard',artist:'Dune Arcade',key:'Em',chords:true},
{title:'Yellow Coat',artist:'Ines Calder',key:'C',chords:true}],
/* Lantern Room NYE */
setlist:[{title:'Switchboard',key:'Em'},{title:'Long Way to Morning',key:'G',note:'Mia starts alone'},{title:'Salt on the Radio',key:'D'},{break:'Break, 10 minutes'},{title:'Night Bus',key:'Am',note:'Straight in, no count'},{title:'Glass Harbour',key:'C'},{title:'Carry the Lamps',key:'F#m'},{title:'Second Sunrise',key:'A',chords:false}],
recordings:[{title:'Carry the Lamps',len:'3:48'},{title:'Glass Harbour',len:'4:12'},{title:'Paper Boats',len:'2:57'},{title:'Second Sunrise',len:'3:31'},{title:'Untitled in D, take 2',len:'1:44',loose:true}],
/* --cat colour pairs: light, dark; text on a filled chip is white in light and #141416 in dark */
categories:[{name:'Rehearsal',c:['#1a7a50','#4cc38a'],n:14},{name:'Recording',c:['#b34612','#ff9463'],n:3},{name:'Photos',c:['#6d4fc0','#b8a3f5'],n:1},{name:'Band meeting',c:['#5c5c63','#b4b4bb'],n:0}],
events:[
{day:2,title:'Practice',cat:0,time:'19:00',place:'Unit 6'},{day:9,title:'Practice',cat:0,time:'19:00',place:'Unit 6'},{day:12,title:'Photos',cat:2,time:'14:00',place:'Pier 4'},{day:16,title:'Practice',cat:0,time:'19:00',place:'Unit 6'},{day:20,title:'Record guitars',cat:1,time:'13:00',place:'Red Door Studio'},{day:23,title:'Practice',cat:0,time:'19:00',place:'Unit 6'},{day:30,title:'Practice',cat:0,time:'19:00',place:'Unit 6'}],
sheet:`[Verse 1]
G              D/F#
Headlights run along the wall
Em             C
Nobody's home but the kettle's on
G              D/F#
You left a map with a coffee ring
Em          C        D
And every road on it goes to dawn

[Chorus]
C          D       G
It's a long way to morning
C          D         Em
So leave the small light burning
C          D       G
I'm a long way from morning

[Verse 2]
G              D/F#
Radio's fading at the county line
Em             C
I kept your jacket and you kept mine
G              D/F#
Tell me the ending, I'll drive slow
Em          C        D
There's only so far the dark can go

[Bridge]
Am            C
Count the bridges, count the signs
G             D
Every one of them is yours and mine

[Chorus]
C          D       G
It's a long way to morning
C          D         Em
So leave the small light burning
C          D       G
I'm a long way from morning`};
const cat=i=>`--cat:light-dark(${D.categories[i].c})`;

/* ---- state and theme, both in the address: song.html#state=listen&theme=dark ---- */
const at=()=>Object.fromEntries(new URLSearchParams(location.hash.slice(1)));
const STATE=at().state||'';
const setTheme=t=>{if(t)document.documentElement.dataset.theme=t;else delete document.documentElement.dataset.theme};
setTheme(at().theme);
const file=location.pathname.split('/').pop();
const tell=()=>{if(parent!==self)parent.postMessage({at:file,state:STATE},'*')};
addEventListener('message',e=>{if(e.source===parent&&e.data&&'theme'in e.data)setTheme(e.data.theme)});
/** Go to another screen: go('gig.html'), go('gig.html#state=more'). Links between screens do this by themselves. */
const go=to=>{const[f,h='']=to.split('#'),p=new URLSearchParams(h),t=document.documentElement.dataset.theme;if(t)p.set('theme',t);const q=p.toString();const same=(f||file)===file;if(same&&location.hash.slice(1)===q)return location.reload();location.href=(f||file)+(q?'#'+q:'');if(same)location.reload()};
addEventListener('click',e=>{const a=e.target.closest('a[href]');if(!a)return;const h=a.getAttribute('href');if(/^[\w-]+\.html(#|$)/.test(h)){e.preventDefault();go(h)}else if(h==='#'||/^https?:/.test(h))e.preventDefault()});

/* ---- sheets: <dialog class="sheet" id="more">; a button with data-open="more" opens it, data-close closes it ---- */
const openSheet=id=>{const d=document.getElementById(id);if(!d||d.open)return;d.tabIndex=-1;d.showModal();/* never start on the X or on a button that deletes */if(document.activeElement?.matches('.title [data-close],.fullbad,.btn.bad'))d.focus()};
addEventListener('click',e=>{const o=e.target.closest('[data-open]');if(o)return openSheet(o.dataset.open);/* a press on the sheet's own empty edge is not a press outside it */const out=d=>{const r=d.getBoundingClientRect();return e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom};if(e.target.closest('[data-close]')||e.target.matches('dialog.sheet')&&out(e.target))e.target.closest('dialog')?.close()});

/** Fills every <i data-i="name"> inside an element. Call it after adding HTML that uses them. */
const icons=(root=document)=>{for(const e of root.querySelectorAll('i[data-i]'))e.outerHTML=I(e.dataset.i,+e.dataset.s||20)};

/* ---- the top bar and the menu. <body data-tab="gigs" data-shell="in">; shell: in, out (Tools link), open (Log in button), none ---- */
const NAV=[['gigs','ticket','Gigs','gigs.html'],['calendar','calendar','Calendar','calendar.html'],['songs','note','Songs','songs.html'],['originals','disc','Originals','originals.html','Original Songs'],['tools','sliders','Tools','tools.html']];
{const b=document.body,shell=b.dataset.shell||'in',hq=D.hqs[0];
const menu=()=>`<nav class="menu" aria-label="Main">${NAV.map(([k,i,t,h,long])=>`<a href="${h}"${k==b.dataset.tab?' aria-current="page"':''}><span>${I(i,21)}</span>${long?`<span class="short">${t}</span><span class="long">${long}</span>`:`<span>${t}</span>`}</a>`).join('')}</nav>`;
if(shell=='in')b.insertAdjacentHTML('afterbegin',`<header class="top"><button type="button" class="hqb" data-open="hqs" aria-label="${hq.name}. Switch HQ" aria-haspopup="dialog">${hqPhoto(hq)}<span>${hq.name}</span>${I('chevronDown',18)}</button>${innerWidth>=900?menu():''}<a class="me" href="account.html" aria-label="Account"><span>${D.me.name[0]}</span></a></header>${innerWidth<900?menu():''}
<dialog class="sheet" id="hqs" aria-label="Switch HQ"><div class="row title"><h2>Switch HQ</h2><button type="button" class="ib" data-close aria-label="Close">${I('close')}</button></div>${STATE=='switch-hq-failed'?`<p class="err" role="alert">This phone couldn't switch HQ. Free some storage and try again.</p>`:''}<div class="choices">${D.hqs.map((h,i)=>`<button type="button" class="choice" data-close${i?' data-hq="gigs.html"':' aria-current="true"'}>${hqPhoto(h)}<span class="t"><b>${h.name}</b><small>${h.role}</small></span>${i?'':I('check')}</button>`).join('')}${STATE=='switch-hq-deleted'?`<button type="button" class="choice" data-close data-hq="hq-lost.html#state=deleted">${hqPhoto({name:'Attic Tapes'})}<span class="t"><b>Attic Tapes</b><small>Deleted</small></span></button>`:''}<div class="rule"></div><a class="choice" href="hq-new.html">${I('plus')}<span class="t"><b>Create an HQ</b></span></a><a class="choice" href="join-code.html">${I('key')}<span class="t"><b>Join with a code</b></span></a><a class="choice" href="hq.html">${I('people')}<span class="t"><b>Members and invite</b><small>${hq.name}</small></span></a></div></dialog>`);
else if(shell!='none')b.insertAdjacentHTML('afterbegin',`<header class="top"><span class="brand"><span class="ph">${bolt(23)}</span>Stereo Set</span>${shell=='out'?`<a class="btn text" href="tools.html#state=logged-out">${I('sliders',18)}Tools</a>`:'<a class="btn y" href="welcome.html">Log in</a>'}</header>`);
if(shell!='in')document.documentElement.style.setProperty('--tab','0px');
/* the menu sits in a different place on a phone and on desktop */
let wide=innerWidth>=900;addEventListener('resize',()=>{if(shell=='in'&&wide!==innerWidth>=900){wide=!wide;const m=b.querySelector('.menu');wide?b.querySelector('.me').before(m):b.querySelector('.top').after(m)}})}
/* the lights and the crowd of a .scene */
for(const s of document.querySelectorAll('.scene')){s.insertAdjacentHTML('afterbegin',`<svg class="beams" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><path d="M8 0h5l52 100H22zM92 0h-5L35 100h43z" fill="#fff" opacity=".42"/><path d="M47 0h6l34 100H13z" fill="#fff" opacity=".38"/></svg>`);s.insertAdjacentHTML('beforeend',`<svg class="crowd" viewBox="0 0 800 240" preserveAspectRatio="xMidYMin slice" aria-hidden="true"><g fill="#03161e"><g opacity=".45"><path d="M-11 91a15 17 0 1 1 30 0a15 17 0 1 1-30 0M-24 240v-121q0-15 20-15h18q20 0 20 15V240zM39 84a15 17 0 1 1 30 0a15 17 0 1 1-30 0M26 240v-128q0-15 20-15h18q20 0 20 15V240zM91 78a15 17 0 1 1 30 0a15 17 0 1 1-30 0M78 240v-134q0-15 20-15h18q20 0 20 15V240zM135 89a15 17 0 1 1 30 0a15 17 0 1 1-30 0M122 240v-123q0-15 20-15h18q20 0 20 15V240zM185 89a15 17 0 1 1 30 0a15 17 0 1 1-30 0M172 240v-123q0-15 20-15h18q20 0 20 15V240zM234 85a15 17 0 1 1 30 0a15 17 0 1 1-30 0M221 240v-127q0-15 20-15h18q20 0 20 15V240zM281 90a15 17 0 1 1 30 0a15 17 0 1 1-30 0M268 240v-122q0-15 20-15h18q20 0 20 15V240zM331 73a15 17 0 1 1 30 0a15 17 0 1 1-30 0M318 240v-139q0-15 20-15h18q20 0 20 15V240zM392 87a15 17 0 1 1 30 0a15 17 0 1 1-30 0M379 240v-125q0-15 20-15h18q20 0 20 15V240zM439 84a15 17 0 1 1 30 0a15 17 0 1 1-30 0M426 240v-128q0-15 20-15h18q20 0 20 15V240zM483 78a15 17 0 1 1 30 0a15 17 0 1 1-30 0M470 240v-134q0-15 20-15h18q20 0 20 15V240zM534 76a15 17 0 1 1 30 0a15 17 0 1 1-30 0M521 240v-136q0-15 20-15h18q20 0 20 15V240zM588 89a15 17 0 1 1 30 0a15 17 0 1 1-30 0M575 240v-123q0-15 20-15h18q20 0 20 15V240zM641 91a15 17 0 1 1 30 0a15 17 0 1 1-30 0M628 240v-121q0-15 20-15h18q20 0 20 15V240zM685 88a15 17 0 1 1 30 0a15 17 0 1 1-30 0M672 240v-124q0-15 20-15h18q20 0 20 15V240zM736 91a15 17 0 1 1 30 0a15 17 0 1 1-30 0M723 240v-121q0-15 20-15h18q20 0 20 15V240zM788 77a15 17 0 1 1 30 0a15 17 0 1 1-30 0M775 240v-135q0-15 20-15h18q20 0 20 15V240z"/><path d="M84 108l-7-27 4-30M272 115l8-27 -4-30M274 120l-7-27 4-30M572 106l8-27 -4-30M678 118l-7-27 4-30" fill="none" stroke="#03161e" stroke-width="11" stroke-linecap="round" stroke-linejoin="round"/></g><g opacity=".9"><path d="M-26 119a20 23 0 1 1 40 0a20 23 0 1 1-40 0M-44 240v-83q0-20 26-20h24q26 0 26 20V240zM56 125a20 23 0 1 1 40 0a20 23 0 1 1-40 0M38 240v-77q0-20 26-20h24q26 0 26 20V240zM117 140a20 23 0 1 1 40 0a20 23 0 1 1-40 0M99 240v-62q0-20 26-20h24q26 0 26 20V240zM176 134a20 23 0 1 1 40 0a20 23 0 1 1-40 0M158 240v-68q0-20 26-20h24q26 0 26 20V240zM243 123a20 23 0 1 1 40 0a20 23 0 1 1-40 0M225 240v-79q0-20 26-20h24q26 0 26 20V240zM314 141a20 23 0 1 1 40 0a20 23 0 1 1-40 0M296 240v-61q0-20 26-20h24q26 0 26 20V240zM384 116a20 23 0 1 1 40 0a20 23 0 1 1-40 0M366 240v-86q0-20 26-20h24q26 0 26 20V240zM442 138a20 23 0 1 1 40 0a20 23 0 1 1-40 0M424 240v-64q0-20 26-20h24q26 0 26 20V240zM509 135a20 23 0 1 1 40 0a20 23 0 1 1-40 0M491 240v-67q0-20 26-20h24q26 0 26 20V240zM578 142a20 23 0 1 1 40 0a20 23 0 1 1-40 0M560 240v-60q0-20 26-20h24q26 0 26 20V240zM644 132a20 23 0 1 1 40 0a20 23 0 1 1-40 0M626 240v-70q0-20 26-20h24q26 0 26 20V240zM711 137a20 23 0 1 1 40 0a20 23 0 1 1-40 0M693 240v-65q0-20 26-20h24q26 0 26 20V240zM769 126a20 23 0 1 1 40 0a20 23 0 1 1-40 0M751 240v-76q0-20 26-20h24q26 0 26 20V240z"/><path d="M106 165l10-36 -5-40M233 163l-10-36 5-40M492 178l10-36 -5-40M634 172l-10-36 5-40" fill="none" stroke="#03161e" stroke-width="14" stroke-linecap="round" stroke-linejoin="round"/></g></g></svg>`)}
icons();
/* another HQ opens at its Gigs, a deleted one at its own page. It goes through a link, so a page with unsaved changes asks first */
addEventListener('click',e=>{const c=e.target.closest('[data-hq]');if(!c)return;const a=document.createElement('a');a.href=c.dataset.hq;a.hidden=true;document.body.append(a);a.click();a.remove()});
{const s=document.getElementById('hqs'),b=document.querySelector('.hqb');if(s){const say=()=>b.setAttribute('aria-expanded',s.open);say();new MutationObserver(say).observe(s,{attributeFilter:['open']})}}
if(STATE.startsWith('switch-hq'))openSheet('hqs');
/* the bars that can lie over any page: #state=bar-joined, bar-logged-out, bar-not-member, bar-deleted. The page stays as it is until Continue */
{const hq=D.hqs[0],lost={'bar-logged-out':["You've been logged out.",'welcome.html'],'bar-not-member':[`You're no longer in ${hq.name}.`,'hq-lost.html'],'bar-deleted':[`${hq.name} was deleted.`,'hq-lost.html#state=deleted']}[STATE];
if(lost||STATE=='bar-joined')document.querySelector('main').insertAdjacentHTML('beforebegin',lost?`<div class="over lost deep" role="alert">${I('info')}<p>${lost[0]}</p><a class="btn y" href="${lost[1]}">Continue</a></div>`:`<div class="over in">${hqPhoto(hq)}<p role="status">&nbsp;</p>${I('check')}</div>`);/* the words come in after the bar, so they are read out */if(STATE=='bar-joined')setTimeout(()=>{document.querySelector('.over.in p').textContent=`You're in. Welcome to ${hq.name}.`},100)}
tell();

/* ---- a playlist's songs: the same list, words and limit in New gig and in Import Playlist. A track is [title, artist] ---- */
const PL=(()=>{const FITS=100,norm=s=>s.trim().replace(/\s+/g,' ').toLowerCase(),key=t=>norm(t[0])+'|'+norm(t[1]),esc=s=>s.replace(/[&<>"]/g,c=>`&#${c.charCodeAt()};`),n=(k,w='song')=>k+' '+w+(k==1?'':'s');
return{key,
/** One "Title - Artist" per line, split at the last " - " or " – ". */
parse:x=>x.split(/\r?\n/).map(l=>l.trim()).filter(Boolean).map(l=>{const at=Math.max(l.lastIndexOf(' - '),l.lastIndexOf(' – '));return at<0?[l,'']:[l.slice(0,at).trim(),l.slice(at+3).trim()]}),
/** A song that is there twice shows once. */
once:ts=>{const seen=new Set;return ts.filter(t=>!seen.has(key(t))&&seen.add(key(t)))},
link:x=>/^https:\/\/open\.spotify\.com\/([\w-]+\/)?playlist\/\w+/.test(x.trim()),
/** A full page of 100, for the state that shows Spotify's limit. */
hundred:first=>{const a=['Quiet','Paper','Northern','Second','Borrowed','Silver','Early','Lost','Crooked','Little'],b=['Street','Window','Summer','Signal','River','Letter','Engine','Garden','Weekend','Mirror'],by=['Tin Parade','Wren & Alder','Juna Field','Ines Calder'];return[...first,...a.flatMap((x,i)=>b.map((y,j)=>[`${x} ${y}`,by[(i+j)%4]]))].slice(0,100)},
bones:()=>`<div class="list bones">${[62,48,70,55,40,66].map(w=>`<div class="item"><span class="bone" style="width:24px;height:24px"></span><span class="bone" style="width:${w}%"></span></div>`).join('')}</div>`,
/** cover: only when the playlist's picture becomes the gig's photo. */
list:({name,cover,more,tracks,status,off,busy,h='h2'})=>!tracks.length?'':`${name?`<div class="plh">${cover?`<span class="pic">${ART[cover]}</span>`:''}<div class="grow"><${h}>${name}</${h}>${cover?"<p class=\"hint\">This playlist's picture becomes the gig's photo.</p>":''}${more?'<p class="hint">Spotify only shows the first 100 tracks.</p>':''}</div></div>`:''}<ul class="list">${tracks.map(t=>{const s=status(t),k=key(t),lock=s=='in setlist';return`<li><label class="${lock?'in':''}"><input type="checkbox" value="${esc(k)}"${!lock&&!off.has(k)?' checked':''}${lock||busy?' disabled':''}><span class="t"><b>${esc(t[0])}</b>${t[1]?`<small>${esc(t[1])}</small>`:''}</span><span class="tag ${lock?'set':s=='new'?'new':''}">${s}</span></label></li>`}).join('')}</ul>`,
/** What stops a choice that doesn't fit: '' when it does. has = songs in the setlist already. */
full:(ticked,has=0)=>{const left=Math.max(0,FITS-has),over=ticked-left;return over<=0?'':`${has?`Only ${n(left,'more song')} ${left==1?'fits':'fit'} in this setlist.`:`A setlist can hold ${n(FITS)}.`} Untick ${n(over)} to go on.`}}})();

/** A band recording's player. head: a title to show above it (none inside a page that names the song). */
const player=(title,len,o={})=>`<section class="player deep ${o.float?'float':''}" aria-label="${o.float?'Now playing':'Recording'}">${title?`<div class="r1">${o.href?`<a class="el" href="${o.href}">${title}</a>`:`<b class="el">${title}</b>`}<button type="button" class="ib" data-stop aria-label="Stop and close player">${I('close',18)}</button></div>`:''}<div class="r2"><button type="button" class="play" data-toggle aria-label="Pause">${I('pause',18)}</button><span class="tm">1:12</span><input type="range" class="grow" min="0" max="100" value="32" aria-label="Position"><span class="tm">${len}</span><button type="button" class="ib" data-mute aria-label="Mute">${I('volume',18)}</button><input type="range" class="vol" min="0" max="100" value="80" aria-label="Volume">${title?'':`<button type="button" class="ib" data-stop aria-label="Stop and close player">${I('close',18)}</button>`}</div></section>`;
addEventListener('click',e=>{const p=e.target.closest('.player');if(!p)return;const b=e.target.closest('button');if(!b)return;
if('stop'in b.dataset){p.remove();document.body.classList.remove('playing')}
if('toggle'in b.dataset){const on=b.ariaLabel=='Pause';b.ariaLabel=on?'Resume':'Pause';b.innerHTML=I(on?'play':'pause',18)}
if('mute'in b.dataset){const on=b.ariaLabel=='Mute';b.ariaLabel=on?'Unmute':'Mute';b.innerHTML=I(on?'muted':'volume',18)}});

/* ---- a recording that goes on while you do something else: the state "recording-on" shows it on any screen. Over a page with Save at the bottom of a phone it is one line on top of that bar ---- */
{const root=document.documentElement,px=(n,v)=>root.style.setProperty(n,Math.round(v)+'px');
const place=()=>{const c=document.querySelector('.player.float'),menu=document.querySelector('.menu'),end=menu?.offsetHeight&&getComputedStyle(menu).position=='fixed'?menu.getBoundingClientRect().top:innerHeight;
const bar=[...document.querySelectorAll('.dock,.savebar,.send,.pb')].find(e=>e.offsetHeight&&getComputedStyle(e).position=='fixed');
const slim=!!c&&!!bar&&!bar.matches('.pb');document.body.classList.toggle('slim',slim);
/* one line: Pause, the name, the time and the X, also in the order of the Tab key */
if(c){const[r1,r2]=c.children,t=c.querySelector('[data-toggle]'),tm=c.querySelector('.tm');if(slim!=(t.parentElement==r1)){if(slim){r1.prepend(t);r1.lastElementChild.before(tm)}else r2.prepend(t,tm)}}
px('--bar',c&&bar?Math.max(0,end-bar.getBoundingClientRect().top):0);px('--card',c?c.offsetHeight:0)};
const watch=new ResizeObserver(place);
addEventListener('load',()=>{if(STATE=='recording-on'){document.body.insertAdjacentHTML('beforeend',player('Glass Harbour','4:12',{float:true,href:'song.html#state=recording'}));document.body.classList.add('playing')}
for(const e of document.querySelectorAll('.dock,.savebar,.send,.pb'))watch.observe(e);new MutationObserver(place).observe(document.body,{childList:true});place()});
addEventListener('resize',place);document.addEventListener('transitionend',place)}
