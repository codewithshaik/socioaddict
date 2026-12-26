import * as T from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';

/* Rooms sit on a 3 by 3 grid. Work snakes through them, so every handoff is next door. */
export const ROOMS=[['Command',0,0,'#4a5568'],['Research',1,0,'#e5383b'],['Strategy',2,0,'#2f9e56'],['Creative',2,1,'#2273f0'],['Video',1,1,'#f5831f'],['Quality',0,1,'#8e44c8'],['You',0,2,'#ffd21f'],['Publishing',1,2,'#e0478c'],['Growth',2,2,'#0f9f93']].map(([id,x,y,c],n)=>({id,n,x:(x-1)*9,z:(y-1)*9,c}));
const R=Object.fromEntries(ROOMS.map(r=>[r.id,r])),SIZE=8.7;
const SEATS={1:[[0,-1.5]],2:[[-1.95,-1.5],[1.95,-1.5]],3:[[-2.75,-1.7],[0,-1.7],[2.75,-1.7]],4:[[-2.75,-2.3],[0,-2.3],[2.75,-2.3],[-1.4,.35]],5:[[-2.75,-2.3],[0,-2.3],[2.75,-2.3],[-1.4,.35],[1.4,.35]]};
const SKIN=['#f0c39c','#8d5a3b','#c98d62','#5f3a28','#e2ab7f'],HAIR=['#22191a','#4a2f1f','#0f0f14','#7a4a24','#2d2a3a'];

