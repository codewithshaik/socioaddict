/* Numbers for the Results page. A missing number stays missing: it is never shown or counted as zero. */
const Stats=(()=>{
const M={views:['Views','sum'],reach:['People reached','sum'],engagement:['Likes, comments, shares and saves','sum'],followers:['Followers','last']};
const P={instagram:'Instagram',youtube:'YouTube',facebook:'Facebook',tiktok:'TikTok',linkedin:'LinkedIn',x:'X'};
const num=v=>v===''||v==null||!Number.isFinite(+v)||+v<0?null:Math.round(+v);
const day=(d=new Date())=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
const back=(t,n)=>{const d=new Date(t+'T12:00:00');d.setDate(d.getDate()-n);return day(d)};
const fmt=n=>n==null?'No data':n>=1e7?(n/1e6).toFixed(0)+'M':n>=1e6?(n/1e6).toFixed(1)+'M':n>=1e4?(n/1e3).toFixed(0)+'K':n.toLocaleString('en-IN');
const short=d=>new Date(d+'T12:00:00').toLocaleDateString('en-GB',{day:'numeric',month:'short'});
/* One column for each day, or for each week over a long range. */
function grid(accounts,days,range,metric,today=day()){const step=range>31?7:1,n=Math.ceil(range/step),at={};for(const d of days)at[d.acc+'~'+d.date]=d;
  const cols=Array.from({length:n},(_,i)=>{const end=back(today,(n-1-i)*step);return Array.from({length:step},(_,k)=>back(end,step-1-k))});
  return{cols:cols.map(c=>step==1?short(c[0]):short(c[0])+' to '+short(c.at(-1))),rows:accounts.map(a=>cols.map(c=>{const v=c.map(d=>num(at[a.id+'~'+d]?.[metric])).filter(x=>x!=null);return!v.length?null:M[metric][1]=='last'?v.at(-1):v.reduce((s,x)=>s+x,0)}))}}
/* The total for a range, the range before it, and how many days really have a number. */
function total(accounts,days,range,metric,today=day()){const ids=new Set(accounts.map(a=>a.id)),from=back(today,range-1),prev=back(today,2*range-1),l=days.filter(d=>ids.has(d.acc)&&num(d[metric])!=null&&d.date<=today);
  if(M[metric][1]=='last'){const pick=lim=>{const o={};for(const d of l)if(d.date<=lim&&(!o[d.acc]||d.date>o[d.acc].date))o[d.acc]=d;return o},a=pick(today),b=pick(back(today,range)),k=Object.keys(a),same=k.length&&k.every(x=>b[x]);
    return{now:k.length?k.reduce((s,x)=>s+num(a[x][metric]),0):null,before:same?k.reduce((s,x)=>s+num(b[x][metric]),0):null,days:k.length}}
  const sum=(lo,hi)=>{const q=l.filter(d=>d.date>=lo&&d.date<=hi);return{v:q.length?q.reduce((s,d)=>s+num(d[metric]),0):null,n:new Set(q.map(d=>d.acc+d.date)).size}},a=sum(from,today),b=sum(prev,back(today,range));
  return{now:a.v,before:a.n&&a.n==b.n?b.v:null,days:a.n}}
/* A post is compared with the middle post of the same account, and only once that account has three. */
function ranked(posts){const by={};for(const p of posts)if(num(p.views)!=null)(by[p.acc]??=[]).push(p);const out=[];
  for(const l of Object.values(by)){const v=l.map(p=>num(p.views)).sort((a,b)=>a-b),m=v.length%2?v[v.length>>1]:(v[v.length/2-1]+v[v.length/2])/2;for(const p of l)out.push({...p,times:l.length>=3&&m>0?num(p.views)/m:null,mid:m,of:l.length})}
  return out.sort((a,b)=>(b.times??-1)-(a.times??-1)||num(b.views)-num(a.views))}
const top=l=>(Array.isArray(l)?l:[]).filter(x=>x&&num(x.v)!=null).sort((a,b)=>b.v-a.v);
/* What the agents are told. Nothing at all until there are real numbers. */
function brief(accounts,posts,audience){const name=id=>{const a=accounts.find(x=>x.id==id);return a?P[a.platform]+' '+a.handle:'an account'},r=ranked(posts).filter(p=>p.times!=null),o=[];if(!r.length&&!audience.length)return'';
  const line=p=>`- "${p.title}" on ${name(p.acc)}: ${num(p.views)} views, ${p.times.toFixed(1)} times that account's middle post (${p.of} posts).`;
  const hi=r.filter(p=>p.times>=1.3).slice(0,4),lo=r.filter(p=>p.times<=.7).slice(-4);if(hi.length)o.push('DID BETTER THAN USUAL\n'+hi.map(line).join('\n'));if(lo.length)o.push('DID WORSE THAN USUAL\n'+lo.map(line).join('\n'));
  for(const a of audience){const q=['age','gender','country','city'].map(k=>top(a[k]).slice(0,3).map(x=>x.k).join(', ')).filter(Boolean);if(q.length)o.push(`AUDIENCE of ${name(a.id)}, largest groups first: ${q.join('; ')}`)}
  return o.length?'REAL RESULTS SO FAR. A few posts prove little, so lean on these and do not copy them:\n'+o.join('\n'):''}
return{M,P,num,day,back,fmt,short,grid,total,ranked,brief,top}})();
export { Stats };
