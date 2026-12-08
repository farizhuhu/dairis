/* V05 architecture film: deterministic render(t). No CSS transitions, no timers. */
(function(){
const NS='http://www.w3.org/2000/svg', XL='http://www.w3.org/1999/xlink';
const S=window.SCRIPT, st=S.start, cs=S.clipStart;
const LOGO='file:///home/user/dairis/apps/web/src/brand/logos/';
const C={W:'#FFFFFF',LAV:'#B9A8F5',PUR:'#5D3FD3',GRN:'#7FD1A3',AMB:'#F2C46D',RED:'#C8102E',INK:'#1B1240'};
const clamp=(x,a=0,b=1)=>Math.min(b,Math.max(a,x));
const ease=x=>{x=clamp(x);return x<.5?4*x*x*x:1-Math.pow(-2*x+2,3)/2;};
const P=(t,a,b)=>ease((t-a)/(b-a));
const lin=(t,a,b)=>clamp((t-a)/(b-a));
const mix=(a,b,k)=>a+(b-a)*k;
const n=(i,x)=>cs[i-1]+x;            // beat time: clip start of scene i + x
function E(tag,a,p){const e=document.createElementNS(NS,tag);for(const k in a)e.setAttribute(k,a[k]);if(p)p.appendChild(e);return e;}
function T(p,s,x,y,size,w,fill,anchor){const e=E('text',{x,y,'font-size':size,'font-weight':w,fill,'text-anchor':anchor||'middle'},p);e.textContent=s;return e;}
function IMG(p,href,x,y,w,h){const e=E('image',{x,y,width:w,height:h,preserveAspectRatio:'xMidYMid meet'},p);e.setAttributeNS(XL,'href',href);e.setAttribute('href',href);return e;}
function show(g,o){o=clamp(o);g.setAttribute('opacity',o.toFixed(3));g.style.display=o<=0.003?'none':'';}
function xf(g,tx,ty,s,cx,cy){g.setAttribute('transform',`translate(${tx.toFixed(2)},${ty.toFixed(2)}) translate(${cx},${cy}) scale(${s.toFixed(4)}) translate(${-cx},${-cy})`);}
const rgba=(r,g,b,a)=>`rgba(${Math.round(r)},${Math.round(g)},${Math.round(b)},${a.toFixed(3)})`;

/* ---------- build ---------- */
const cam=document.getElementById('cam');
const gBound=E('g',{},cam), gDiag=E('g',{},cam), gTop=E('g',{},cam);
const gLines=E('g',{},gDiag), gDots=E('g',{},gDiag), gNodes=E('g',{},gDiag), gOver=E('g',{},gDiag);

function mkPath(d,parent,color,width){
  const p=E('path',{d,fill:'none',stroke:color,'stroke-width':width,'stroke-linecap':'round','stroke-linejoin':'round'},parent);
  const L=p.getTotalLength(); p.setAttribute('stroke-dasharray',`${L} ${L+10}`);
  const a=E('path',{d:'M0,0 L-16,-9.5 L-16,9.5 Z',fill:color},parent);
  const e=p.getPointAtLength(L), e2=p.getPointAtLength(L-5);
  a.setAttribute('transform',`translate(${e.x},${e.y}) rotate(${Math.atan2(e.y-e2.y,e.x-e2.x)*180/Math.PI})`);
  return {p,a,L};
}
function setP(o,draw,op,w,col){
  const vis=draw>0.002&&op>0.003;
  o.p.style.display=vis?'':'none'; o.a.style.display=(vis&&draw>.93)?'':'none';
  if(!vis)return;
  o.p.setAttribute('stroke-dashoffset',(o.L*(1-clamp(draw))).toFixed(2));
  o.p.setAttribute('opacity',op.toFixed(3)); o.a.setAttribute('opacity',(op*lin(draw,.93,1)).toFixed(3));
  if(w!=null)o.p.setAttribute('stroke-width',w.toFixed(2));
  if(col){o.p.setAttribute('stroke',col);o.a.setAttribute('fill',col);}
}
function ptAt(o,s){return o.p.getPointAtLength(clamp(s,0,o.L));}

/* node boxes */
function mkBox(parent,x,y,w,h,rx){
  const g=E('g',{},parent);
  const halo=E('rect',{x:x-5,y:y-5,width:w+10,height:h+10,rx:rx+5,fill:'none',stroke:C.LAV,'stroke-width':8,opacity:0},g);
  const r=E('rect',{x,y,width:w,height:h,rx,'stroke-width':2.5},g);
  return {g,r,halo,x,y,w,h};
}
function styleBox(b,lit,tint){ // tint: optional [r,g,b] stroke colour
  const f=rgba(mix(255,93,lit),mix(255,63,lit),mix(255,211,lit),mix(.075,.92,lit));
  b.r.setAttribute('fill',f);
  const sc=tint||[185,168,245];
  b.r.setAttribute('stroke',rgba(mix(sc[0],255,lit),mix(sc[1],255,lit),mix(sc[2],255,lit),mix(.6,1,lit)));
  b.halo.setAttribute('opacity',(.28*lit).toFixed(3));
}

/* boundary */
const BX=340,BY=140,BW=1484,BH=620;
const bPathD=`M${BX+30},${BY} H${BX+BW-30} Q${BX+BW},${BY} ${BX+BW},${BY+30} V${BY+BH-30} Q${BX+BW},${BY+BH} ${BX+BW-30},${BY+BH} H${BX+30} Q${BX},${BY+BH} ${BX},${BY+BH-30} V${BY+30} Q${BX},${BY} ${BX+30},${BY} Z`;
const bFill=E('path',{d:bPathD,fill:'rgba(93,63,211,0.07)'},gBound);
const bMask=E('mask',{id:'bmask',maskUnits:'userSpaceOnUse',x:0,y:0,width:1920,height:960},gBound);
const bm=E('path',{d:bPathD,fill:'none',stroke:'#fff','stroke-width':30},bMask);
const bmL=bm.getTotalLength(); bm.setAttribute('stroke-dasharray',`${bmL} ${bmL+10}`);
const bLine=E('path',{d:bPathD,fill:'none',stroke:C.LAV,'stroke-width':3.5,'stroke-dasharray':'16 11','stroke-linecap':'round',mask:'url(#bmask)'},gBound);
const bLabel=T(gBound,'Daythree Boundary',372,184,28,700,C.LAV,'start');
const bCross=E('path',{d:`M846,${BY+BH} H938`,stroke:C.W,'stroke-width':7,'stroke-linecap':'round',fill:'none',opacity:0},gBound);

/* channel pills */
const CH=[{n:'Voice',y:294},{n:'WhatsApp',y:378},{n:'Live Chat',y:462},{n:'Email',y:546}];
const pCh=CH.map(c=>mkPath(`M296,${c.y} C330,${c.y} 330,420 362,420`,gLines,C.LAV,4.5));
function icon(g,k){
  const o={fill:'none',stroke:'#fff','stroke-width':2.6,'stroke-linecap':'round','stroke-linejoin':'round'};
  if(k==0){E('rect',{x:-6,y:-15,width:12,height:19,rx:6,...o},g);E('path',{d:'M-11,-3 a11,11 0 0 0 22,0 M0,8 V15 M-6,15 H6',...o},g);}
  if(k==1){E('path',{d:'M0,-15 a14.5,14.5 0 1 1 -7,27 L-15,15 L-12.5,6.5 A14.5,14.5 0 0 1 0,-15 Z',...o},g);E('path',{d:'M-5,-6 Q-6,-2 0,4 Q5,9 8,6.5 L8,3.5 L4,2 L2,4 Q-1,2 -3,-1 L-1,-3 L-3,-7 Z',...o,'stroke-width':2.2},g);}
  if(k==2){E('rect',{x:-16,y:-14,width:21,height:15,rx:4,...o},g);E('path',{d:'M-9,1 V7 L-3,1',...o},g);E('rect',{x:-5,y:-4,width:21,height:15,rx:4,fill:'rgba(27,18,64,.9)',stroke:'#fff','stroke-width':2.6,'stroke-linejoin':'round'},g);E('path',{d:'M9,11 V16 L4,11',...o},g);}
  if(k==3){E('rect',{x:-16,y:-11,width:32,height:22,rx:3.5,...o},g);E('path',{d:'M-16,-9 L0,3 L16,-9',...o},g);}
}
const pills=CH.map((c,i)=>{
  const b=mkBox(gNodes,96,c.y-30,200,60,30);
  const ig=E('g',{transform:`translate(131,${c.y})`},b.g);icon(ig,i);
  T(b.g,c.n,163,c.y+9,26,600,'#fff','start');
  return b;
});

/* Daisy */
const bDaisy=mkBox(gNodes,362,335,180,170,24);
IMG(bDaisy.g,LOGO+'Daisy_Logo_White_Transparent.svg',392,352,120,48);
T(bDaisy.g,'Omnichannel',452,437,26,600,'#fff');T(bDaisy.g,'Platform',452,467,26,600,'#fff');

/* Data Warden shield */
const shieldD='M669,343 L746,371 V432 Q746,480 669,503 Q592,480 592,432 V371 Z';
const gWarden=E('g',{},gNodes);
const wHalo=E('path',{d:shieldD,fill:'none',stroke:C.LAV,'stroke-width':10,opacity:0,'stroke-linejoin':'round'},gWarden);
const wShield=E('path',{d:shieldD,'stroke-width':2.8,'stroke-linejoin':'round'},gWarden);
const wRing=E('path',{d:shieldD,transform:'translate(669,423) scale(1.14) translate(-669,-423)',fill:'none',stroke:'#fff','stroke-width':4,'stroke-linejoin':'round',opacity:0},gWarden);
T(gWarden,'Data',669,411,30,700,'#fff');T(gWarden,'Warden',669,445,30,700,'#fff');
const wSub=T(gOver,'Policy · Sensitivity · Masking',669,548,26,600,'#EEE9FD');
function styleShield(l){
  wShield.setAttribute('fill',rgba(mix(255,93,l),mix(255,63,l),mix(255,211,l),mix(.075,.92,l)));
  wShield.setAttribute('stroke',rgba(mix(185,255,l),mix(168,255,l),mix(245,255,l),mix(.6,1,l)));
  wHalo.setAttribute('opacity',(.28*l).toFixed(3));
}
const pDW=mkPath('M542,420 H592',gLines,C.LAV,4.5);

/* Orchestration */
const bOrch=mkBox(gNodes,805,350,175,140,24);
IMG(bOrch.g,LOGO+'Airis_Logo_White.png',835.5,362,113,58);
T(bOrch.g,'Orchestration',892.5,470,26,600,'#fff');
const pWO=mkPath('M746,420 H805',gLines,C.LAV,4.5);

/* lanes */
const bGPU=mkBox(gNodes,1060,200,290,150,22);
T(bGPU.g,'GPU Farm',1205,241,30,700,'#fff');
const gpuSub=T(bGPU.g,'Local Models',1205,274,26,600,'#FFFFFF');
const gCompact=E('g',{},bGPU.g);
E('rect',{x:1074,y:296,width:262,height:42,rx:21,fill:C.PUR,stroke:'#fff','stroke-width':2},gCompact);
T(gCompact,'Compact Local Model',1205,325,26,600,'#fff');
const bRules=mkBox(gNodes,1060,375,290,90,20);
T(bRules.g,'Rules · Scripts',1205,414,26,600,'#fff');T(bRules.g,'APIs · RPA',1205,445,26,600,'#fff');
const bExt=mkBox(gNodes,1060,800,290,80,20);
T(bExt.g,'Approved',1205,833,26,600,'#fff');T(bExt.g,'External Model',1205,864,26,600,'#fff');
const gTok=E('g',{},gOver);
E('rect',{x:1090,y:476,width:230,height:38,rx:19,fill:'rgba(127,209,163,0.16)',stroke:C.GRN,'stroke-width':2},gTok);
T(gTok,'No Model Tokens',1205,503,26,600,C.GRN);
const gMasked=E('g',{},gOver);
E('rect',{x:1060,y:890,width:505,height:38,rx:19,fill:'rgba(185,168,245,0.14)',stroke:C.LAV,'stroke-width':2},gMasked);
T(gMasked,'Masked Data Only · Where Policy Permits',1312.5,917,26,600,'#fff');
const pOR=mkPath('M980,420 H1060',gLines,C.LAV,5);
const pOG=mkPath('M980,420 H1005 Q1020,420 1020,405 V312 Q1020,298 1034,298 H1060',gLines,C.LAV,5);
const pOE=mkPath('M892,490 V820 Q892,840 912,840 H1060',gLines,C.LAV,5);
const pLO=mkPath('M669,343 V272 Q669,255 686,255 H1060',gLines,C.LAV,4.5);
/* merge + gate */
const pGM=mkPath('M1350,275 H1365 Q1380,275 1380,290 V405 Q1380,420 1390,420 H1395',gLines,C.LAV,5);
const pRM=mkPath('M1350,420 H1395',gLines,C.LAV,5);
const pEM=mkPath('M1350,840 H1362 Q1380,840 1380,822 V435 Q1380,420 1390,420 H1395',gLines,C.LAV,5);
const bGate=mkBox(gNodes,1400,360,155,120,22);
T(bGate.g,'Quality',1477.5,412,30,700,'#fff');T(bGate.g,'Gate',1477.5,445,30,700,'#fff');
/* gold */
const bGold=mkBox(gNodes,1400,560,210,170,20);
[[1478,584],[1491,591],[1504,598]].forEach(([x,y],i)=>{E('rect',{x,y,width:44,height:28,rx:5,fill:i==2?'rgba(93,63,211,.9)':'rgba(27,18,64,.85)',stroke:'#fff','stroke-width':2},bGold.g);});
const goldCards=[...bGold.g.querySelectorAll('rect')].slice(2);
T(bGold.g,'Gold Cases',1505,659,28,700,'#fff');T(bGold.g,'Approved by',1505,688,26,600,'#E4DCFB');T(bGold.g,'Human Experts',1505,716,26,600,'#E4DCFB');
const pGold=mkPath('M1478,560 V482',gLines,C.LAV,4.5);
/* outputs */
const bRel=mkBox(gNodes,1625,215,183,80,20);
T(bRel.g,'Released to',1716.5,247,26,600,'#fff');T(bRel.g,'Agent',1716.5,278,26,600,'#fff');
const bFb=mkBox(gNodes,1625,380,183,80,20);
T(bFb.g,'Approved',1716.5,412,26,600,'#fff');T(bFb.g,'Fallback',1716.5,443,26,600,'#fff');
const bHr=mkBox(gNodes,1625,500,183,80,20);
T(bHr.g,'Human',1716.5,532,26,600,'#fff');T(bHr.g,'Review',1716.5,563,26,600,'#fff');
const tPass=T(gOver,'Pass',1625,207,26,700,C.GRN,'start'), tFail=T(gOver,'Fail',1625,372,26,700,C.AMB,'start');
const pPass=mkPath('M1555,398 Q1592,398 1592,360 V285 Q1592,255 1608,255 H1625',gLines,C.GRN,5);
const pF1=mkPath('M1555,424 H1625',gLines,C.AMB,5);
const pF2=mkPath('M1555,432 Q1592,432 1592,470 V510 Q1592,540 1608,540 H1625',gLines,C.AMB,5);
const tkPt=pPass.p.getPointAtLength(pPass.L*0.5);const gTick=E('g',{},gOver);
E('circle',{r:20,fill:C.GRN},gTick);E('path',{d:'M-9,0 L-3,7 L10,-7',fill:'none',stroke:'#14204A','stroke-width':4.5,'stroke-linecap':'round','stroke-linejoin':'round'},gTick);
/* distillation */
const pDist=mkPath('M1478,360 V190 Q1478,172 1460,172 H1223 Q1205,172 1205,190 V199',gLines,C.LAV,5);
const gDistLbl=E('g',{},gOver);
E('rect',{x:1255,y:152,width:170,height:40,rx:20,fill:'#211A55',stroke:C.LAV,'stroke-width':2},gDistLbl);
T(gDistLbl,'Distillation',1340,180,26,700,'#fff');
/* amber failover overlays */
const aDW=mkPath('M542,420 H592',gLines,C.AMB,6), aWO=mkPath('M746,420 H805',gLines,C.AMB,6);
const aOG=mkPath('M980,420 H1005 Q1020,420 1020,405 V312 Q1020,298 1034,298 H1060',gLines,C.AMB,6);
const aGM=mkPath('M1350,275 H1365 Q1380,275 1380,290 V405 Q1380,420 1390,420 H1395',gLines,C.AMB,6);
const aF2=mkPath('M1555,432 Q1592,432 1592,470 V510 Q1592,540 1608,540 H1625',gLines,C.AMB,6);
const gX=E('g',{transform:'translate(985,840)'},gOver);
E('path',{d:'M-15,-15 L15,15 M15,-15 L-15,15',stroke:C.AMB,'stroke-width':6,'stroke-linecap':'round'},gX);
const gFo=E('g',{},gOver);
E('rect',{x:770,y:288,width:130,height:40,rx:20,fill:C.AMB},gFo);T(gFo,'Failover',835,316,26,700,C.INK);
const gGov=E('g',{},gOver);
E('rect',{x:420,y:596,width:310,height:80,rx:24,fill:'rgba(255,255,255,.14)',stroke:'#fff','stroke-width':2},gGov);
T(gGov,'Failover Stays',575,630,26,600,'#fff');T(gGov,'Behind the Data Warden',575,661,26,600,'#fff');

/* scene 3: local-only explainer (narration: attachments and scanned documents are local only; never leave our own GPU farm) */
const gExp=E('g',{},gOver);
E('rect',{x:880,y:470,width:860,height:220,rx:22,fill:'rgba(255,255,255,0.075)',stroke:'rgba(185,168,245,.7)','stroke-width':2.5},gExp);
T(gExp,'Local Only Content',912,516,28,700,'#fff','start');
const expP1=E('g',{},gExp), expP2=E('g',{},gExp), expP3=E('g',{},gExp);
[[expP1,912,'Attachments',186],[expP2,1118,'Scanned Documents',273]].forEach(([g,x,s,w])=>{E('rect',{x,y:540,width:w,height:46,rx:23,fill:'rgba(93,63,211,.55)',stroke:C.LAV,'stroke-width':2},g);T(g,s,x+w/2,571,26,600,'#fff');});
E('rect',{x:914,y:631,width:22,height:18,rx:3,fill:'none',stroke:'#fff','stroke-width':3},expP3);
E('path',{d:'M918,631 V625 a7,7 0 0 1 14,0 V631',fill:'none',stroke:'#fff','stroke-width':3,'stroke-linecap':'round'},expP3);
T(expP3,'Never Leaves Our Own GPU Farm',952,650,30,700,'#fff','start');
E('path',{d:'M1205,468 V366',fill:'none',stroke:C.LAV,'stroke-width':4.5,'stroke-linecap':'round'},expP3);
E('path',{d:'M0,0 L-16,9.5 L16,9.5 Z',fill:C.LAV,transform:'translate(1205,352) rotate(0) translate(0,0)'},expP3);
/* local only chip + attachment + masked card */
const gLocal=E('g',{},gOver);
E('rect',{x:795,y:182,width:150,height:38,rx:8,fill:C.RED},gLocal);T(gLocal,'Local Only',870,209,26,700,'#fff');
const gAtt=E('g',{},gOver);
E('rect',{x:-131,y:-28,width:262,height:56,rx:12,fill:'#2A2063',stroke:C.LAV,'stroke-width':2.5},gAtt);
T(gAtt,'Scanned Bill · PDF',0,9,26,600,'#fff');
const gMC=E('g',{},gOver);
E('rect',{x:-125,y:-62,width:250,height:124,rx:14,fill:'#2A2063',stroke:C.LAV,'stroke-width':2.5},gMC);
T(gMC,'[Name]',0,-14,26,600,'#fff');T(gMC,'••••••-••-5521',0,17,26,600,'#fff');T(gMC,'ACC-•••-2041',0,48,26,600,'#fff');

/* sample message card (scene 2) */
const gCard=E('g',{},gTop);
const cardInner=E('g',{},gCard);
E('rect',{x:369,y:150,width:600,height:146,rx:18,fill:'#2A2063',stroke:C.LAV,'stroke-width':2.5},cardInner);
const defs=document.querySelector('#stage defs');
const sg=E('linearGradient',{id:'scanG',x1:0,y1:0,x2:1,y2:0},defs);
[[0,0],[.5,.30],[1,0]].forEach(([o,a])=>E('stop',{offset:o,'stop-color':C.LAV,'stop-opacity':a},sg));
const cc=E('clipPath',{id:'cardClip'},defs);E('rect',{x:371,y:152,width:596,height:142,rx:16},cc);
const scan=E('rect',{x:0,y:152,width:170,height:142,fill:'url(#scanG)','clip-path':'url(#cardClip)'},cardInner);
const cardTag=T(gTop,'Sample Message · Fictional Data',369,140,26,600,C.LAV,'start');
const beam=E('path',{d:'M622,345 L716,345 L960,296 L378,296 Z',fill:'rgba(93,63,211,.35)'},gTop);
const TOK=[{a:['Mei Ling T.','[Name]'],sw:n(2,5.35)},{a:['900101-18-5521','••••••-••-5521'],sw:n(2,6.2)},{a:['ACC-000-2041','ACC-•••-2041'],sw:n(2,7.35)}];
const lines=[
 {y:194,parts:['tok0','  ·  NRIC  ','tok1']},{y:232,parts:['tok2']},{y:270,parts:[' My WiFi drops every evening'.trim()]}
];
const cardRects=[],cardTexts=[];
lines.forEach(l=>{
  const g=E('g',{},cardInner);const pills=[];
  for(let k=0;k<3;k++)pills.push(E('rect',{rx:8,fill:C.PUR,opacity:0},g));
  const t=E('text',{x:397,y:l.y,'font-size':28,'font-weight':600,fill:'#fff',style:'white-space:pre'},g);
  cardTexts.push({t,l,pills});
});
function drawCard(t){
  cardTexts.forEach(ct=>{
    let s='',marks=[];
    ct.l.parts.forEach(p=>{
      if(p.startsWith('tok')){const k=+p.slice(3);const sw=t>=TOK[k].sw?1:0;const str=TOK[k].a[sw];marks.push({k,from:s.length,len:str.length,sw});s+=str;}
      else s+=p;
    });
    ct.t.textContent=s;
    ct.pills.forEach(r=>r.setAttribute('opacity',0));
    marks.forEach((m,i)=>{
      const x0=ct.t.getStartPositionOfChar(m.from).x, w=ct.t.getSubStringLength(m.from,m.len);
      const r=ct.pills[i];const op=P(t,TOK[m.k].sw-.28,TOK[m.k].sw-.02);
      r.setAttribute('x',x0-5);r.setAttribute('y',ct.l.y-29);r.setAttribute('width',w+10);r.setAttribute('height',40);r.setAttribute('opacity',op);
    });
  });
}

/* audit panel */
const gAudit=E('g',{},cam);
const AW=554,AH=222;
const aBox=mkBox(gAudit,0,0,AW,AH,20);
aBox.r.setAttribute('fill','#241B5E');aBox.r.setAttribute('stroke',C.LAV);
T(aBox.g,'Audit Trail',20,38,28,700,'#fff','start');
const COLX=[20,223,329,424];
const hdr=['Version','Time','Actor','Outcome'].map((h,i)=>T(aBox.g,h,COLX[i],78,26,600,C.LAV,'start'));
E('path',{d:`M14,90 H${AW-14}`,stroke:C.LAV,'stroke-width':1.5,opacity:.5},aBox.g);
const ROWS=[['Next Step Rule v1','09:44:12','Agent','Released',C.GRN],['Check Model v1','09:44:20','Agent','Escalated',C.AMB],['Warden Rule v1','09:44:27','System','Blocked',C.LAV]];
const rowG=ROWS.map((r,i)=>{const g=E('g',{},aBox.g);r.slice(0,4).forEach((c,j)=>T(g,c,COLX[j],122+i*36,26,j==3?700:400,j==3?r[4]:'#fff','start'));return g;});

/* dots */
const dots=[];for(let i=0;i<40;i++)dots.push(E('circle',{r:8,fill:'#fff',cx:0,cy:0},gDots));
let di=0;
function dot(o,s,col,r,op){const d=dots[di++];if(!d)return;const p=ptAt(o,s);d.style.display='';d.setAttribute('cx',p.x.toFixed(1));d.setAttribute('cy',p.y.toFixed(1));d.setAttribute('r',r||8);d.setAttribute('fill',col||'#fff');d.setAttribute('opacity',(op==null?1:op).toFixed(3));}
function flow(o,t,t0,dur,col,r){if(t<t0||t>t0+dur)return;const u=(t-t0)/dur;dot(o,u*o.L,col,r,Math.min(1,u*8,(1-u)*8));}
function flowRep(o,t,a,b,period,dur,col,r){for(let t0=a;t0<b;t0+=period)flow(o,t,t0,dur,col,r);}

/* ---------- screen layer ---------- */
const gScr=document.getElementById('screen'), gBand=document.getElementById('band');
const title=T(gScr,'How AIRIS Governs Every AI Decision',96,112,52,700,'#fff','start');
const illus=T(gScr,'Illustrative simulation',1824,72,18,400,'#fff','end');illus.setAttribute('opacity',.7);
const gClose=E('g',{},gScr);
const AH_=125, AW_=AH_*600/308;
const closeAiris=IMG(gClose,LOGO+'Airis_Logo_White.png',960-AW_/2,150,AW_,AH_);
const closeLines=['The Least AI Necessary','Data Protected by Design','Results You Can Audit'].map((s,i)=>{
  const g=E('g',{},gClose);const cy=420+i*112;
  const t=T(g,s,0,cy+18,54,600,'#fff','start');
  const c=E('g',{},g);E('circle',{r:30,fill:'rgba(93,63,211,.9)',stroke:'#fff','stroke-width':3.5},c);
  const ck=E('path',{d:'M-13,0 L-4,10 L14,-10',fill:'none',stroke:'#fff','stroke-width':6,'stroke-linecap':'round','stroke-linejoin':'round'},c);
  return {g,t,c,ck,cy};
});
const DH=AH_*0.624, DW=DH*480/118;
const closeD3=IMG(gClose,LOGO+'Daythree_Logo_White.png',1824-DW,930-DH,DW,DH);
// band
E('rect',{x:0,y:960,width:1920,height:120,fill:C.PUR},gBand);
const bandLogo=IMG(gBand,LOGO+'Daythree_Logo_White.png',1920-44-28*480/118,1006,28*480/118,28);
const capT=T(gBand,'',960,1033,38,600,'#fff');

function layoutClose(){
  const w=Math.max(...closeLines.map(l=>l.t.getComputedTextLength()));
  const x0=960-(60+26+w)/2;
  closeLines.forEach(l=>{l.t.setAttribute('x',x0+86);l.c.setAttribute('transform',`translate(${x0+30},${l.cy})`);});
}

/* ---------- render ---------- */
const CAMK=(()=>{const a=n(2,-0.1),b=n(2,1.0),c=n(3,-0.2),d=n(3,1.1);return {a,b,c,d};})();
function camera(t){
  const k=CAMK;
  let cx=320,cy=420,s=1.5;
  const p1=P(t,k.a,k.b); cx=mix(cx,650,p1);cy=mix(cy,360,p1);
  const p2=P(t,k.c,k.d); cx=mix(cx,960,p2);cy=mix(cy,480,p2);s=mix(s,1,p2);
  cam.setAttribute('transform',`translate(960,480) scale(${s.toFixed(4)}) translate(${-cx.toFixed(2)},${-cy.toFixed(2)})`);
}
function render(t){
  di=0;dots.forEach(d=>d.style.display='none');
  camera(t);
  const S1=n(1,0),S2=st[1],S3=st[2],S4=st[3],S5=st[4],S6=st[5],S7=st[6],S8=st[7];
  /* ---- scene 1 ---- */
  const lt=[n(1,1.5),n(1,2.0),n(1,2.8),n(1,3.6)];
  const settle2=1-.65*P(t,n(2,0),n(2,1.2));
  pills.forEach((b,i)=>{
    const ap=P(t,n(1,0.35+.18*i),n(1,0.95+.18*i));
    show(b.g,ap);b.g.setAttribute('transform',`translate(${((1-ap)*-24).toFixed(1)},0)`);
    const l=P(t,lt[i],lt[i]+.4)*settle2; styleBox(b,l);
    const dr=P(t,lt[i]-.1,lt[i]+.55);
    setP(pCh[i],dr,(.42+.58*P(t,lt[i],lt[i]+.4))*mix(1,.55,P(t,n(2,0),n(2,1.2))),4.5,C.LAV);
    if(t<n(2,0.4)) flowRep(pCh[i],t,lt[i]+.5,n(2,0.0),1.25,1.05,'#fff',8);
  });
  const dA=P(t,n(1,0.8),n(1,1.5));show(bDaisy.g,dA);
  styleBox(bDaisy,P(t,n(1,5.7),n(1,6.1))*(1-.65*P(t,n(2,0),n(2,1.2))));
  /* ---- scene 2 ---- */
  const cardQ=P(t,n(2,7.7),n(2,8.2));
  const cp=P(t,n(2,0.2),n(2,1.7));
  const cop=lin(t,n(2,0.2),n(2,0.8))*(1-cardQ);
  if(t>n(2,0.15)&&cop>0){
    const sx=mix(452,669,cp),sy=mix(420,223,cp),sc=mix(.3,1,cp);
    let fx=sx,fy=sy,fs=sc;
    if(cardQ>0){fx=mix(sx,669,cardQ);fy=mix(sy,420,cardQ);fs=mix(sc,.2,cardQ);}
    show(gCard,cop);gCard.setAttribute('transform',`translate(${fx.toFixed(2)},${fy.toFixed(2)}) scale(${fs.toFixed(4)}) translate(-669,-223)`);
    drawCard(t);
  }else show(gCard,0);
  const settled=P(t,n(2,1.7),n(2,2.4))*(1-cardQ);
  cardTag.setAttribute('opacity',settled.toFixed(3));beam.setAttribute('opacity',settled.toFixed(3));
  const scp=lin(t,n(2,2.4),n(2,4.3));
  if(scp>0&&scp<1){scan.style.display='';scan.setAttribute('x',(300+ease(scp)*670).toFixed(1));scan.setAttribute('opacity',Math.min(1,scp*10,(1-scp)*10).toFixed(3));}else scan.style.display='none';
  setP(pDW,P(t,n(2,1.0),n(2,1.9)),mix(1,.55,P(t,n(3,0),n(3,1))),4.5,C.LAV);
  const wA=P(t,n(2,1.5),n(2,2.4));show(gWarden,wA);
  const wl=P(t,n(2,2.2),n(2,2.7)); styleShield(Math.max(wl*(1-.4*P(t,n(3,0),n(3,1))),0));
  show(wSub,P(t,n(2,2.8),n(2,3.4)));
  /* ---- scene 3 ---- */
  const bp=P(t,n(3,0.3),n(3,2.0));
  bm.setAttribute('stroke-dashoffset',(bmL*(1-bp)).toFixed(1));
  show(gBound,bp>0?1:0);bFill.setAttribute('opacity',bp.toFixed(3));
  show(bLabel,P(t,n(3,1.5),n(3,2.1)));
  const gA=P(t,n(3,1.2),n(3,1.9));show(bGPU.g,gA);
  const gpuLit=Math.max(P(t,n(3,5.2),n(3,5.6))*(1-P(t,n(3,6.4),n(3,6.9))), P(t,n(3,7.3),n(3,7.7))*(1-P(t,n(3,8.2),n(3,8.4)+.3)));
  const ln2=(P(t,n(4,10.24),n(4,10.64))*(1-P(t,n(4,13.57),n(4,13.97))));
  styleBox(bGPU,Math.max(gpuLit,ln2,P(t,n(7,8.6),n(7,8.9))*(1-P(t,n(7,9.5),n(7,9.9)))*.0));
  gpuSub.setAttribute('opacity',P(t,n(4,10.2),n(4,10.7)).toFixed(3));
  // attachment
  const attA=P(t,n(3,1.7),n(3,2.3)), tr=P(t,n(3,3.8),n(3,5.2));
  const attO=attA*(1-P(t,n(3,5.1),n(3,5.5)));
  setP(pLO,P(t,n(3,3.6),n(3,4.4)),mix(1,.5,P(t,n(4,0),n(4,1))),4.5,C.LAV);
  if(attO>0.003){
    const pt=tr<=0?{x:669,y:322}:ptAt(pLO,tr*(pLO.L-135));
    const yy=tr<=0?mix(330,322,attA):pt.y;
    show(gAtt,attO);gAtt.setAttribute('transform',`translate(${pt.x.toFixed(1)},${(tr<=0?322:pt.y).toFixed(1)})`);
  }else show(gAtt,0);
  show(gLocal,P(t,n(3,4.3),n(3,4.8)));
  const expO=(t>=n(4,0.6)||t<n(3,2.6))?0:P(t,n(3,2.7),n(3,3.3))*(1-P(t,n(4,0.0),n(4,0.5)));
  show(gExp,expO);
  show(expP1,P(t,n(3,2.9),n(3,3.4)));show(expP2,P(t,n(3,3.6),n(3,4.1)));show(expP3,P(t,n(3,5.9),n(3,6.5)));
  /* ---- scene 4 ---- */
  show(bOrch.g,P(t,n(4,0.5),n(4,1.2)));
  styleBox(bOrch,P(t,n(4,0.9),n(4,1.3))*(1-.6*P(t,n(4,2.4),n(4,3.2))));
  setP(pWO,P(t,n(4,1.0),n(4,1.7)),P(t,n(4,1.0),n(4,1.3)),4.5,C.LAV);
  const fan=P(t,n(4,2.4),n(4,3.4));
  const L1=P(t,n(4,3.6),n(4,4.0))*(1-P(t,n(4,9.67),n(4,10.07)));
  const L2=ln2;
  const L3=P(t,n(4,14.04),n(4,14.44))*(1-P(t,n(5,0.1),n(5,0.8)));
  const thick=P(t,n(6,5.6),n(6,9.5));
  const wLoc=5+7*thick, wExt=5-3*thick, extOp=1-.45*thick;
  const failBreak=P(t,n(7,7.7),n(7,8.3));
  const extFail=1-.7*failBreak;
  show(bRules.g,P(t,n(4,2.6),n(4,3.2)));styleBox(bRules,L1);
  show(bExt.g,P(t,n(4,2.9),n(4,3.5))*extFail*(1-.45*thick*0+0)*1);styleBox(bExt,L3);
  setP(pOR,fan,P(t,n(4,2.4),n(4,2.8))*(.45+.55*L1),5,C.LAV);
  setP(pOG,fan,P(t,n(4,2.4),n(4,2.8))*(.45+.55*Math.max(L2,thick)),wLoc,C.LAV);
  setP(pOE,P(t,n(4,2.6),n(4,3.6)),P(t,n(4,2.6),n(4,3.0))*(.45+.55*L3)*extOp*extFail,wExt,C.LAV);
  // lit lane lines turn white
  [[pOR,L1],[pOG,L2],[pOE,L3]].forEach(([o,l])=>{if(l>0)o.p.setAttribute('stroke',rgba(mix(185,255,l),mix(168,255,l),mix(245,255,l),1));});
  flowRep(pOR,t,n(4,3.8),n(4,9.5),1.5,1.0,C.LAV,8);
  flowRep(pOG,t,n(4,10.4),n(4,13.4),1.5,1.1,C.LAV,8);
  show(gTok,P(t,n(4,8.0),n(4,8.6)));
  show(bExt.g,P(t,n(4,2.9),n(4,3.5))*extFail);
  show(gMasked,P(t,n(4,14.4),n(4,15.0))*extFail);
  // masked card
  const mcA=lin(t,n(4,15.6),n(4,16.1)), mcT=P(t,n(4,16.2),n(4,18.3)), mcOut=P(t,n(4,18.7),n(4,19.3));
  if(mcA>0&&t<n(5,0.5)){
    const s0=70,s1=361;const s=mcT<=0?s0:mix(s0,s1,mcT)+mcOut*(pOE.L-s1);
    const pt=ptAt(pOE,s);
    show(gMC,mcA*(1-mcOut));gMC.setAttribute('transform',`translate(${pt.x.toFixed(1)},${pt.y.toFixed(1)})`);
  }else show(gMC,0);
  bCross.setAttribute('opacity',(Math.sin(Math.PI*lin(t,n(4,17.0),n(4,18.0)))*.95).toFixed(3));
  /* ---- scene 5 ---- */
  const mg=P(t,n(5,0.3),n(5,1.3));
  show(bGate.g,P(t,n(5,0.4),n(5,1.2)));
  const gateLit=P(t,n(5,1.5),n(5,1.9))*(1-.5*P(t,n(5,2.6),n(5,3.2)));
  const pp=P(t,n(5,6.6),n(5,7.2)),pf=P(t,n(5,8.6),n(5,9.3));
  styleBox(bGate,Math.max(gateLit, P(t,n(5,6.5),n(5,6.9))*(1-P(t,n(5,7.6),n(5,8.0))), P(t,n(5,8.5),n(5,8.9))*(1-P(t,n(5,9.9),n(5,10.3)))));
  setP(pGM,mg,P(t,n(5,.3),n(5,.8))*(.55+.45*Math.max(L2,thick)),wLoc,C.LAV);
  setP(pRM,mg,P(t,n(5,.3),n(5,.8))*.8,5,C.LAV);
  setP(pEM,mg,P(t,n(5,.3),n(5,.8))*.8*extOp*extFail,wExt,C.LAV);
  [pGM,pRM,pEM].forEach(o=>o.p.setAttribute('stroke',C.LAV));
  if(t<n(5,2.6)){flow(pRM,t,n(5,1.6),0.7,C.LAV,8);flow(pGM,t,n(5,1.6),0.9,C.LAV,8);flow(pEM,t,n(5,1.6),1.4,C.LAV,8);}
  const gold=P(t,n(5,2.7),n(5,3.5));show(bGold.g,gold);
  goldCards.forEach((r,i)=>r.setAttribute('opacity',P(t,n(5,3.0+.3*i),n(5,3.4+.3*i)).toFixed(3)));
  styleBox(bGold,P(t,n(5,4.3),n(5,4.7))*(1-P(t,n(5,5.6),n(5,6.0))));
  setP(pGold,P(t,n(5,3.3),n(5,4.0)),P(t,n(5,3.3),n(5,3.6)),4.5,C.LAV);
  if(t>n(5,4.4)&&t<n(5,6.2)) flow(pGold,t,n(5,4.6),.8,C.W,8);
  show(bRel.g,P(t,n(5,6.5),n(5,7.0)));styleBox(bRel,P(t,n(5,7.8),n(5,8.2))*(1-P(t,n(5,9.0),n(5,9.5))),[127,209,163]);
  bRel.r.setAttribute('stroke',rgba(127,209,163,1));
  show(tPass,P(t,n(5,6.5),n(5,7.0)));
  setP(pPass,pp,P(t,n(5,6.6),n(5,6.9)),5,C.GRN);
  const tk=P(t,n(5,7.0),n(5,7.4));show(gTick,tk);gTick.setAttribute('transform',`translate(${tkPt.x.toFixed(1)},${tkPt.y.toFixed(1)}) scale(${mix(.4,1,tk).toFixed(3)})`);
  flow(pPass,t,n(5,7.4),.8,C.GRN,9);
  show(tFail,P(t,n(5,8.5),n(5,9.0)));
  show(bFb.g,P(t,n(5,9.0),n(5,9.6)));bFb.r.setAttribute('stroke',rgba(242,196,109,1));styleBox(bFb,P(t,n(5,10.4),n(5,10.8))*(1-P(t,n(5,11.4),n(5,11.8)))*.8,[242,196,109]);
  show(bHr.g,P(t,n(5,11.0),n(5,11.6)));styleBox(bHr,P(t,n(5,12.2),n(5,12.5))*.8,[242,196,109]);
  setP(pF1,pf,P(t,n(5,8.6),n(5,8.9)),5,C.AMB);
  setP(pF2,P(t,n(5,11.0),n(5,11.6)),P(t,n(5,11.0),n(5,11.3)),5,C.AMB);
  flow(pF1,t,n(5,9.6),.8,C.AMB,9);flow(pF2,t,n(5,11.7),.9,C.AMB,9);
  /* ---- scene 6 ---- */
  setP(pDist,P(t,n(6,0.4),n(6,1.9)),P(t,n(6,.4),n(6,.8)),5,C.LAV);
  show(gDistLbl,P(t,n(6,2.0),n(6,2.6)));
  const cg=P(t,n(6,1.2),n(6,4.0));
  show(gCompact,cg);gCompact.setAttribute('transform',`translate(1205,319) scale(${mix(.15,1,cg).toFixed(3)}) translate(-1205,-319)`);
  if(t>n(6,1.9)&&t<n(7,0.2)){const per=2.6;const u=((t-n(6,1.9))%per)/per;dot(pDist,u*pDist.L,C.W,8,1);}
  if(t>n(6,5.9)&&t<n(7,0.2)){flowRep(pOG,t,n(6,5.9),n(7,0.0),1.1,.9,C.W,mix(8,12,thick));}
  /* ---- scene 7 ---- */
  const dimIn=P(t,n(7,0.1),n(7,0.9)), dock=P(t,n(7,6.8),n(7,7.5));
  const dimV=1-.88*dimIn+.88*dock;
  gDiag.setAttribute('opacity',dimV.toFixed(3));
  gBound.setAttribute('opacity',(1-.8*dimIn+.8*dock).toFixed(3));
  const au=dimIn;
  show(gAudit,au);
  const bigS=1.65,sc=mix(bigS,1,dock);
  const ccx=mix(960,1115,dock), ccy=mix(440,640,dock)+(1-dimIn)*90;
  xf(gAudit,ccx-AW/2,ccy-AH/2,1,0,0);  // translate to place top-left
  gAudit.setAttribute('transform',`translate(${ccx.toFixed(2)},${ccy.toFixed(2)}) scale(${sc.toFixed(4)}) translate(${-AW/2},${-AH/2})`);
  const hl=[n(7,2.5),n(7,3.8),n(7,4.9),n(7,6.1)];
  hdr.forEach((h,i)=>{const a=P(t,hl[i],hl[i]+.25)*(1-P(t,hl[i]+.9,hl[i]+1.2));h.setAttribute('fill',a>0?rgba(mix(185,255,a),mix(168,255,a),mix(245,255,a),1):C.LAV);});
  rowG.forEach((g,i)=>{const a=P(t,n(7,2.0+1.4*i),n(7,2.5+1.4*i));show(g,a);g.setAttribute('transform',`translate(0,${((1-a)*12).toFixed(1)})`);});
  styleBox(aBox,0);aBox.r.setAttribute('fill','#241B5E');aBox.r.setAttribute('stroke',C.LAV);
  // failover
  show(gX,P(t,n(7,8.0),n(7,8.4)));
  show(gFo,P(t,n(7,7.9),n(7,8.3)));
  const am=n(7,7.9);
  const sgm=[[aDW,0,.4],[aWO,.4,.8],[aOG,.8,1.4],[aGM,1.4,1.8],[aF2,1.8,2.2]];
  sgm.forEach(([o,a,b])=>{const d=lin(t,am+a,am+b);setP(o,d,d>0?1:0,6,C.AMB);});
  const route=[[pDW,0,.4],[pWO,.4,.8],[pOG,.8,1.4],[pGM,1.4,1.8],[pF2,1.8,2.2]];
  route.forEach(([o,a,b])=>flow(o,t,am+a,b-a,C.AMB,10));
  const govA=P(t,n(7,8.2),n(7,8.8));show(gGov,govA);
  wRing.setAttribute('opacity',(govA*(.55+.45*Math.sin((t-n(7,8.2))*5))).toFixed(3));
  styleBox(bHr,Math.max(P(t,n(7,10.0),n(7,10.3))*.9,P(t,n(5,12.2),n(5,12.5))*.8*(t<n(6,0)?1:0)),[242,196,109]);
  if(t>=S6)styleBox(bHr,P(t,n(7,10.0),n(7,10.3))*.9,[242,196,109]);
  if(t>=n(7,8.7)&&t<n(7,10.4)){styleBox(bGPU,Math.max(ln2,P(t,n(7,8.9),n(7,9.2))*(1-P(t,n(7,9.7),n(7,10.1)))*.9));}
  /* ---- scene 8 ---- */
  const o8=P(t,S8,S8+.9);
  if(o8>0){gDiag.setAttribute('opacity',(dimV*(1-.99*o8)).toFixed(3));gBound.setAttribute('opacity',(1-.8*dimIn+.8*dock)*(1-.99*o8));gAudit.setAttribute('opacity',(1-o8).toFixed(3));}
  show(gClose,t>=S8?1:0);
  closeAiris.setAttribute('opacity',P(t,n(8,.1),n(8,.7)).toFixed(3));
  closeD3.setAttribute('opacity',P(t,n(8,.5),n(8,1.1)).toFixed(3));
  [n(8,.7),n(8,2.45),n(8,4.6)].forEach((a,i)=>{const l=closeLines[i];const p=P(t,a,a+.5);l.g.setAttribute('opacity',p.toFixed(3));l.g.setAttribute('transform',`translate(0,${((1-p)*16).toFixed(1)})`);
    const ck=P(t,a+.15,a+.65);l.ck.setAttribute('stroke-dasharray','40 40');l.ck.setAttribute('stroke-dashoffset',(40*(1-ck)).toFixed(1));});
  /* ---- screen overlays ---- */
  title.setAttribute('opacity',(P(t,.2,.9)*(1-P(t,3.0,3.6))).toFixed(3));
  bandLogo.setAttribute('opacity',(1-P(t,S8-.1,S8+.4)).toFixed(3));
  let ct='',co=0;
  S.captions.forEach((c,i)=>{const nx=S.captions[i+1];const held=nx&&nx.a-c.b<0.01;const b=held?c.b+.12:c.b;const o=clamp((t-c.a)/.12)*clamp((b-t)/.12);if(o>co){co=o;ct=c.text;}});
  capT.textContent=ct;capT.setAttribute('opacity',co.toFixed(3));
}
window.render=render;
window.ready=document.fonts.load('600 38px "Source Sans Pro"').then(()=>Promise.all([document.fonts.load('400 26px "Source Sans Pro"'),document.fonts.load('700 26px "Source Sans Pro"'),document.fonts.ready])).then(()=>{layoutClose();});
})();
