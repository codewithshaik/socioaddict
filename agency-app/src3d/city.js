import * as T from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
/* Results as a small city: one street for each account, one building for each day or week. */
export function city(el,{pick,still}){
const gl=new T.WebGLRenderer({antialias:true,alpha:true});gl.setPixelRatio(Math.min(devicePixelRatio,2));gl.shadowMap.enabled=true;gl.shadowMap.type=T.PCFShadowMap;el.prepend(gl.domElement);gl.domElement.setAttribute('aria-hidden','true');
const scene=new T.Scene(),cam=new T.PerspectiveCamera(30,1,.5,200),ctl=new OrbitControls(cam,gl.domElement);Object.assign(ctl,{enableDamping:true,enablePan:false,enableZoom:false,minPolarAngle:.5,maxPolarAngle:1.3,rotateSpeed:.5});gl.domElement.style.touchAction='pan-y';
const sun=new T.DirectionalLight('#fff4de',2.4);sun.position.set(-9,20,12);sun.castShadow=true;sun.shadow.mapSize.set(1024,1024);Object.assign(sun.shadow.camera,{left:-14,right:14,top:14,bottom:-14,far:60});sun.shadow.normalBias=.03;scene.add(new T.HemisphereLight('#fff','#b9b4a8',1.6),sun);
const tagbox=document.createElement('div');tagbox.className='names';el.append(tagbox);let g=new T.Group,bars=null,cell=[],goal=[],t0=0,on=false,raf=0,W=16,D=4,tags=[],hot=-1,dirty=true;scene.add(g);const m4=new T.Matrix4,v=new T.Vector3,box=new T.BoxGeometry(1,1,1).translate(0,.5,0),mat=c=>new T.MeshLambertMaterial({color:c});
const slab=(w,h,d,c,x,y,z)=>{const o=new T.Mesh(new T.BoxGeometry(w,h,d),mat(c));o.position.set(x,y,z);o.receiveShadow=true;g.add(o)};
function set({accounts,cols,rows,dark}){g.traverse(o=>{o.geometry!==box&&o.geometry?.dispose();o.material?.dispose?.()});scene.remove(g);g=new T.Group;scene.add(g);cell=[];goal=[];hot=-1;tags.forEach(t=>t.remove());tags=[];
  const n=Math.max(1,accounts.length),c=Math.max(1,cols),dz=n>5?1.5:2.1;W=16;D=n*dz;const sx=(W-1)/c,max=Math.max(1,...rows.flat().filter(x=>x!=null));
  slab(W+1,.4,D+1,dark?'#24272b':'#e4dfd3',0,-.32,0);
  bars=new T.InstancedMesh(box,mat('#fff'),n*c);bars.castShadow=bars.receiveShadow=true;const col=new T.Color,none=new T.Color(dark?'#3a3e44':'#cfc9bb');let i=0;
  for(let r=0;r<n;r++){const z=(r-(n-1)/2)*dz,a=accounts[r];slab(W,.12,dz*.8,dark?'#1b1d20':'#f7f5f0',0,-.08,z);slab(.28,.16,dz*.8,a?a.color:dark?'#3a3e44':'#cfc9bb',-W/2+.02,-.04,z);
    for(let k=0;k<c;k++,i++){const y=rows[r]?.[k];cell.push([r,k]);goal.push({x:-W/2+.85+sx*(k+.5)-.2,z,w:Math.min(sx*.7,.95),d:Math.min(dz*.42,.9),h:y==null?.03:.07+y/max*5});bars.setColorAt(i,y==null?none:col.set(a.color))}
    if(a){const b=document.createElement('b');b.textContent=a.name;b.style.setProperty('--c',a.color);tagbox.append(b);tags.push(b);b._at=new T.Vector3(-W/2,.2,z+dz*.36)}}
  g.add(bars);t0=performance.now();size()}
function size(){const w=el.clientWidth,h=el.clientHeight;if(!w||!h)return;gl.setSize(w,h,false);cam.aspect=w/h;const f=Math.tan(cam.fov*Math.PI/360),need=Math.max((W/2+1.6)/(f*cam.aspect),(D/2+4)/f*.92),dir=v.copy(cam.position).sub(ctl.target);if(!dir.lengthSq()||!set.seen){dir.set(-.34,.62,1);set.seen=1}ctl.target.set(0,1.1,0);cam.position.copy(dir.setLength(need)).add(ctl.target);cam.updateProjectionMatrix();dirty=true}
const ease=x=>1-Math.pow(1-x,3);
function draw(now=performance.now()){if(!bars)return;let moving=false;goal.forEach((b,i)=>{const p=still?1:Math.max(0,Math.min(1,(now-t0-cell[i][1]*18-cell[i][0]*90)/700));if(p<1)moving=true;m4.makeScale(b.w*(i==hot?1.18:1),Math.max(.03,b.h*ease(p)),b.d*(i==hot?1.18:1)).setPosition(b.x,0,b.z);bars.setMatrixAt(i,m4)});bars.instanceMatrix.needsUpdate=true;
  gl.render(scene,cam);const w=el.clientWidth,h=el.clientHeight;for(const t of tags){v.copy(t._at).project(cam);t.style.transform=`translate(${Math.max(4,Math.min(w-t.offsetWidth-4,(v.x+1)*w/2)).toFixed(1)}px,${((1-v.y)*h/2).toFixed(1)}px)`}dirty=moving}
const loop=()=>{if(!on)return;raf=requestAnimationFrame(loop);if(ctl.update())dirty=true;if(dirty)draw()};
const ray=new T.Raycaster,at=e=>{const r=gl.domElement.getBoundingClientRect();ray.setFromCamera(new T.Vector2((e.clientX-r.left)/r.width*2-1,1-(e.clientY-r.top)/r.height*2),cam);bars?.computeBoundingSphere();const q=bars&&ray.intersectObject(bars)[0],i=q?q.instanceId:-1;if(i!=hot){hot=i;dirty=true}pick(i<0?null:cell[i],e)};
let down=null;gl.domElement.addEventListener('pointerdown',e=>down=[e.clientX,e.clientY]);gl.domElement.addEventListener('pointermove',e=>{if(e.pointerType=='mouse'&&!e.buttons)at(e)});gl.domElement.addEventListener('pointerup',e=>{if(down&&Math.hypot(e.clientX-down[0],e.clientY-down[1])<7)at(e)});gl.domElement.addEventListener('pointerleave',e=>{if(e.pointerType=='mouse'){hot=-1;dirty=true;pick(null,e)}});
new ResizeObserver(size).observe(el);
return{set,run(x){if(x==on)return;on=x;cancelAnimationFrame(raf);if(on){size();loop()}},point(r,k){const i=cell.findIndex(c=>c[0]==r&&c[1]==k);if(i<0||!bars)return null;const b=goal[i];v.set(b.x,b.h/2,b.z).project(cam);return[(v.x+1)/2*el.clientWidth,(1-v.y)/2*el.clientHeight]},draw}}
