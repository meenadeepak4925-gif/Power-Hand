import { useState, useEffect, useRef, useCallback } from "react";

const W = 640, H = 480;

const PC = {
  magic:    { core:"#fff", c1:"#f8f0ff", c2:"#dd00ff", c3:"#8800cc", c4:"#220033", glow:"#cc00ff", ma:"#9900ff", mb:"#ff88ff" },
  fire:     { core:"#fff", c1:"#fff8c0", c2:"#ff9500", c3:"#ff3300", c4:"#330000", glow:"#ff6600", ma:"#ff3300", mb:"#ffee00" },
  lightning:{ core:"#fff", c1:"#f0eeff", c2:"#9966ff", c3:"#4422cc", c4:"#110033", glow:"#8855ff", ma:"#4422cc", mb:"#ddccff" },
  ice:      { core:"#fff", c1:"#eeffff", c2:"#33ddff", c3:"#0088cc", c4:"#001133", glow:"#00ccff", ma:"#0077bb", mb:"#aaeeff" },
  plasma:   { core:"#fff", c1:"#f0ffdd", c2:"#88ff00", c3:"#33aa00", c4:"#001100", glow:"#66ff00", ma:"#33aa00", mb:"#ccff66" },
};

function newHandState(id) {
  return { id, palmPos:null, fist:0, drawing:false, drawPts:[], velX:0, velY:0, prevX:null, prevY:null, throwCD:0 };
}

function mirrorLM(lm) { return lm.map(p=>({x:(1-p.x)*W, y:p.y*H, z:p.z||0})); }
function palmCenter(lm){ const ids=[0,5,9,13,17]; return {x:ids.reduce((s,i)=>s+lm[i].x,0)/ids.length, y:ids.reduce((s,i)=>s+lm[i].y,0)/ids.length}; }
function fistTightness(lm){ const wx=lm[0].x,wy=lm[0].y; const tips=[8,12,16,20],pips=[6,10,14,18]; let c=0; for(let i=0;i<4;i++){const td=Math.hypot(lm[tips[i]].x-wx,lm[tips[i]].y-wy),pd=Math.hypot(lm[pips[i]].x-wx,lm[pips[i]].y-wy);if(td<pd)c++;} return c/4; }
function airDrawGesture(lm){ return lm[8].y<lm[6].y-15 && lm[12].y>lm[10].y && lm[16].y>lm[14].y && lm[20].y>lm[18].y; }

