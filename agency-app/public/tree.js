/* Draws an agent's work as a living tree of light. Every leaf has its own threads, and they run all the way down the trunk.
   It draws only what Trail gives it. */
const Tree=(()=>{
const HUE=['#ffd45e','#5fe3b0','#6cc6ff','#ff9d5c','#c9a2ff','#8be36b','#ff8fb8','#4fe0e0'],RED='#ff5a4f',DIM='#7f8fa6',TAU=Math.PI*2;
const ease=t=>1-Math.pow(1-t,3),clamp=(v,a,b)=>v<a?a:v>b?b:v,mix=(a,b,t)=>a+(b-a)*t;
const rnd=s=>{let h=2166136261;for(const c of s)h=Math.imul(h^c.charCodeAt(0),16777619);return()=>((h=Math.imul(h^h>>>15,2246822507)+0x6d2b79f5|0)>>>0)/4294967296};
function create(cv,{pick,still}){
  const g=cv.getContext('2d'),gl=document.createElement('canvas'),q=gl.getContext('2d');let W=1,H=1,R=1,nodes=new Map(),root=null,live=false,raf=0,last=0,cost=0,quality=1,cam={x:0,y:0,z:1},goal={x:0,y:0,z:1},own=false,sel=null,dirty=true,boxes=[],t0=performance.now(),inset={t:0,b:0},leaves=[];
  const size=()=>{const r=cv.getBoundingClientRect();W=Math.max(1,r.width);H=Math.max(1,r.height);R=Math.min(devicePixelRatio||1,W<700?2:1.6);cv.width=W*R;cv.height=H*R;gl.width=Math.ceil(W/5);gl.height=Math.ceil(H/5);layout();dirty=true;wake()};
  /* Where everything grows: roots below, a trunk, and a crown that opens as wide as the work needs. */
  function layout(){if(!root)return;const top=inset.t,h=H-inset.t-inset.b,cx=W/2,tall=W<700,rx=Math.min(W*(tall?.42:.4),h*.95),base=top+h*.9,fork=top+h*(tall?.66:.68),ry=h*(tall?.5:.52);
    const kids=id=>[...nodes.values()].filter(n=>n.p==id&&n.k!='out'&&n.k!='in');const walk=(n,d)=>{n.d=d;n.c=kids(n.id);n.c.forEach(c=>walk(c,d+1))};root.c=kids('root');root.c.forEach(c=>walk(c,1));
    leaves=[];const col=n=>{n.c.length?n.c.forEach(col):leaves.push(n)};root.c.forEach(col);const deep=Math.max(2,...leaves.map(l=>l.d)),N=leaves.length,A=clamp(.5+N*.13,.55,tall?1.62:1.75);
    /* a small gap between branches */
    let slots=0;leaves.forEach((l,i)=>{let a=l,b=leaves[i-1];while(a&&a.p!='root')a=nodes.get(a.p);while(b&&b.p!='root')b=nodes.get(b.p);if(b&&a!=b)slots+=.7;l.s=slots;slots+=1});const span=Math.max(.001,slots-1);
    const ang=n=>{if(!n.c.length)n.ta=N>1?mix(-A,A,n.s/span):0;else{n.c.forEach(ang);n.ta=n.c.reduce((s,c)=>s+c.ta,0)/n.c.length}};root.c.forEach(ang);
    const put=n=>{const f=n.d/deep,i=leaves.indexOf(n),st=i<0?0:(i%3-1)*(N>14?.075:.03),r=clamp(.16+.84*f,0,1)+st-(n.c.length?0:.03);n.tx=cx+Math.sin(n.ta)*rx*r*(1+.05*Math.abs(Math.sin(n.ta)));n.ty=fork-Math.cos(n.ta)*ry*r*.9-r*h*.045;n.c.forEach(put)};root.c.forEach(put);
    const ins=[...nodes.values()].filter(n=>n.k=='in');ins.forEach((n,i)=>{const u=ins.length>1?i/(ins.length-1)*2-1:0;n.tx=cx+u*rx*(tall?.86:.72);n.ty=base+h*(.055-.035*Math.abs(u))+(tall&&ins.length>3&&i%2?h*.045:0);n.ta=Math.PI});
    root.tx=cx;root.ty=fork;root.bx=cx;root.by=base-h*.05;const out=nodes.get('out');if(out){out.tx=cx;out.ty=top+h*.055;out.ta=0;out.d=deep+1;out.c=[]}
    for(const n of nodes.values())if(n.x==null){const p=n.p&&n.p!='root'?nodes.get(n.p):null;n.x=p?.x??n.tx;n.y=p?.y??(n.k=='in'?n.ty:fork);n.a=p?.a??n.ta}
    const total=(tall?130:230),per=clamp(Math.round(total/Math.max(1,N)),3,26);const w=clamp(16+N*3,22,tall?44:76);let k=0;
    for(const l of leaves){const path=[];let n=l;while(n){path.unshift(n);n=n.p=='root'?null:nodes.get(n.p)}l.path=path;const f=rnd(l.id);l.str=Array.from({length:per},(_,i)=>{const lane=N*per>1?(k++/(N*per-1)*2-1):0;return{lane:(lane+(f()-.5)*.7)*w/2,ph:f()*TAU,sp:.35+f()*.5,am:.6+f()*1.5,own:(f()-.5)*(path.length>1?13:16),pu:f()}});let a=l;while(a.p!='root')a=nodes.get(a.p);const few=root.c.length<4,m=few&&path[1]?a.c.indexOf(path[1]):0,h=HUE[(root.c.indexOf(a)*(few?3:1)+m)%HUE.length];path.forEach((x,i)=>{if(i||!few||!m)x.hue=h});l.hue=h}
    root.ins=ins;root.w=w
  }
  /* One point of the curve from a to b, leaving a along its direction and arriving at b along its own. */
  const curve=(ax,ay,aa,bx,by,ba,t,o)=>{const L=Math.hypot(bx-ax,by-ay)*.45,u=1-t,c1x=ax+Math.sin(aa)*L,c1y=ay-Math.cos(aa)*L,c2x=bx-Math.sin(ba)*L*.8,c2y=by+Math.cos(ba)*L*.8,b0=u*u*u,b1=3*u*u*t,b2=3*u*t*t,b3=t*t*t;
    const dx=3*u*u*(c1x-ax)+6*u*t*(c2x-c1x)+3*t*t*(bx-c2x),dy=3*u*u*(c1y-ay)+6*u*t*(c2y-c1y)+3*t*t*(by-c2y),m=Math.hypot(dx,dy)||1;o.x=b0*ax+b1*c1x+b2*c2x+b3*bx;o.y=b0*ay+b1*c1y+b2*c2y+b3*by;o.nx=-dy/m;o.ny=dx/m;return o};
  const o={x:0,y:0,nx:0,ny:0};
  const trunkA=0;
  function strand(c,l,s,time,upto,fromNode,stem){/* adds one thread, from the ground to leaf l, to the open path */
    const sway=(d,y)=>still?0:Math.sin(time*s.sp+s.ph+y*.011)*s.am*d;let first=true;const ins=root.ins||[],from=ins.length&&!fromNode?ins[Math.min(ins.length-1,Math.floor((s.lane/(root.w||1)+.5)*ins.length))]||ins[0]:null;const pt=(x,y)=>{first?c.moveTo(x,y):c.lineTo(x,y);first=false};
    const rg=root.g;if(!fromNode){if(from){const x1=root.bx+s.lane,ex=(s.pu-.5)*16;for(let i=0;i<9;i++){const t=i/9;if(t>from.g)return;const u=1-t,y=u*u*(from.y-8)+2*u*t*(root.by+16)+t*t*root.by;pt(u*u*from.x+2*u*t*(mix(from.x,x1,.3))+t*t*x1+Math.sin(t*Math.PI)*ex+sway(.8*Math.sin(t*Math.PI),y),y)}}
      for(let i=0;i<=12;i++){const t=i/12;if(t>rg)break;const b=Math.sin(t*Math.PI),y=mix(root.by,root.ty,t),pinch=1-.26*b,tw=1+Math.sin(t*5+s.ph)*.3*b;pt(root.tx+s.lane*pinch*tw+sway(1.2,y)+Math.sin(t*4+s.ph)*b*2.2,y)}if(rg<1||stem)return}
    let px=root.tx,py=root.ty,pa=trunkA,pw=s.lane;const P=l.path;for(let j=0;j<P.length;j++){const n=P[j],end=j==P.length-1,w=end?s.own*.12:s.lane*.25*(1-j/P.length)+s.own*.5;if(fromNode&&j<P.indexOf(fromNode)){px=n.x;py=n.y;pa=n.a;pw=w;continue}
      const M=j?10:15,G=Math.min(n.g,upto??1);for(let i=j&&!first?1:0;i<=M;i++){const t=Math.min(i/M,G);curve(px,py,pa,n.x,n.y,n.a,t,o);const off=mix(pw,w,t)+Math.sin(t*Math.PI)*s.own*.9+sway(1+j*.8,o.y);pt(o.x+o.nx*off,o.y+o.ny*off);if(i/M>=G)break}
      if(G<1)return;px=n.x;py=n.y;pa=n.a;pw=w}}
  function scene(c,time,wide){c.lineCap='round';c.lineJoin='round';const by={};for(const l of leaves){const k=l.st=='drop'?'drop':l.st=='dim'?'dim':'ok',b=l.hue;(by[b+k]??={k,b,l:[]}).l.push(l)}
    const step=quality<.5?3:quality<.8?2:1,all=leaves.reduce((t,l)=>t+l.str.length,0)/step,thin=clamp(30/Math.max(1,all),.12,.6);
    /* the trunk holds every thread, so each one is fainter there and the colours stay */
    for(const v of Object.values(by)){c.strokeStyle=v.b;c.globalAlpha=wide?thin*.4:thin;c.lineWidth=wide||1;c.beginPath();for(const l of v.l)l.str.forEach((s,i)=>(i>>1)%step==0&&strand(c,l,s,time,1,null,true));c.stroke()}
    /* roots: what the agent was given */
    if(!leaves.length){c.strokeStyle='#ffd45e';c.globalAlpha=wide?.4:.6;c.lineWidth=wide||.9;c.beginPath();const f=rnd('t');for(let i=0;i<34;i+=step)strand(c,{path:[]},{lane:(i/33-.5)*16,ph:f()*TAU,sp:.4+f()*.4,am:.8+f(),own:0,pu:f()},time);c.stroke()}
    c.strokeStyle='#9fb4c9';for(const n of nodes.values())if(false){c.globalAlpha=wide?.22:.34;c.lineWidth=wide||.8;c.beginPath();const f=rnd(n.id);for(let i=0;i<7;i+=step){const e=(f()-.5)*13,ph=f()*TAU,sw=still?0:Math.sin(time*.5+ph)*1.6;for(let j=0;j<=10;j++){const t=Math.min(j/10,n.g),u=1-t,mx=mix(n.x,root.bx,.12),x=u*u*n.x+2*u*t*mx+t*t*(root.bx+e*1.3),y=u*u*(n.y-9)+2*u*t*(root.by+22)+t*t*root.by;j?c.lineTo(x+Math.sin(t*Math.PI)*(e+sw),y):c.moveTo(x+Math.sin(t*Math.PI)*(e+sw),y)}}c.stroke()}
    for(const v of Object.values(by)){c.strokeStyle=v.b;const n0=v.k=='ok'?1:v.k=='dim'?.62:.6;for(let part=0;part<2;part++){c.beginPath();for(const l of v.l)l.str.forEach((s,i)=>{if(i%2==part&&(i>>1)%step==0&&root.g>=1)strand(c,l,s,time,1,l.path[0])});c.globalAlpha=(wide?.42:part?.34:.6)*n0;c.lineWidth=wide||(part?.7:1.05);c.stroke()}}
    /* left out: the last stretch burns red and stops short */
    for(const n of nodes.values())if(n.st=='drop'&&n.k!='in'&&n.g>.4){c.strokeStyle=RED;c.globalAlpha=(wide?.5:.85)*clamp((n.g-.4)*2,0,1);c.lineWidth=wide||1.3;c.beginPath();for(const l of leaves)if(l.path.includes(n))l.str.forEach((s,i)=>i%(2*step)==0&&strand(c,l,s,time,1,n));c.stroke()}
    /* what was kept flows on into what was delivered */
    const z=nodes.get('out');if(z&&z.g>0){for(const l of leaves)if(l.st=='ok'){c.strokeStyle=l.hue;c.globalAlpha=wide?.3:.42;c.lineWidth=wide||.8;c.beginPath();const side=l.x<z.x?-1:1;l.str.slice(0,quality<.6?1:3).forEach((s,k)=>{for(let j=0;j<=14;j++){const t=Math.min(j/14,z.g);curve(l.x,l.y,l.a*.75,z.x,z.y,side*-.9,t,o);const off=Math.sin(t*Math.PI)*(s.own*1.3+(still?0:Math.sin(time*s.sp+s.ph)*2));j?c.lineTo(o.x+o.nx*off,o.y+o.ny*off):c.moveTo(o.x+o.nx*off,o.y+o.ny*off)}});c.stroke()}}
    c.globalAlpha=1}
  /* small lights that climb the threads while the agent works */
  function pulses(c,time){if(still)return;const n=live?26:12;c.fillStyle='#fff';for(let i=0;i<n&&leaves.length;i++){const l=leaves[(i*7+Math.floor(time*.22+i*.37))%leaves.length];if(l.st=='drop'&&i%2)continue;const u=(time*(live?.22:.1)+i*.37)%1,P=l.path.length+1,at=u*P,j=Math.floor(at),t=at-j;if(root.g<1)continue;let x,y;if(!j){y=mix(root.by,root.ty,t);x=root.tx+(l.str[0].lane)*.7}else{const m=l.path[j-1],b=l.path[j-2];if(!m||m.g<t)continue;curve(b?b.x:root.tx,b?b.y:root.ty,b?b.a:0,m.x,m.y,m.a,t,o);x=o.x;y=o.y}c.globalAlpha=.9*Math.sin(u*Math.PI);c.beginPath();c.arc(x,y,1.7,0,TAU);c.fill()}
    /* the growing tip: shown only while the agent is thinking or searching */
    if(live){const e=leaves.filter(l=>l.st=='live'||l.path[0]?.st=='live').at(-1),x=e?e.x:root.tx,y=e?e.y:root.ty,b=.5+.5*Math.sin(time*3);c.globalAlpha=.9;c.strokeStyle='#fff';c.lineWidth=1.2;for(const k of [0,1]){const r=(time*.7+k*.5)%1;c.globalAlpha=(1-r)*.7;c.beginPath();c.arc(x,y,5+r*24,0,TAU);c.stroke()}c.globalAlpha=1;c.beginPath();c.arc(x,y,3+b*1.6,0,TAU);c.fill();
      if(!root.c.length){c.strokeStyle='#ffd45e';for(let i=0;i<9;i++){const a=(i-4)*.2+Math.sin(time*.6+i)*.12,L=H*.1*(.55+.45*Math.sin(time*.8+i*1.7));c.globalAlpha=.5;c.lineWidth=.9;c.beginPath();for(let k=0;k<=8;k++){const t=k/8;curve(root.tx,root.ty,0,root.tx+Math.sin(a)*L,root.ty-Math.cos(a)*L,a*1.5,t,o);k?c.lineTo(o.x,o.y):c.moveTo(o.x+(i-4)*1.2,o.y)}c.stroke()}}}
    c.globalAlpha=1}
  const F=(w,s)=>`${w} ${s}px Overpass, "Helvetica Neue", Arial, sans-serif`;
  const cutTo=(t,w)=>{if(g.measureText(t).width<=w)return t;let a=0,b=t.length;while(a<b){const m=a+b+1>>1;g.measureText(t.slice(0,m)+'…').width<=w?a=m:b=m-1}return t.slice(0,a).trimEnd()+'…'};
  const S=(x,y)=>[(x-W/2-cam.x)*cam.z+W/2,(y-H/2-cam.y)*cam.z+H/2];
  /* Names are drawn at reading size whatever the zoom, most important first, and only where there is room. */
  function names(){boxes=[];const order=[...nodes.values()].filter(n=>n!=root&&n.g>.55);const rank=n=>n==sel?0:n.k=='out'?1:n.k=='in'?2:n.d==1?3:n.st=='ok'&&n.k=='result'?4:n.st=='drop'?5:n.k=='site'?6:7;order.sort((a,b)=>rank(a)-rank(b));const hit=[];const big=W>700;
    for(const n of order){const [x,y]=S(n.x,n.y),c=n.st=='drop'?RED:n.k=='out'?'#ffe9a8':n.k=='in'?'#9fb4c9':n.st=='dim'?DIM:n.hue||'#fff',r=(n.k=='out'?6.5:n.d==1?4.6:3.4)*Math.min(1.5,Math.sqrt(cam.z));if(x<-60||x>W+60||y<-30||y>H+30)continue;
      g.globalAlpha=clamp((n.g-.55)*3,0,1);g.fillStyle=c;g.beginPath();if(n.st=='drop'&&!n.c?.length){g.strokeStyle=RED;g.lineWidth=2;g.moveTo(x-r,y-r);g.lineTo(x+r,y+r);g.moveTo(x+r,y-r);g.lineTo(x-r,y+r);g.stroke()}else{g.arc(x,y,r,0,TAU);if(n.st=='dim'&&n.d>1){g.fillStyle='#0b1220';g.fill();g.strokeStyle=c;g.lineWidth=1.6;g.stroke()}else g.fill()}
      if(n==sel){g.strokeStyle='#fff';g.lineWidth=2;g.beginPath();g.arc(x,y,r+6,0,TAU);g.stroke()}
      boxes.push([n,x,y]);const fs=n.k=='out'?16:n.d==1?14.5:13,mw=(n.k=='out'?Math.min(420,W*.8):n==sel?230:n.d==1?(big?190:118):n.k=='in'?(big?170:96):(big?165:104))*Math.min(1.5,Math.max(1,cam.z*.75));g.font=F(n.d==1||n.k=='out'?800:600,fs);const t=cutTo(n.k=='site'&&!big&&cam.z<1.6?n.sub||n.label:n.label,mw),w=g.measureText(t).width,side=Math.sin(n.a||0),up=n.k=='out'||n.k=='in';
      const spots=up?[[x-w/2,n.k=='in'?y+18:y-14],[x-w/2,n.k=='in'?y+18:y+24]]:side>.25?[[x+r+6,y+5],[x-w/2,y-r-7],[x-w-r-6,y+5]]:side<-.25?[[x-w-r-6,y+5],[x-w/2,y-r-7],[x+r+6,y+5]]:[[x-w/2,y-r-7],[x+r+6,y+5],[x-w-r-6,y+5]];
      for(let [lx,ly] of spots){if(up||n==sel)lx=clamp(lx,8,W-w-8);if(lx<6||lx+w>W-6||ly<inset.t+6&&n.k!='out')continue;const b=[lx-4,ly-fs,lx+w+4,ly+5];if(n!=sel&&hit.some(h=>b[0]<h[2]&&b[2]>h[0]&&b[1]<h[3]&&b[3]>h[1]))continue;hit.push(b);g.lineWidth=4;g.strokeStyle='#070b14';g.lineJoin='round';g.strokeText(t,lx,ly);g.fillStyle=n.st=='drop'?'#ff9a92':n.st=='dim'?'#a9b6c9':n.k=='in'?'#b9c8d8':'#f6f8fb';g.fillText(t,lx,ly);break}}
    g.globalAlpha=1}
  function draw(now){const time=Math.max(0,(now-t0)/1000),dt=Math.min(.05,(now-last)/1000||.016);last=now;let moving=false;const k=still?1:1-Math.exp(-dt*5);
    for(const n of nodes.values()){if(n!=root){for(const [a,b] of [['x','tx'],['y','ty'],['a','ta']]){if(Math.abs(n[b]-n[a])>.01){n[a]=mix(n[a],n[b],k);moving=true}}const par=n.k=='in'?null:n.k=='out'?{g:Math.min(1,...leaves.map(l=>l.g))}:n.p=='root'?root:nodes.get(n.p);if(n.g<1&&(!par||par.g>=.98)){n.g=still?1:Math.min(1,n.g+dt/(n.k=='out'?1.4:.75));moving=true}}else if(root.g<1){root.g=still?1:Math.min(1,root.g+dt/.8);moving=true}}
    for(const a of ['x','y','z'])if(Math.abs(goal[a]-cam[a])>.001){cam[a]=still?goal[a]:mix(cam[a],goal[a],own?1:k);moving=true}
    const T=(c,s)=>{c.setTransform(s*cam.z,0,0,s*cam.z,s*(W/2-(W/2+cam.x)*cam.z),s*(H/2-(H/2+cam.y)*cam.z))};
    q.setTransform(1,0,0,1,0,0);q.globalCompositeOperation='source-over';q.clearRect(0,0,gl.width,gl.height);q.globalCompositeOperation='lighter';T(q,gl.width/W);scene(q,time,5.5/Math.sqrt(cam.z));
    g.setTransform(1,0,0,1,0,0);g.globalCompositeOperation='source-over';g.globalAlpha=1;g.fillStyle='#070b14';g.fillRect(0,0,cv.width,cv.height);g.globalCompositeOperation='lighter';g.imageSmoothingEnabled=true;g.imageSmoothingQuality='high';g.globalAlpha=.5;g.drawImage(gl,0,0,cv.width,cv.height);g.globalAlpha=1;T(g,R);scene(g,time);pulses(g,time);
    g.globalCompositeOperation='source-over';g.setTransform(R,0,0,R,0,0);names();return moving}
  function frame(now){raf=0;if(!root||document.hidden){return}if(now-last<(cost>9?31:15))return void(raf=requestAnimationFrame(frame));const a=performance.now(),m=draw(now);const c=performance.now()-a;cost=cost?cost*.9+c*.1:c;if(cost>20&&quality>.35)quality-=.02;dirty=false;if(!still||m||dirty)raf=requestAnimationFrame(frame)}
  const wake=()=>{if(!raf)raf=requestAnimationFrame(frame)};
  /* hands */
  const off=new AbortController(),on={signal:off.signal};const P=new Map();let moved=0;const zoom=(f,x,y)=>{const z=clamp(goal.z*f,1,6),wx=(x-W/2)/goal.z+goal.x,wy=(y-H/2)/goal.z+goal.y;goal.z=z;goal.x=wx-(x-W/2)/z;goal.y=wy-(y-H/2)/z;fence();wake()};
  const fence=()=>{const m=1-1/goal.z;goal.x=clamp(goal.x,-W/2*m-W*.1*(goal.z>1),W/2*m+W*.1*(goal.z>1));goal.y=clamp(goal.y,-H/2*m-H*.08*(goal.z>1),H/2*m+H*.08*(goal.z>1))};
  const at=e=>{const r=cv.getBoundingClientRect();return[e.clientX-r.left,e.clientY-r.top]};
  cv.addEventListener('pointerdown',e=>{cv.setPointerCapture?.(e.pointerId);P.set(e.pointerId,at(e));if(P.size==1)moved=0;own=true},on);
  cv.addEventListener('pointermove',e=>{const p=P.get(e.pointerId);if(!p)return;const n=at(e);if(P.size==1){moved+=Math.hypot(n[0]-p[0],n[1]-p[1]);if(moved>6){goal.x-=(n[0]-p[0])/goal.z;goal.y-=(n[1]-p[1])/goal.z;fence()}}else{const o2=[...P].find(([i])=>i!=e.pointerId)[1],d0=Math.hypot(p[0]-o2[0],p[1]-o2[1]),d1=Math.hypot(n[0]-o2[0],n[1]-o2[1]);moved=99;zoom(d1/(d0||1),(n[0]+o2[0])/2,(n[1]+o2[1])/2)}P.set(e.pointerId,n);wake()},on);
  const up=e=>{if(!P.has(e.pointerId))return;const p=P.get(e.pointerId);P.delete(e.pointerId);if(!P.size)own=false;if(e.type=='pointerup'&&moved<=6){let b=null,bd=30;for(const [n,x,y] of boxes){const d=Math.hypot(x-p[0],y-p[1]);if(d<bd){bd=d;b=n}}sel=b;pick(b);wake()}};
  cv.addEventListener('pointerup',up,on);cv.addEventListener('pointercancel',up,on);cv.addEventListener('wheel',e=>{e.preventDefault();zoom(Math.exp(-e.deltaY*.0016),...at(e))},{passive:false,...on});
  const ro=new ResizeObserver(size);ro.observe(cv);const vis=()=>!document.hidden&&wake();document.addEventListener('visibilitychange',vis);
  return{set(list,isLive,pad,fresh){if(fresh){nodes=new Map();root=null;sel=null;goal={x:0,y:0,z:1};cam={x:0,y:0,z:1}}live=isLive;inset=pad;if(!root){root={id:'root',k:'root',g:0,c:[]};nodes.set('root',root)}const ids=new Set(list.map(n=>n.id));for(const id of nodes.keys())if(id!='root'&&!ids.has(id))nodes.delete(id);for(const n of list){const h=nodes.get(n.id);h?Object.assign(h,n):nodes.set(n.id,{...n,g:0,c:[]})}if(sel&&!nodes.has(sel.id)){sel=null;pick(null)}else if(sel)pick(sel);layout();wake()},
    zoom:f=>zoom(f,W/2,H/2),fit(){goal={x:0,y:0,z:1};wake()},select(id){sel=nodes.get(id)||null;pick(sel);wake()},stop(){off.abort();cancelAnimationFrame(raf);raf=1;root=null;ro.disconnect();document.removeEventListener('visibilitychange',vis)},
    /* for tests */ step(ms){let t=last||performance.now();for(let i=0;i<ms/40;i++){t+=40;draw(t)}},stat:()=>({cost,quality,nodes:nodes.size,leaves:leaves.length})}}
return{create}})();
export { Tree };