export function create(el,{agents,pick,moved}){
const gl=new T.WebGLRenderer({antialias:true,powerPreference:'high-performance'});gl.setPixelRatio(Math.min(devicePixelRatio,innerWidth<760?1.75:2));gl.shadowMap.enabled=true;gl.shadowMap.type=T.PCFShadowMap;el.prepend(gl.domElement);
gl.domElement.setAttribute('aria-hidden','true');
const scene=new T.Scene(),cam=new T.PerspectiveCamera(32,1,.5,220),ctl=new OrbitControls(cam,gl.domElement);
Object.assign(ctl,{enableDamping:true,dampingFactor:.09,minPolarAngle:.25,maxPolarAngle:1.28,minDistance:3.5,maxDistance:95,enablePan:true,screenSpacePanning:false,rotateSpeed:.55});
const hemi=new T.HemisphereLight('#ffffff','#b9b4a8',1.5),sun=new T.DirectionalLight('#fff4de',2.5);sun.position.set(-13,24,15);sun.castShadow=true;sun.shadow.mapSize.set(2048,2048);Object.assign(sun.shadow.camera,{left:-19,right:19,top:19,bottom:-19,near:1,far:60});sun.shadow.bias=-.0006;sun.shadow.normalBias=.03;scene.add(hemi,sun);

/* ---- still things: merged into one mesh with colours on the corners ---- */
const parts=[];const tint=(g,c)=>{g=g.index?g.toNonIndexed():g;const k=new T.Color(c),n=g.attributes.position.count,a=new Float32Array(n*3);for(let i=0;i<n;i++)a.set([k.r,k.g,k.b],i*3);g.setAttribute('color',new T.BufferAttribute(a,3));g.deleteAttribute('uv');return g};
const put=(g,c,x,y,z,ry=0,rx=0)=>{if(rx)g.rotateX(rx);if(ry)g.rotateY(ry);g.translate(x,y,z);parts.push(tint(g,c))};
const box=(w,h,d,c,x,y,z,ry,rx)=>put(new T.BoxGeometry(w,h,d),c,x,y,z,ry,rx);
const soft=(w,h,d,c,x,y,z,ry,rx,r=.06)=>put(new RoundedBoxGeometry(w,h,d,2,Math.min(r,w/2.1,h/2.1,d/2.1)),c,x,y,z,ry,rx);
const cyl=(r1,r2,h,c,x,y,z,s=18)=>put(new T.CylinderGeometry(r1,r2,h,s),c,x,y,z);
const ball=(r,c,x,y,z)=>put(new T.IcosahedronGeometry(r,2),c,x,y,z);
const WHITE='#f7f5f0',WOOD='#d9b48a',DARK='#22252b',WALL='#f1eee7';
const plant=(x,z,s=1)=>{cyl(.22*s,.17*s,.4*s,'#e9e4d8',x,.2*s,z);for(let i=0;i<7;i++){const a=i*2.4,l=.5+(i%3)*.17;put(new T.ConeGeometry(.12*s,l*2*s,5),i%2?'#2e8b57':'#46a56b',x+Math.cos(a)*.17*s,(.4+l*.8)*s,z+Math.sin(a)*.17*s,a,0)}};
box(28.6,.5,28.6,'#d8d3c7',0,-.42,0);
for(const r of ROOMS){const {x,z,c}=r;box(SIZE,.14,SIZE,c,x,-.07,z);box(9.0,.1,9.0,'#e9e5db',x,-.13,z)}
/* Tall walls at the back and left, low ones between rooms with a doorway wherever work passes. */
const joined=new Set(ROOMS.slice(0,-1).map((r,i)=>[r.id,ROOMS[i+1].id].sort().join()));
const wallX=(x0,x1,z,h,c=WALL)=>box(x1-x0,h,.18,c,(x0+x1)/2,h/2,z),wallZ=(z0,z1,x,h,c=WALL)=>box(.18,h,z1-z0,c,x,h/2,(z0+z1)/2);
wallX(-13.6,13.6,-13.5,2.7);wallZ(-13.5,13.5,-13.5,2.7);wallX(-13.6,13.6,13.5,.35);wallZ(-13.5,13.5,13.5,.35);
for(const a of ROOMS)for(const b of ROOMS){if(b.x==a.x+9&&b.z==a.z){const X=a.x+4.5,o=joined.has([a.id,b.id].sort().join());if(o){wallZ(a.z-4.5,a.z+.7,X,.95);wallZ(a.z+2.7,a.z+4.5,X,.95)}else wallZ(a.z-4.5,a.z+4.5,X,.95)}
  if(b.z==a.z+9&&b.x==a.x){const Z=a.z+4.5,o=joined.has([a.id,b.id].sort().join());if(o){wallX(a.x-4.5,a.x-1,Z,.95);wallX(a.x+1,a.x+4.5,Z,.95)}else wallX(a.x-4.5,a.x+4.5,Z,.95)}}

/* ---- room furniture ---- */
{let {x,z}=R.Command;soft(4.6,2,.14,DARK,x,1.75,z-4.25);plant(x-3.6,z+3.5,1.2);cyl(1,1,.09,WHITE,x+2.3,.78,z+2.5,28);cyl(.09,.3,.76,DARK,x+2.3,.38,z+2.5);for(let i=0;i<3;i++){const a=i*2.1+.4;cyl(.26,.26,.09,R.Command.c,x+2.3+Math.cos(a)*1.45,.48,z+2.5+Math.sin(a)*1.45);cyl(.05,.18,.44,DARK,x+2.3+Math.cos(a)*1.45,.22,z+2.5+Math.sin(a)*1.45)}
({x,z}=R.Research);for(const q of [-3,0,3]){soft(2.5,2.3,.4,WOOD,x+q,1.2,z-4.18);for(let s=0;s<3;s++){box(2.3,.56,.1,'#8f6e4a',x+q,.52+s*.68,z-3.97);for(let i=0;i<9;i++)box(.15+(i%3)*.03,.36+((i*7+s)%4)*.05,.2,['#e5383b','#f7f5f0','#22252b','#ffd21f','#2273f0'][(i*3+s+q+3)%5],x+q-1+i*.24,.46+s*.68+((i*7+s)%4)*.025,z-3.92)}}cyl(.08,.34,.6,DARK,x-3.5,.3,z+3.3);ball(.46,'#5fa8e8',x-3.5,1.02,z+3.3);plant(x+3.6,z+3.5);
({x,z}=R.Strategy);soft(5.2,1.9,.12,WHITE,x,1.65,z-4.28);['#ffd21f','#e0478c','#2273f0','#ffd21f','#f5831f','#2f9e56','#ffd21f','#e0478c'].forEach((c,i)=>box(.46,.46,.04,c,x-1.95+(i%4)*1.3,2.05-(i>3?.8:0),z-4.2,0));soft(2.6,.45,1,'#e9f4ec',x-2.1,.42,z+3.2);soft(2.6,.6,.28,'#e9f4ec',x-2.1,.72,z+3.75);plant(x+3.6,z-3.6,1.3);cyl(.5,.5,.08,WOOD,x+1,.5,z+3);cyl(.05,.3,.5,DARK,x+1,.25,z+3);
({x,z}=R.Creative);for(const q of [-1,1]){box(.07,2.1,.07,WOOD,x-3.45+q*.45,1.02,z+2.95,0,-.12)}box(.07,2,.07,WOOD,x-3.45,.98,z+2.45,0,.2);['#ffd21f','#e5383b','#2f9e56','#f7f5f0'].forEach((c,i)=>cyl(.17,.17,.3,c,x+3.7-(i%2)*.42,.15,z+3.7-(i>1?.42:0)));plant(x+3.7,z-3.7,1.1);
({x,z}=R.Video);cyl(.03,.03,1.5,DARK,x-3.2,.75,z+2.8);for(let i=0;i<3;i++){const a=i*2.1;put(new T.CylinderGeometry(.03,.03,1.4,6),DARK,x-3.2+Math.cos(a)*.27,.65,z+2.8+Math.sin(a)*.27,-a,0)}soft(.8,.5,.5,DARK,x-3.2,1.6,z+2.8,.7);put(new T.CylinderGeometry(.18,.21,.4,16),'#4b505a',x-2.87,1.6,z+3.08,.87,Math.PI/2);soft(1.1,1.1,.12,'#fffdf5',x+3.4,1.9,z+3.1,-.7);cyl(.04,.04,1.6,DARK,x+3.45,.8,z+3.15);
({x,z}=R.Quality);soft(4.2,.8,1.1,WHITE,x+.8,.42,z+3.1);box(3.9,.04,.8,'#fff6cf',x+.8,.84,z+3.1);for(let i=0;i<3;i++)box(.55,.03,.7,['#2273f0','#f7f5f0','#e5383b'][i],x-.4+i*1.15,.88,z+3.1,i*.2);put(new T.TorusGeometry(.3,.06,8,24),DARK,x+3.2,1.15,z+3.1);cyl(.045,.045,.5,DARK,x+3.2,.6,z+3.1);plant(x-3.7,z+3.6);
({x,z}=R.You);soft(3.4,.12,1.4,WOOD,x-.2,.92,z-1.5);soft(.14,.9,1.2,WOOD,x-1.7,.45,z-1.5);soft(.14,.9,1.2,WOOD,x+1.3,.45,z-1.5);soft(3.1,.5,1.1,DARK,x+.4,.38,z+3.2);soft(3.1,.6,.28,DARK,x+.4,.78,z+3.68);soft(.3,.7,1.1,DARK,x-1.2,.5,z+3.2);soft(.3,.7,1.1,DARK,x+2,.5,z+3.2);plant(x-3.7,z+3.6,1.3);plant(x-3.7,z-3.7,1.1);soft(1,.14,1,DARK,x-.2,.6,z-2.9);soft(1,1.1,.14,DARK,x-.2,1.2,z-3.35);cyl(.06,.4,.55,DARK,x-.2,.28,z-2.9);
({x,z}=R.Publishing);for(let i=0;i<4;i++){soft(1.05,1.95,.14,DARK,x-2.4+i*1.6,1.55,z+3.6-.02,0,0,.14);cyl(.05,.28,.6,DARK,x-2.4+i*1.6,.3,z+3.6)}plant(x+3.8,z-3.8);
({x,z}=R.Growth);[.7,1.1,.9,1.6,2.1].forEach((h,i)=>soft(.55,h,.55,i==4?'#ffd21f':'#eafaf8',x-1.6+i*.8,h/2,z+3.2));plant(x+3.7,z+3.6,1.4);plant(x-3.7,z+3.6,1.2)}

/* ---- people ---- */
const mat=(c,o)=>new T.MeshLambertMaterial({color:c,...o}),M={};const m=c=>M[c]??=mat(c);
const G={torso:new T.CapsuleGeometry(.235,.34,5,14),head:new T.SphereGeometry(.215,22,16),hair:new T.SphereGeometry(.232,20,12,0,Math.PI*2,0,Math.PI*.52),bun:new T.SphereGeometry(.11,12,8),long:new T.CapsuleGeometry(.17,.22,4,12),limb:new T.CapsuleGeometry(.068,.27,4,8),leg:new T.CapsuleGeometry(.085,.3,4,8),shoe:new RoundedBoxGeometry(.16,.1,.28,2,.04),eye:new T.SphereGeometry(.026,8,6),hand:new T.SphereGeometry(.075,10,8),folder:new T.BoxGeometry(.5,.04,.36)};
G.torso.scale(1,1,.78);
const mesh=(g,c,p,x=0,y=0,z=0)=>{const o=new T.Mesh(g,typeof c=='string'?m(c):c);o.position.set(x,y,z);o.castShadow=true;p.add(o);return o};
const joint=(p,x,y,z)=>{const g=new T.Group;g.position.set(x,y,z);p.add(g);return g};
/* Pieces that never move apart become one mesh, so a phone has far less to draw. */
const VC=new T.MeshLambertMaterial({vertexColors:true}),bake=(g,skip,shadow=true)=>{const l=g.children.filter(o=>o.isMesh&&o!==skip);if(!l.length)return;const q=l.map(o=>{o.updateMatrix();const c=o.geometry.clone();c.applyMatrix4(o.matrix);const n=tint(c,o.material.color);g.remove(o);return n});const o=new T.Mesh(mergeGeometries(q),VC);o.castShadow=shadow;g.add(o)};
const A={},hits=[];
function person(i,c){const g=new T.Group,body=joint(g,0,.62,0),skin=SKIN[(i*3+1)%5],hair=HAIR[(i*2)%5],shirt=i%3==1?'#2b2f38':'#fbfaf6';
  mesh(G.torso,shirt,body,0,.3,0);const tie=mesh(new T.BoxGeometry(.08,.3,.03),c,body,0,.36,.185);const head=joint(body,0,.86,0);mesh(G.head,skin,head);const h=mesh(G.hair,hair,head,0,.025,-.015);h.rotation.x=-.32;if(i%3==0)mesh(G.bun,hair,head,0,.2,-.14);if(i%3==2)mesh(G.long,hair,head,0,-.1,-.11);
  for(const s of [-1,1])mesh(G.eye,'#17181c',head,s*.078,.005,.2);
  const arm=s=>{const a=joint(body,s*.27,.47,0);mesh(G.limb,shirt,a,0,-.16,0);const f=joint(a,0,-.33,0);mesh(G.limb,skin,f,0,-.13,0);mesh(G.hand,skin,f,0,-.3,0);return[a,f]},leg=s=>{const a=joint(g,s*.12,.62,0);mesh(G.leg,'#363b47',a,0,-.17,0);const f=joint(a,0,-.33,0);mesh(G.leg,'#363b47',f,0,-.15,0);mesh(G.shoe,'#fbfaf6',f,0,-.28,.05);return[a,f]};
  const folder=mesh(G.folder,'#ffd21f',body,0,.2,.42);folder.rotation.x=.5;folder.visible=false;
  const al=arm(-1),ar=arm(1),ll=leg(-1),lr=leg(1);bake(body,folder);bake(head);for(const [a,f] of [al,ar,ll,lr]){bake(a);bake(f)}return{g,body,head,al,ar,ll,lr,folder}}
agents.forEach((a,i)=>{const r=R[a.team],mates=agents.filter(b=>b.team==a.team),[sx,sz]=SEATS[mates.length][mates.indexOf(a)],x=r.x+sx,z=r.z+sz;
  soft(2.1,.1,1,WOOD,x,.92,z-.05);for(const s of [-1,1])soft(.08,.88,.8,WHITE,x+s*.95,.44,z-.05);soft(1.72,1.1,.07,DARK,x,1.72,z-.42,0,0,.05);cyl(.05,.05,.35,DARK,x,1.1,z-.45);soft(.8,.03,.26,WHITE,x-.05,.985,z+.2);cyl(.07,.06,.14,r.c,x+.78,1.04,z+.1);
  const cv=document.createElement('canvas');cv.width=768;cv.height=480;const tx=new T.CanvasTexture(cv);tx.colorSpace=T.SRGBColorSpace;tx.anisotropy=4;const sc=new T.Mesh(new T.PlaneGeometry(1.62,1.0125),new T.MeshBasicMaterial({map:tx,toneMapped:false}));sc.position.set(x,1.72,z-.378);scene.add(sc);
  const chair=new T.Group;chair.position.set(x,0,z+1.02);scene.add(chair);mesh(new RoundedBoxGeometry(.56,.1,.52,2,.05),r.c,chair,0,.52,0);mesh(new RoundedBoxGeometry(.52,.56,.09,2,.04),r.c,chair,0,.86,-.3);mesh(new T.CylinderGeometry(.045,.22,.48,10),DARK,chair,0,.24,0);bake(chair);
  const p=person(i,r.c);p.g.position.set(x,0,z+1.02);scene.add(p.g);
  const hit=new T.Mesh(new T.BoxGeometry(2.3,2.3,2.6),new T.MeshBasicMaterial({visible:false}));hit.position.set(x,1.15,z+.4);hit.userData={agent:a.id,room:a.team};scene.add(hit);hits.push(hit);
  A[a.id]={...p,chair,id:a.id,i,c:r.c,room:r,home:new T.Vector3(x,0,z+1.02),cv,tx,s:'idle',key:'',yaw:0,walk:null,job:a.job,name:a.name}});
for(const r of ROOMS){const f=new T.Mesh(new T.BoxGeometry(SIZE,.3,SIZE),new T.MeshBasicMaterial({visible:false}));f.position.set(r.x,-.05,r.z);f.userData={room:r.id};scene.add(f);hits.push(f)}
const office=new T.Mesh(mergeGeometries(parts),new T.MeshLambertMaterial({vertexColors:true}));office.castShadow=office.receiveShadow=true;scene.add(office);
/* the owner's in-tray, the wall screen and the picture stand */
const tray=[...Array(8)].map((_,i)=>{const f=mesh(G.folder,i%2?'#f7f5f0':'#ffd21f',scene,R.You.x-.9+(i%2)*.04,1.01+i*.05,R.You.z-1.5);f.rotation.y=(i%3-1)*.14;f.scale.set(1.3,1,1.6);f.visible=false;return f});
const board=(w,h,cw,ch,x,y,z,ry=0,rx=0)=>{const cv=document.createElement('canvas');cv.width=cw;cv.height=ch;const tx=new T.CanvasTexture(cv);tx.colorSpace=T.SRGBColorSpace;tx.anisotropy=4;const o=new T.Mesh(new T.PlaneGeometry(w,h),new T.MeshBasicMaterial({map:tx,toneMapped:false,side:2}));o.position.set(x,y,z);o.rotation.set(rx,ry,0);scene.add(o);return{cv,tx,o,key:null}};
const wall=board(4.44,1.84,1024,424,R.Command.x,1.75,R.Command.z-4.17),easel=board(1.28,1.6,400,500,R.Creative.x-3.45,1.35,R.Creative.z+2.98,0,-.12),wallpic=board(1.6,2,400,500,R.You.x+2.6,1.65,R.You.z-4.36);
const phones=[0,1,2,3].map(i=>board(.92,1.78,230,445,R.Publishing.x-2.4+i*1.6,1.55,R.Publishing.z+3.66));

/* ---- words on screens ---- */
const F=(w,s)=>`${w} ${s}px Overpass, Arial, sans-serif`,TXT={working:'Working',done:'Done',failed:'Stopped',off:'Not connected',you:'Waiting for you',idle:'Ready'};
const lines=(g,t,w)=>{const out=[];for(const p of String(t).split('\n')){let l='';for(const q of p.split(/\s+/)){const n=l?l+' '+q:q;if(l&&g.measureText(n).width>w){out.push(l);l=q}else l=n}out.push(l)}return out};
function paintScreen(a,text){const key=a.s+'|'+text;if(a.key==key)return;a.key=key;const g=a.cv.getContext('2d'),off=a.s=='off';g.fillStyle=off?'#2a2d33':'#0f1318';g.fillRect(0,0,768,480);g.fillStyle=off?'#4a4f58':a.c;g.fillRect(0,0,768,84);g.fillStyle='#fff';g.font=F(800,40);g.fillText(a.name,30,57);g.font=F(700,30);g.textAlign='right';g.fillText(TXT[a.s],738,55);g.textAlign='left';g.fillStyle=off?'#aeb3bb':'#e9edf2';g.font=F(600,35);const L=lines(g,text,706);(a.s=='working'?L.slice(-8):L.slice(0,8)).forEach((l,i)=>g.fillText(l,30,138+i*45));a.tx.needsUpdate=true}
function sign(b,key,draw){if(b.key===key)return;b.key=key;draw(b.cv.getContext('2d'),b.cv.width,b.cv.height);b.tx.needsUpdate=true}

/* ---- walking work to the next department ---- */
const doorPath=(a,b)=>{const pts=[],n=a.room.n,k=b.n,s=Math.sign(k-n);for(let i=n;i!=k;i+=s){const p=ROOMS[i],q=ROOMS[i+s];pts.push(p.z==q.z?[p.x,p.z+1.7]:[p.x,p.z+2.2].slice());pts.push(p.z==q.z?[(p.x+q.x)/2,p.z+1.7]:[p.x,(p.z+q.z)/2]);if(p.z!=q.z)pts.push([q.x,s>0?q.z-3.9+.0:q.z+2.4])}return pts};
function handoff(from,to){const a=A[from];if(!a||a.walk||quiet)return;const b=to=='owner'?R.You:A[to]?.room;if(!b)return;const end=to=='owner'?[b.x+2,b.z-.3]:[A[to].home.x+(b.n==a.room.n?(a.home.x<A[to].home.x?-1:1):1),A[to].home.z+.35],out=[a.home,...[[a.home.x,a.home.z+1.05],...doorPath(a,b),[end[0],end[1]+.9],end].map(([x,z])=>new T.Vector3(x,0,z))];
  const len=[0];for(let i=1;i<out.length;i++)len.push(len[i-1]+out[i].distanceTo(out[i-1]));a.walk={out,len,total:len.at(-1),d:0,back:false,hold:0,wait:Object.values(A).filter(q=>q.walk&&!q.walk.back&&q.room==a.room).length*.55}}
const V=new T.Vector3,V2=new T.Vector3;
function stepWalk(a,dt){const w=a.walk;if(w.wait>0){w.wait-=dt;return 0}if(w.hold>0){w.hold-=dt;if(w.hold<=0){w.back=true;a.folder.visible=false}return 0}
  const v=w.total>16?5.2:3.4;w.d+=v*dt*(w.back?-1:1);if(!w.back&&w.d>=w.total){w.d=w.total;w.hold=.7;return 0}if(w.back&&w.d<=0){a.walk=null;a.g.position.copy(a.home);return 0}
  let i=1;while(i<w.len.length-1&&w.len[i]<w.d)i++;const p=w.out[i-1],q=w.out[i],t=(w.d-w.len[i-1])/Math.max(.001,w.len[i]-w.len[i-1]);a.g.position.lerpVectors(p,q,t);V.subVectors(q,p).multiplyScalar(w.back?-1:1);turn(a,Math.atan2(V.x,V.z),dt*9);return v}
const turn=(a,to,k)=>{let d=((to-a.yaw+Math.PI)%(2*Math.PI)+2*Math.PI)%(2*Math.PI)-Math.PI;a.yaw+=d*Math.min(1,k);a.g.rotation.y=a.yaw};

/* ---- camera ---- */
let quiet=matchMedia('(prefers-reduced-motion:reduce)').matches,W=1,H=1,pad={r:0,b:0,t:0},fly=null,focus={t:'all'};
function shot(f){const asp=(W-pad.r)/Math.max(1,H-pad.b-pad.t),tall=W<760,tan=Math.tan(cam.fov*Math.PI/360);
  const fit=(w,h)=>Math.max(w/2/(tan*asp),h/2/tan)*H/Math.max(1,H-pad.b-pad.t);
  if(f.t=='agent'){const a=A[f.id],s=a.i%2?1:-1;return{at:new T.Vector3(a.home.x+.1*s,1.28,a.home.z-.6),yaw:.36*s,el:.34,d:fit(3.5,asp>1.2&&pad.b?2.9:3.1)}}
  if(f.t=='room'){const r=R[f.id];return{at:new T.Vector3(r.x,.6,r.z-.1),yaw:tall?.1:.24,el:tall?.86:.74,d:fit(tall?10:11.5,tall?8.8:8.8)}}
  return{at:new T.Vector3(0,0,tall?.6:1),yaw:tall?.05:.3,el:tall?1.02:.9,d:fit(tall?31.5:38,tall?28:29)}}
function go(f,now){focus=f;const s=shot(f),to=new T.Vector3(Math.sin(s.yaw)*Math.cos(s.el),Math.sin(s.el),Math.cos(s.yaw)*Math.cos(s.el)).multiplyScalar(s.d).add(s.at);fly={p0:cam.position.clone(),t0:ctl.target.clone(),p1:to,t1:s.at,t:now||quiet?1:0};ctl.enabled=false}
function view(){cam.setViewOffset(W,H,pad.r/2,(pad.b-pad.t)/2,W,H)}
function size(){const b=el.getBoundingClientRect();if(!b.width||!b.height)return;const first=W==1;W=b.width;H=b.height;gl.setSize(W,H,false);cam.aspect=W/H;view();cam.updateProjectionMatrix();go(focus,first||!fly)}
new ResizeObserver(size).observe(el);
let touched=0;ctl.addEventListener('start',()=>moved());ctl.addEventListener('change',()=>touched=Date.now());const busyNow=()=>Object.values(A).some(a=>a.walk);

/* ---- picking: a tap, not a drag ---- */
let down=null;const ray=new T.Raycaster,pt=new T.Vector2;
gl.domElement.addEventListener('pointerdown',e=>down={x:e.clientX,y:e.clientY,t:Date.now(),id:e.pointerId});
const hitAt=e=>{const b=gl.domElement.getBoundingClientRect();pt.set((e.clientX-b.left)/b.width*2-1,1-(e.clientY-b.top)/b.height*2);ray.setFromCamera(pt,cam);return ray.intersectObjects(hits,false)[0]?.object.userData};
gl.domElement.addEventListener('pointerup',e=>{if(!down||down.id!=e.pointerId||Math.hypot(e.clientX-down.x,e.clientY-down.y)>8||Date.now()-down.t>600)return;const h=hitAt(e);if(!h)return;const inside=focus.t!='all'&&(focus.id==h.room||A[focus.id]?.room.id==h.room);pick(inside&&h.agent?{t:'agent',id:h.agent}:{t:'room',id:h.room})});
gl.domElement.addEventListener('pointermove',e=>{if(e.pointerType=='mouse')gl.domElement.style.cursor=hitAt(e)?'pointer':'grab'});

/* ---- labels: real buttons that follow the 3D ---- */
const tags=new Map;function label(k,node,pos,show){tags.set(k,{node,pos,show})}
function place(){for(const {node,pos,show} of tags.values()){const on=show();if(on){V.copy(pos());V.project(cam);const x=(V.x+1)/2*W,y=(1-V.y)/2*H;if(V.z<1&&x>-60&&x<W+60&&y>-20&&y<H+20){node.style.transform=`translate(-50%,-50%) translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`;if(node.hidden)node.hidden=false;continue}}if(!node.hidden)node.hidden=true}}

/* ---- every frame ---- */
let last=0,on=true,night=null;
function pose(a,t,dt){const k=t+a.i*1.7,ease=(o,r,v)=>o.rotation[r]+=(v-o.rotation[r])*Math.min(1,dt*10);let sp=0;if(a.walk)sp=stepWalk(a,dt);
  const seated=!a.walk,busy=a.s=='working'&&seated,look=seated&&focus.t=='agent'&&focus.id==a.id&&!busy;
  if(seated){turn(a,busy?Math.PI:look?(a.i%2?.42:-.42):a.s=='off'||a.s=='idle'||a.s=='done'?Math.PI+Math.sin(k*.35)*.55:Math.PI,dt*5);a.chair.rotation.y=a.yaw}
  a.body.position.y=(seated?.6:.64+Math.abs(Math.sin(t*8))*.03*(sp?1:0))+Math.sin(k*1.8)*.006;a.g.position.y=0;
  const sw=sp?Math.sin(t*8.5)*.6:0;for(const [l,s] of [[a.ll,1],[a.lr,-1]]){ease(l[0],'x',seated?-1.5:sw*s);ease(l[1],'x',seated?1.5:sp?Math.max(0,-sw*s)*.9:0)}
  const ty=busy?Math.sin(t*17+a.i)*.09:0,carry=!!a.walk&&a.folder.visible;for(const [q,s] of [[a.al,1],[a.ar,-1]]){ease(q[0],'x',busy?-.85+ty*s:carry?-.55:sp?-sw*s*.8:-.35);ease(q[1],'x',busy?-.95-ty*s:carry?-.95:seated?-.9:-.2)}
  a.head.rotation.x+=((busy?.12:look?-.16:a.s=='off'?.22:.03)-a.head.rotation.x)*Math.min(1,dt*5);a.head.rotation.y=busy?Math.sin(k*.9)*.12:Math.sin(k*.5)*.2}
let heavy=false,cost=0;
function frame(ms){requestAnimationFrame(frame);if(!on||document.hidden)return void(last=ms);const calm=!fly&&!busyNow()&&Date.now()-touched>1500;if(calm&&ms-last<31)return;if(heavy&&ms-last<Math.max(window.__slowOffice||90,cost*4))return;const c0=performance.now(),dt=Math.min(heavy?.2:.05,(ms-last)/1000||.016),t=ms/1000;last=ms;
  if(fly){fly.t=Math.min(1,fly.t+dt/1.15);const e=fly.t<.5?4*fly.t**3:1-Math.pow(-2*fly.t+2,3)/2;cam.position.lerpVectors(fly.p0,fly.p1,e);ctl.target.lerpVectors(fly.t0,fly.t1,e);cam.lookAt(ctl.target);if(fly.t>=1){fly=null;ctl.enabled=true}}else ctl.update();
  ctl.target.x=Math.max(-13,Math.min(13,ctl.target.x));ctl.target.z=Math.max(-13,Math.min(13,ctl.target.z));ctl.target.y=Math.max(0,Math.min(3,ctl.target.y));
  for(const k in A)if(!quiet||t<1||A[k].walk||A[k].s!='working')pose(A[k],quiet?1:t,dt);else pose(A[k],1,dt);
  gl.render(scene,cam);place();cost=performance.now()-c0}
function theme(d){if(night===d)return;night=d;scene.background=new T.Color(d?'#08110c':'#e8e3d6');hemi.intensity=d?1.25:1.75;hemi.color.set(d?'#9fb2dd':'#ffffff');hemi.groundColor.set(d?'#3a3340':'#c9c2b2');sun.intensity=d?1.7:2.3;sun.color.set(d?'#e8ecff':'#fff1d8')}
requestAnimationFrame(frame);
window.__office={calls:()=>gl.info.render.calls,busy:busyNow};return{heavy:v=>heavy=v,go,handoff,label,theme,rooms:ROOMS,
  pads(p){if(p.r==pad.r&&p.b==pad.b&&p.t==pad.t)return;pad=p;view();go(focus)},
  run(v){on=v},focus:()=>focus,
  room:id=>new T.Vector3(R[id].x,.2,R[id].z+3.2),head:id=>V2.copy(A[id].home).setY(.05).setZ(A[id].home.z+1.15),
  set(id,s,text){const a=A[id];a.s=s;paintScreen(a,text)},
  carry(id){if(A[id])A[id].folder.visible=!!A[id].walk},
  deliver(from,to){handoff(from,to);if(A[from]?.walk&&!A[from].walk.back)A[from].folder.visible=true},
  tray(n){tray.forEach((f,i)=>f.visible=i<n)},
  wall(big,small){sign(wall,big+small,(g,w,h)=>{g.fillStyle='#0f1318';g.fillRect(0,0,w,h);g.fillStyle='#ffd21f';g.font=F(900,82);lines(g,big,w-90).slice(0,2).forEach((l,i)=>g.fillText(l,46,120+i*88));g.fillStyle='#e9edf2';g.font=F(600,42);lines(g,small,w-90).slice(0,3).forEach((l,i)=>g.fillText(l,46,272+i*52))})},
  picture(url){for(const b of [easel,wallpic]){if(b.key===url)continue;b.key=url;const im=new Image;im.onload=()=>{const g=b.cv.getContext('2d'),s=Math.max(400/im.width,500/im.height);g.fillStyle='#070c1b';g.fillRect(0,0,400,500);g.drawImage(im,(400-im.width*s)/2,(500-im.height*s)/2,im.width*s,im.height*s);b.tx.needsUpdate=true};im.src=url}},
  phones(list){list.forEach(([n,h],i)=>sign(phones[i],n+h,(g,w,H)=>{g.fillStyle=h?'#ffd21f':'#20242b';g.fillRect(0,0,w,H);g.fillStyle=h?'#121314':'#c9ced6';g.textAlign='center';g.font=F(800,38);g.fillText(n,w/2,200);g.font=F(600,25);lines(g,h||'Not connected',w-24).slice(0,3).forEach((l,j)=>g.fillText(l,w/2,246+j*32));g.textAlign='left'}))},
  calls:()=>gl.info.render.calls,redraw(){for(const k in A)A[k].key='';wall.key=null;phones.forEach(p=>p.key=null)}}}