export default function PowerHand() {
  const [power, setPower] = useState("magic");
  const [status, setStatus] = useState("👋 Show your hand to camera");
  const [statusType, setStatusType] = useState("");
  const [handCount, setHandCount] = useState(0);
  const [meters, setMeters] = useState([0,0]);
  const [camError, setCamError] = useState("");
  const [scriptsLoaded, setScriptsLoaded] = useState(false);

  const videoRef  = useRef(null);
  const camRef    = useRef(null);
  const lightRef  = useRef(null);
  const trailRef  = useRef(null);
  const projRef   = useRef(null);
  const fxRef     = useRef(null);
  const rafRef    = useRef(null);
  const timeRef   = useRef(0);
  const powerRef  = useRef("magic");
  const particles = useRef([]);
  const projectiles = useRef([]);
  const activeLMs  = useRef([]);
  const HS = useRef([newHandState(0), newHandState(1)]);

  // Load MediaPipe scripts
  useEffect(() => {
    const load = (src) => new Promise((res, rej) => {
      if (document.querySelector(`script[src="${src}"]`)) { res(); return; }
      const s = document.createElement("script");
      s.src = src; s.crossOrigin = "anonymous";
      s.onload = res; s.onerror = rej;
      document.head.appendChild(s);
    });
    Promise.all([
      load("https://cdn.jsdelivr.net/npm/@mediapipe/hands@0.4.1646424915/hands.js"),
      load("https://cdn.jsdelivr.net/npm/@mediapipe/camera_utils@0.3.1640029074/camera_utils.js"),
    ]).then(() => setScriptsLoaded(true)).catch(() => setCamError("Failed to load hand tracking library."));
  }, []);

  useEffect(() => { powerRef.current = power; }, [power]);

  // ── Drawing helpers ──────────────────────────────────────────────
  const drawAura = useCallback((ctx, px, py, orbR, pc, sc, t) => {
    ctx.save(); ctx.globalCompositeOperation="screen";
    const pulse = 1 + .14 * Math.sin(t*.09);
    [[orbR*3.5,"09"],[orbR*2.2,"18"],[orbR*1.4,"44"],[orbR,"99"]].forEach(([r,a])=>{
      const g=ctx.createRadialGradient(px,py,0,px,py,r*pulse);
      g.addColorStop(0,pc.core+"ff"); g.addColorStop(.2,pc.c1+"ee"); g.addColorStop(.45,pc.c2+a); g.addColorStop(.75,pc.c3+"22"); g.addColorStop(1,pc.c4+"00");
      ctx.beginPath(); ctx.arc(px,py,r*pulse,0,Math.PI*2); ctx.fillStyle=g; ctx.fill();
    });
    const cg=ctx.createRadialGradient(px,py,0,px,py,orbR*.45);
    cg.addColorStop(0,"#ffffff"); cg.addColorStop(.5,pc.c1+"ee"); cg.addColorStop(1,pc.c2+"00");
    ctx.beginPath(); ctx.arc(px,py,orbR*.45,0,Math.PI*2); ctx.fillStyle=cg; ctx.fill();
    [1.05,1.35,1.7].forEach((m,i)=>{
      const rr=orbR*m*(1+.08*Math.sin(t*.07+i*1.2)), al=(.6-i*.15)*sc;
      ctx.beginPath(); ctx.arc(px,py,rr,0,Math.PI*2);
      ctx.strokeStyle=pc.c2+Math.round(al*255).toString(16).padStart(2,"0"); ctx.lineWidth=(3.5-i)*sc;
      ctx.shadowBlur=25*sc; ctx.shadowColor=pc.glow; ctx.stroke();
    });
    ctx.restore();
  }, []);

  const drawBolt = useCallback((ctx, x1,y1,x2,y2,alpha,depth) => {
    if(depth<=0||alpha<.05)return;
    const dx=x2-x1,dy=y2-y1,len=Math.hypot(dx,dy); if(len<2)return;
    const segs=Math.max(3,Math.floor(len/16)), pts=[{x:x1,y:y1}];
    for(let i=1;i<segs;i++){const t=i/segs,p=(Math.random()-.5)*len*.3; pts.push({x:x1+dx*t+(-dy/len)*p,y:y1+dy*t+(dx/len)*p});}
    pts.push({x:x2,y:y2});
    ctx.save(); ctx.globalCompositeOperation="screen"; ctx.lineCap="round";
    ctx.strokeStyle=`rgba(100,80,255,${alpha*.4})`; ctx.lineWidth=depth*6; ctx.shadowBlur=30; ctx.shadowColor="#8855ff";
    ctx.beginPath(); ctx.moveTo(pts[0].x,pts[0].y); pts.slice(1).forEach(p=>ctx.lineTo(p.x,p.y)); ctx.stroke();
    ctx.strokeStyle=`rgba(230,220,255,${alpha})`; ctx.lineWidth=depth*1.2; ctx.shadowBlur=8;
    ctx.beginPath(); ctx.moveTo(pts[0].x,pts[0].y); pts.slice(1).forEach(p=>ctx.lineTo(p.x,p.y)); ctx.stroke();
    ctx.restore();
    if(depth>1&&Math.random()<.4){const bi=Math.floor(Math.random()*(pts.length-2))+1,ba=Math.atan2(dy,dx)+(Math.random()-.5)*Math.PI*.8; drawBolt(ctx,pts[bi].x,pts[bi].y,pts[bi].x+Math.cos(ba)*len*.45,pts[bi].y+Math.sin(ba)*len*.45,alpha*.55,depth-1);}
  }, []);

  const drawCrystal = useCallback((ctx,px,py,r,rot,alpha,sc)=>{
    ctx.save(); ctx.translate(px,py); ctx.rotate(rot); ctx.globalAlpha=alpha*sc; ctx.globalCompositeOperation="screen";
    for(let i=0;i<6;i++){const a=(i/6)*Math.PI*2,cx=Math.cos(a),cy=Math.sin(a); const g=ctx.createLinearGradient(0,0,cx*r,cy*r); g.addColorStop(0,"#fff"); g.addColorStop(.45,"#44eeff"); g.addColorStop(1,"transparent"); ctx.strokeStyle=g; ctx.lineWidth=2.5*sc; ctx.shadowBlur=16; ctx.shadowColor="#00ddff"; ctx.lineCap="round"; ctx.beginPath(); ctx.moveTo(0,0); ctx.lineTo(cx*r,cy*r); ctx.stroke(); [.3,.6].forEach(f=>{const bx=cx*r*f,by=cy*r*f,ba=a+Math.PI/2,bl=r*.2; ctx.beginPath(); ctx.moveTo(bx+Math.cos(ba)*bl,by+Math.sin(ba)*bl); ctx.lineTo(bx-Math.cos(ba)*bl,by-Math.sin(ba)*bl); ctx.stroke();});}
    ctx.restore();
  }, []);

  const drawTendrils = useCallback((ctx,px,py,orbR,pc,sc,t)=>{
    const count=Math.floor(4+sc*5); ctx.save(); ctx.globalCompositeOperation="screen";
    for(let i=0;i<count;i++){const ba=(i/count)*Math.PI*2+t*.018,len=orbR*(1.3+sc*.9+Math.sin(t*.05+i*1.1)*.3),curl=Math.sin(t*.04+i*.7)*Math.PI*.4*sc,ex=px+Math.cos(ba+curl)*len,ey=py+Math.sin(ba+curl)*len,cpx=px+Math.cos(ba+curl*.5)*len*.6,cpy=py+Math.sin(ba+curl*.5)*len*.6,al=(.4+.45*Math.sin(t*.07+i*.9))*sc; ctx.strokeStyle=pc.c2+Math.round(al*.6*255).toString(16).padStart(2,"0"); ctx.lineWidth=3.5*sc; ctx.shadowBlur=20; ctx.shadowColor=pc.glow; ctx.beginPath(); ctx.moveTo(px,py); ctx.quadraticCurveTo(cpx,cpy,ex,ey); ctx.stroke(); ctx.strokeStyle=pc.c1+Math.round(al*255).toString(16).padStart(2,"0"); ctx.lineWidth=1.2; ctx.beginPath(); ctx.moveTo(px,py); ctx.quadraticCurveTo(cpx,cpy,ex,ey); ctx.stroke();}
    ctx.restore();
  }, []);

  const spawnParticle = useCallback((x,y,pw,sc,opts={})=>{
    return {x:x+(Math.random()-.5)*20*sc*(opts.spread||1),y:y+(Math.random()-.5)*20*sc*(opts.spread||1),vx:Math.cos(opts.dir!==undefined?opts.dir+(Math.random()-.5)*(opts.spread2||1.2):Math.random()*Math.PI*2)*(Math.random()*3+.4)*sc,vy:Math.sin(opts.dir!==undefined?opts.dir+(Math.random()-.5)*(opts.spread2||1.2):Math.random()*Math.PI*2)*(Math.random()*3+.4)*sc,pw,life:1,decay:.01+Math.random()*.015,sz:(3+Math.random()*9)*Math.max(.6,sc*.75),ang:Math.random()*Math.PI*2,spin:(Math.random()-.5)*.15};
  }, []);

  const updateParticle = useCallback((p,pw,t)=>{
    p.x+=p.vx; p.y+=p.vy; p.ang+=p.spin;
    if(pw==="fire"){p.vy-=.18;p.vx+=(Math.random()-.5)*.4;}
    else if(pw==="lightning"){p.vx+=(Math.random()-.5)*1.2;p.vy+=(Math.random()-.5)*1.2;}
    else if(pw==="ice"){p.vx*=.93;p.vy*=.93;}
    else if(pw==="plasma"){p.vy-=.08;p.vx+=Math.sin(t*.1+p.ang)*.25;}
    else{p.vx+=Math.sin(t*.06+p.ang)*.22;p.vy+=Math.cos(t*.06+p.ang)*.22;}
    p.life-=p.decay; p.sz*=.974;
  }, []);

  const drawParticle = useCallback((ctx,p,pw)=>{
    if(p.sz<.3||p.life<=0)return;
    const pc=PC[pw], c=p.life>.6?pc.c1:p.life>.3?pc.c2:pc.c3;
    ctx.save(); ctx.globalAlpha=Math.max(0,p.life)*.9; ctx.globalCompositeOperation="screen"; ctx.shadowBlur=p.sz*4; ctx.shadowColor=c; ctx.fillStyle=c; ctx.beginPath();
    if(pw==="fire"){ctx.ellipse(p.x,p.y,p.sz*.45,p.sz,p.ang,0,Math.PI*2);}
    else if(pw==="ice"){ctx.save();ctx.translate(p.x,p.y);ctx.rotate(p.ang);ctx.moveTo(0,-p.sz);ctx.lineTo(p.sz*.5,0);ctx.lineTo(0,p.sz);ctx.lineTo(-p.sz*.5,0);ctx.closePath();ctx.restore();}
    else{ctx.arc(p.x,p.y,p.sz,0,Math.PI*2);}
    ctx.fill(); ctx.restore();
  }, []);

  const catmullSeg = (ctx,pts,i)=>{
    const p0=pts[Math.max(0,i-1)],p1=pts[i],p2=pts[Math.min(pts.length-1,i+1)],p3=pts[Math.min(pts.length-1,i+2)];
    const cp1x=p1.x+(p2.x-p0.x)/6,cp1y=p1.y+(p2.y-p0.y)/6,cp2x=p2.x-(p3.x-p1.x)/6,cp2y=p2.y-(p3.y-p1.y)/6;
    ctx.bezierCurveTo(cp1x,cp1y,cp2x,cp2y,p2.x,p2.y);
  };

  const drawSmoothTrail = useCallback((ctx,pts,pc)=>{
    if(pts.length<2)return;
    const now=Date.now(), maxAge=3500;
    [{w:w=>w*5.5,a:.35,c:pc.c3,blur:45},{w:w=>w*2.2,a:.65,c:pc.c2,blur:22},{w:w=>w*.55,a:1,c:pc.c1,blur:8}].forEach(pass=>{
      ctx.save(); ctx.globalCompositeOperation="screen"; ctx.lineCap="round"; ctx.lineJoin="round"; ctx.shadowColor=pc.glow;
      for(let i=0;i<pts.length-1;i++){
        const pt=pts[i],npt=pts[i+1]; if(!pt||!npt||pt.break||npt.break)continue;
        const age=(now-pt.t)/maxAge; if(age>=1)continue;
        ctx.globalAlpha=(1-age)*pass.a; ctx.strokeStyle=pass.c;
        ctx.lineWidth=pass.w(Math.max(.5,(1-age)*pt.sc*12+1.5)); ctx.shadowBlur=pass.blur*(1-age*.5);
        ctx.beginPath(); ctx.moveTo(pt.x,pt.y);
        if(i>0&&i<pts.length-2){catmullSeg(ctx,pts,i);}else{ctx.lineTo(npt.x,npt.y);}
        ctx.stroke();
      }
      ctx.restore();
    });
  }, []);

  // ── Main loop ──────────────────────────────────────────────────
  const loop = useCallback(()=>{
    const pw = powerRef.current;
    const t  = ++timeRef.current;
    const vid = videoRef.current;
    const camCtx  = camRef.current?.getContext("2d");
    const lightCtx= lightRef.current?.getContext("2d");
    const trlCtx  = trailRef.current?.getContext("2d");
    const projCtx = projRef.current?.getContext("2d");
    const fxCtx   = fxRef.current?.getContext("2d");
    if(!camCtx)return;

    // Camera
    if(vid && vid.readyState>=2){camCtx.save();camCtx.translate(W,0);camCtx.scale(-1,1);camCtx.drawImage(vid,0,0,W,H);camCtx.restore();}

    fxCtx.clearRect(0,0,W,H);
    projCtx.clearRect(0,0,W,H);

    // Fade trail
    trlCtx.save(); trlCtx.globalCompositeOperation="destination-out"; trlCtx.fillStyle="rgba(0,0,0,0.008)"; trlCtx.fillRect(0,0,W,H); trlCtx.restore();

    // Trails per hand
    const pc=PC[pw];
    HS.current.forEach(hs=>{
      if(hs.drawPts.length<2)return;
      let seg=[];
      hs.drawPts.forEach(pt=>{if(pt.break){if(seg.length>=2)drawSmoothTrail(trlCtx,seg,pc);seg=[];}else seg.push(pt);});
      if(seg.length>=2)drawSmoothTrail(trlCtx,seg,pc);
      const now=Date.now(); hs.drawPts=hs.drawPts.filter(p=>now-p.t<4000);
    });

    // Particles
    particles.current=particles.current.filter(p=>p.life>0);
    particles.current.forEach(p=>{updateParticle(p,pw,t);drawParticle(fxCtx,p,pw);});

    // Projectiles
    projectiles.current=projectiles.current.filter(p=>p.life>0);
    projectiles.current.forEach(proj=>{
      proj.trail.push({x:proj.x,y:proj.y});
      if(proj.trail.length>28)proj.trail.shift();
      proj.x+=proj.vx; proj.y+=proj.vy; proj.age++;
      if(pw==="fire")proj.vy+=.2;
      if(particles.current.length<600)particles.current.push(spawnParticle(proj.x,proj.y,pw,proj.sc*.5,{spread:.4}));
      if(proj.x<-80||proj.x>W+80||proj.y<-80||proj.y>H+80||proj.age>90)proj.life=0;
      // Draw
      if(proj.life<=0)return;
      for(let i=1;i<proj.trail.length;i++){const a=proj.trail[i-1],b=proj.trail[i],tt=i/proj.trail.length; projCtx.save();projCtx.globalCompositeOperation="screen";projCtx.globalAlpha=tt*.8;projCtx.strokeStyle=pc.c2;projCtx.lineWidth=proj.sz*tt*1.5;projCtx.lineCap="round";projCtx.shadowBlur=proj.sz*3;projCtx.shadowColor=pc.glow;projCtx.beginPath();projCtx.moveTo(a.x,a.y);projCtx.lineTo(b.x,b.y);projCtx.stroke();projCtx.restore();}
      [[proj.sz*2.5,"18"],[proj.sz*1.5,"44"],[proj.sz,"cc"]].forEach(([r,a])=>{const g=projCtx.createRadialGradient(proj.x,proj.y,0,proj.x,proj.y,r);g.addColorStop(0,pc.core);g.addColorStop(.35,pc.c2+a);g.addColorStop(1,pc.c4+"00");projCtx.save();projCtx.globalCompositeOperation="screen";projCtx.beginPath();projCtx.arc(proj.x,proj.y,r,0,Math.PI*2);projCtx.fillStyle=g;projCtx.fill();projCtx.restore();});
    });

    // Ambient light
    lightCtx.clearRect(0,0,W,H);
    const lmArr=activeLMs.current;
    lmArr.forEach((_,hi)=>{
      const hs=HS.current[hi]; if(!hs.palmPos)return;
      const r=160+hs.fist*240, sc=Math.max(.1,hs.fist);
      lightCtx.save(); lightCtx.globalCompositeOperation="screen"; lightCtx.globalAlpha=.22+sc*.28;
      const g=lightCtx.createRadialGradient(hs.palmPos.x,hs.palmPos.y,0,hs.palmPos.x,hs.palmPos.y,r);
      g.addColorStop(0,pc.c2); g.addColorStop(.5,pc.c3+"88"); g.addColorStop(1,"transparent");
      lightCtx.fillStyle=g; lightCtx.fillRect(0,0,W,H); lightCtx.restore();
    });

    // Per-hand FX
    let anyDraw=false,anyMax=false,anyThrow=false;
    lmArr.forEach((lm,hi)=>{
      const hs=HS.current[hi]; if(!hs.palmPos)return;
      const sc=Math.max(.12,hs.fist), orbR=36+sc*72;
      // Aura (palm only)
      drawAura(fxCtx,hs.palmPos.x,hs.palmPos.y,orbR,pc,sc,t);
      if(pw!=="fire")drawTendrils(fxCtx,hs.palmPos.x,hs.palmPos.y,orbR,pc,sc,t);

      // Power extras
      const px=hs.palmPos.x,py=hs.palmPos.y;
      if(pw==="fire"){
        for(let i=0;i<Math.floor(sc*8);i++){const wx=px+(Math.random()-.5)*orbR,wy=py-orbR*(.2+Math.random()*.6),ht=(40+Math.random()*60)*sc,al=(.3+Math.random()*.5)*sc;fxCtx.save();fxCtx.globalCompositeOperation="screen";fxCtx.globalAlpha=al;fxCtx.strokeStyle=Math.random()>.5?pc.c2:pc.c3;fxCtx.lineWidth=2+Math.random()*4*sc;fxCtx.shadowBlur=20;fxCtx.shadowColor=pc.glow;fxCtx.beginPath();fxCtx.moveTo(wx,wy);fxCtx.bezierCurveTo(wx+(Math.random()-.5)*28,wy-ht*.35,wx+(Math.random()-.5)*28,wy-ht*.7,wx+(Math.random()-.5)*12,wy-ht);fxCtx.stroke();fxCtx.restore();}
        [.9,1.45,2.1].forEach((m,i)=>{const rr=orbR*m*(1+.06*Math.sin(t*.1+i));fxCtx.save();fxCtx.globalCompositeOperation="screen";fxCtx.globalAlpha=(.3-i*.08)*sc;fxCtx.strokeStyle=pc.c2;fxCtx.lineWidth=2.5;fxCtx.shadowBlur=18;fxCtx.shadowColor=pc.glow;fxCtx.beginPath();fxCtx.arc(px,py,rr,0,Math.PI*2);fxCtx.stroke();fxCtx.restore();});
      }
      if(pw==="lightning"){[4,8,12,16,20].forEach(i=>{if(Math.random()<.28*sc)drawBolt(fxCtx,px,py,lm[i].x,lm[i].y,.55+sc*.45,3);});if(sc>.7&&Math.random()<.18){const a=Math.random()*Math.PI*2;drawBolt(fxCtx,px,py,px+Math.cos(a)*280,py+Math.sin(a)*280,.5,2);}}
      if(pw==="ice"){drawCrystal(fxCtx,px,py,orbR*1.55,t*.007,.85,sc);drawCrystal(fxCtx,px,py,orbR*.75,-t*.012,.65,sc);if(sc>.45&&Math.random()<.35){const a=Math.random()*Math.PI*2,rl=orbR+Math.random()*80;fxCtx.save();fxCtx.globalCompositeOperation="screen";fxCtx.globalAlpha=.5*sc;fxCtx.strokeStyle=pc.c1;fxCtx.lineWidth=1.8;fxCtx.shadowBlur=12;fxCtx.shadowColor=pc.glow;fxCtx.beginPath();fxCtx.moveTo(px,py);fxCtx.lineTo(px+Math.cos(a)*rl,py+Math.sin(a)*rl);fxCtx.stroke();fxCtx.restore();}}
      if(pw==="plasma"){[4,8,12,16,20].forEach(i=>{if(Math.random()<.3*sc)drawBolt(fxCtx,px,py,lm[i].x,lm[i].y,.5+sc*.5,3);});[1.1,1.7].forEach((m,i)=>{const rr=orbR*m*(1+.1*Math.sin(t*.08+i*2.1));fxCtx.save();fxCtx.globalCompositeOperation="screen";fxCtx.globalAlpha=(.45-i*.15)*sc;fxCtx.strokeStyle=pc.c2;fxCtx.lineWidth=2.5;fxCtx.shadowBlur=22;fxCtx.shadowColor=pc.glow;fxCtx.setLineDash([8,6]);fxCtx.lineDashOffset=-t*.8;fxCtx.beginPath();fxCtx.arc(px,py,rr,0,Math.PI*2);fxCtx.stroke();fxCtx.setLineDash([]);fxCtx.restore();});}
      if(pw==="magic"){const hue=(t*1.8)%360;for(let arm=0;arm<3;arm++){fxCtx.save();fxCtx.globalCompositeOperation="screen";fxCtx.globalAlpha=.35*sc;fxCtx.beginPath();for(let s=0;s<60;s++){const a=s*.18+(arm/3)*Math.PI*2+t*.04,r=s*orbR*.04*sc,sx=px+Math.cos(a)*r,sy=py+Math.sin(a)*r;s===0?fxCtx.moveTo(sx,sy):fxCtx.lineTo(sx,sy);}fxCtx.strokeStyle=`hsl(${(hue+arm*120)%360},100%,65%)`;fxCtx.lineWidth=2.5;fxCtx.shadowBlur=20;fxCtx.shadowColor=`hsl(${hue},100%,70%)`;fxCtx.stroke();fxCtx.restore();}for(let i=0;i<6;i++){const a=t*.04+(i/6)*Math.PI*2,r=orbR*(1.3+.2*Math.sin(t*.06+i)),sx=px+Math.cos(a)*r,sy=py+Math.sin(a)*r;const sg=fxCtx.createRadialGradient(sx,sy,0,sx,sy,10*sc);sg.addColorStop(0,`hsl(${(hue+i*60)%360},100%,95%)`);sg.addColorStop(1,"transparent");fxCtx.save();fxCtx.globalCompositeOperation="screen";fxCtx.globalAlpha=.9*sc;fxCtx.beginPath();fxCtx.arc(sx,sy,10*sc,0,Math.PI*2);fxCtx.fillStyle=sg;fxCtx.fill();fxCtx.restore();}}

      // Fingertip glow
      [4,8,12,16,20].forEach(i=>{const tx=lm[i].x,ty=lm[i].y,tr=7+sc*7;fxCtx.save();fxCtx.globalCompositeOperation="screen";const tg=fxCtx.createRadialGradient(tx,ty,0,tx,ty,tr);tg.addColorStop(0,pc.c1);tg.addColorStop(.5,pc.c2+"77");tg.addColorStop(1,"transparent");fxCtx.beginPath();fxCtx.arc(tx,ty,tr,0,Math.PI*2);fxCtx.fillStyle=tg;fxCtx.fill();fxCtx.restore();});

      // Spawn particles (palm only)
      const spawnR=orbR*.7, cnt=Math.floor(sc*14);
      if(particles.current.length<700){for(let i=0;i<cnt;i++){const a=Math.random()*Math.PI*2,r=Math.random()*spawnR;particles.current.push(spawnParticle(px+Math.cos(a)*r,py+Math.sin(a)*r,pw,sc,{spread:.5}));}}

      // Air drawing
      const isDraw=airDrawGesture(lm);
      hs.drawing=isDraw; if(isDraw)anyDraw=true;
      if(isDraw){
        const tx=lm[8].x,ty=lm[8].y;
        hs.drawPts.push({x:tx,y:ty,t:Date.now(),sc:Math.max(.4,sc)});
        if(hs.drawPts.length>300)hs.drawPts.shift();
        fxCtx.save();fxCtx.globalCompositeOperation="screen";
        const tipG=fxCtx.createRadialGradient(tx,ty,0,tx,ty,20);tipG.addColorStop(0,"#fff");tipG.addColorStop(.4,pc.c1);tipG.addColorStop(.8,pc.c2+"99");tipG.addColorStop(1,"transparent");fxCtx.globalAlpha=.95;fxCtx.beginPath();fxCtx.arc(tx,ty,20,0,Math.PI*2);fxCtx.fillStyle=tipG;fxCtx.fill();
        fxCtx.strokeStyle=pc.c2+"aa";fxCtx.lineWidth=1.5;fxCtx.shadowBlur=15;fxCtx.shadowColor=pc.glow;fxCtx.beginPath();fxCtx.arc(tx,ty,23,0,Math.PI*2);fxCtx.stroke();fxCtx.restore();
      } else if(hs.drawPts.length>0&&!hs.drawPts[hs.drawPts.length-1].break){hs.drawPts.push({x:0,y:0,t:Date.now(),sc:0,break:true});}

      // Throw
      if(sc>.75)anyMax=true;
      if(hs.throwCD>0)hs.throwCD--;
      if(hs.throwCD===0&&!isDraw){const spd=Math.hypot(hs.velX,hs.velY);if(spd>22){const dx=hs.velX/spd,dy=hs.velY/spd;projectiles.current.push({x:px,y:py,vx:dx*14,vy:dy*14,pw,sc:Math.max(.6,sc),life:1,age:0,trail:[],sz:18+sc*18});hs.throwCD=35;anyThrow=true;for(let i=0;i<20;i++)particles.current.push(spawnParticle(px,py,pw,sc+.4,{dir:Math.atan2(dy,dx),spread2:1.4,spread:.6}));}}
    });

    // Status update (batched via ref to avoid re-render every frame)
    const newSt = anyThrow?"throw":anyDraw?"draw":anyMax?"max":lmArr.length>0?"on":"";
    if(newSt!==statusRef.current){statusRef.current=newSt;setStatusType(newSt);const txt=anyThrow?"🚀 POWER THROWN!":anyDraw?"✍️  Air drawing…":anyMax?"⚡ MAX POWER!":lmArr.length>0?`🖐 ${lmArr.length} hand${lmArr.length>1?"s":""} — close fist for power`:"👋 Show your hand to the camera";setStatus(txt);}
    setMeters([Math.round(HS.current[0].fist*100),Math.round(HS.current[1].fist*100)]);
    rafRef.current=requestAnimationFrame(loop);
  }, [drawAura,drawBolt,drawCrystal,drawTendrils,drawParticle,updateParticle,spawnParticle,drawSmoothTrail]);

  const statusRef=useRef("");

  // ── Camera + MediaPipe init ──────────────────────────────────────
  useEffect(()=>{
    if(!scriptsLoaded)return;
    let mpCamera=null;
    (async()=>{
      try{
        if(!navigator.mediaDevices)throw new Error("Camera not available — open via https://");
        const stream=await navigator.mediaDevices.getUserMedia({video:{width:W,height:H,facingMode:"user",frameRate:{ideal:60}}});
        videoRef.current.srcObject=stream;
        await videoRef.current.play();
        const Hands=window.Hands, Camera=window.Camera;
        const hands=new Hands({locateFile:f=>`https://cdn.jsdelivr.net/npm/@mediapipe/hands@0.4.1646424915/${f}`});
        hands.setOptions({maxNumHands:2,modelComplexity:1,minDetectionConfidence:.65,minTrackingConfidence:.65});
        hands.onResults(res=>{
          const lmArr=res.multiHandLandmarks||[];
          setHandCount(lmArr.length);
          activeLMs.current=lmArr.map(lm=>mirrorLM(lm));
          activeLMs.current.forEach((lm,hi)=>{
            const hs=HS.current[hi], pc=palmCenter(lm);
            if(hs.prevX!==null){hs.velX=hs.velX*.4+(pc.x-hs.prevX)*.6;hs.velY=hs.velY*.4+(pc.y-hs.prevY)*.6;}
            hs.prevX=pc.x;hs.prevY=pc.y;hs.palmPos=pc;
            const rawF=fistTightness(lm);hs.fist+=((rawF*.85+.15)-hs.fist)*.15;
          });
          for(let i=activeLMs.current.length;i<2;i++){const hs=HS.current[i];hs.palmPos=null;hs.fist=0;hs.prevX=null;hs.prevY=null;hs.velX=0;hs.velY=0;}
          if(lmArr.length===0)HS.current.forEach(h=>{h.drawPts=[];});
        });
        mpCamera=new Camera(videoRef.current,{onFrame:async()=>{await hands.send({image:videoRef.current});},width:W,height:H});
        mpCamera.start();
      }catch(e){setCamError(e.message);}
    })();
    rafRef.current=requestAnimationFrame(loop);
    return()=>{if(rafRef.current)cancelAnimationFrame(rafRef.current);if(mpCamera)try{mpCamera.stop();}catch(e){}};
  },[scriptsLoaded,loop]);

  const clearTrails=()=>{const trlCtx=trailRef.current?.getContext("2d");if(trlCtx)trlCtx.clearRect(0,0,W,H);HS.current.forEach(h=>h.drawPts=[]);};
  const selectPower=p=>{setPower(p);powerRef.current=p;particles.current=[];projectiles.current=[];clearTrails();};

  const pw=power, pc=PC[pw];

  return (
    <div style={{display:"flex",flexDirection:"column",alignItems:"center",justifyContent:"center",minHeight:"100vh",background:"#000",fontFamily:"'Rajdhani',sans-serif",color:"#fff",overflow:"hidden",gap:10}}>
      <style>{`@import url('https://fonts.googleapis.com/css2?family=Orbitron:wght@700;900&family=Rajdhani:wght@500;700&display=swap');@keyframes hs{0%{background-position:0%}100%{background-position:300%}}`}</style>
      <div style={{background:"radial-gradient(ellipse 80% 60% at 50% 50%,rgba(20,0,60,.6),#000 75%)",position:"fixed",inset:0,pointerEvents:"none"}}/>
      <h1 style={{fontFamily:"Orbitron,monospace",fontSize:"1.4rem",fontWeight:900,letterSpacing:5,background:"linear-gradient(90deg,#00e5ff,#d500f9,#ff6d00,#00e5ff)",backgroundSize:"300% 100%",WebkitBackgroundClip:"text",WebkitTextFillColor:"transparent",animation:"hs 5s linear infinite",zIndex:1}}>⚡ POWER HAND</h1>

      {/* Scene */}
      <div style={{position:"relative",width:W,height:H,borderRadius:12,overflow:"hidden",boxShadow:"0 0 0 1px rgba(255,255,255,.07),0 0 100px rgba(60,0,200,.25)",zIndex:1}}>
        <video ref={videoRef} style={{display:"none"}} autoPlay playsInline muted/>
        <canvas ref={camRef}   width={W} height={H} style={{position:"absolute",top:0,left:0}}/>
        <canvas ref={lightRef} width={W} height={H} style={{position:"absolute",top:0,left:0}}/>
        <canvas ref={trailRef} width={W} height={H} style={{position:"absolute",top:0,left:0}}/>
        <canvas ref={projRef}  width={W} height={H} style={{position:"absolute",top:0,left:0}}/>
        <canvas ref={fxRef}    width={W} height={H} style={{position:"absolute",top:0,left:0}}/>

        {/* Error overlay */}
        {camError&&<div style={{position:"absolute",inset:0,display:"flex",flexDirection:"column",alignItems:"center",justifyContent:"center",background:"rgba(0,0,0,.85)",zIndex:10,gap:16,padding:30,textAlign:"center"}}>
          <div style={{fontSize:40}}>⚠️</div>
          <div style={{fontFamily:"Orbitron,monospace",fontSize:".9rem",letterSpacing:2,color:"#ff4444"}}>{camError}</div>
          <div style={{fontSize:".8rem",opacity:.6,maxWidth:380,lineHeight:1.7}}>Camera needs HTTPS. If on Android, go to <strong style={{color:"#00e5ff"}}>netlify.com/drop</strong> → upload this HTML → open the link.</div>
        </div>}

        {/* Loading */}
        {!scriptsLoaded&&!camError&&<div style={{position:"absolute",inset:0,display:"flex",alignItems:"center",justifyContent:"center",background:"rgba(0,0,0,.7)",zIndex:10}}>
          <div style={{fontFamily:"Orbitron,monospace",fontSize:".8rem",letterSpacing:3,animation:"hs 2s linear infinite",background:"linear-gradient(90deg,#00e5ff,#d500f9)",backgroundSize:"200%",WebkitBackgroundClip:"text",WebkitTextFillColor:"transparent"}}>LOADING HAND AI…</div>
        </div>}

        {/* Gesture HUD */}
        <div style={{position:"absolute",left:10,top:10,display:"flex",flexDirection:"column",gap:5,zIndex:5,pointerEvents:"none"}}>
          {[["☝️","Index up → Air draw"],["✊","Fist tight → Power"],["🤙","Fast flick → Throw"],["🖐","Open → Idle"]].map(([ic,tx])=>(
            <div key={tx} style={{fontSize:10,letterSpacing:1.5,background:"rgba(0,0,0,.6)",border:"1px solid rgba(255,255,255,.07)",borderRadius:6,padding:"4px 9px",display:"flex",alignItems:"center",gap:7,backdropFilter:"blur(6px)"}}>
              <span style={{fontSize:13}}>{ic}</span><span style={{opacity:.5}}>{tx}</span>
            </div>
          ))}
        </div>

        {/* Hand counter */}
        <div style={{position:"absolute",right:10,top:10,fontFamily:"Orbitron,monospace",fontSize:9,letterSpacing:2,background:"rgba(0,0,0,.6)",border:"1px solid rgba(255,255,255,.07)",borderRadius:6,padding:"5px 10px",zIndex:5,pointerEvents:"none"}}>
          HANDS: <span style={{color:handCount>0?"#00e676":"#666"}}>{handCount}</span>
        </div>

        {/* Power meters */}
        <div style={{position:"absolute",right:10,top:45,display:"flex",gap:4,zIndex:5,pointerEvents:"none"}}>
          {["L","R"].map((lbl,i)=>(
            <div key={lbl} style={{display:"flex",flexDirection:"column",alignItems:"center",gap:3}}>
              <div style={{fontSize:8,letterSpacing:1,opacity:.4}}>{lbl}</div>
              <div style={{width:7,height:100,background:"rgba(255,255,255,.06)",borderRadius:4,position:"relative",border:"1px solid rgba(255,255,255,.08)",overflow:"hidden"}}>
                <div style={{position:"absolute",bottom:0,left:0,right:0,height:meters[i]+"%",background:`linear-gradient(to top,${pc.ma},${pc.mb})`,borderRadius:4,transition:"height .08s"}}/>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Controls */}
      <div style={{display:"flex",alignItems:"center",gap:10,padding:"9px 16px",background:"rgba(5,5,15,.9)",border:"1px solid rgba(255,255,255,.08)",borderRadius:50,backdropFilter:"blur(18px)",zIndex:1,flexWrap:"wrap",justifyContent:"center"}}>
        <span style={{fontSize:".6rem",letterSpacing:2,textTransform:"uppercase",opacity:.35}}>Power</span>
        <div style={{display:"flex",gap:5}}>
          {[["magic","✨","#d500f9"],["fire","🔥","#ff6d00"],["lightning","⚡","#7c4dff"],["ice","❄️","#00e5ff"],["plasma","☢️","#76ff03"]].map(([p,ic,col])=>(
            <button key={p} onClick={()=>selectPower(p)} style={{width:32,height:32,borderRadius:"50%",border:`2px solid ${p===power?"rgba(255,255,255,.7)":"transparent"}`,background:"rgba(255,255,255,.05)",cursor:"pointer",fontSize:14,display:"flex",alignItems:"center",justifyContent:"center",color:col,boxShadow:p===power?`0 0 18px ${col}`:"none",transition:"all .18s"}}>{ic}</button>
          ))}
        </div>
        <div style={{width:1,height:24,background:"rgba(255,255,255,.08)"}}/>
        <button onClick={clearTrails} style={{padding:"5px 13px",background:"rgba(255,255,255,.05)",border:"1px solid rgba(255,255,255,.1)",color:"rgba(255,255,255,.7)",borderRadius:20,fontFamily:"Rajdhani,sans-serif",fontSize:".75rem",letterSpacing:1,cursor:"pointer"}}>✕ Clear</button>
      </div>

      {/* Status */}
      <div style={{fontSize:".65rem",letterSpacing:2,textTransform:"uppercase",opacity:statusType?1:.35,color:statusType==="throw"?"#ff6d00":statusType==="draw"?"#ffd740":statusType==="max"?"#ff1744":statusType==="on"?"#00e676":"rgba(255,255,255,.35)",transition:"all .3s",zIndex:1,minHeight:16}}>
        {status}
      </div>
    </div>
  );
}
