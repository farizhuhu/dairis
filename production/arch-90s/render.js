// usage: node render.js stills|full|poster
const {chromium}=require('playwright');
const {spawn}=require('child_process');
const fs=require('fs');
const HERE=__dirname, OUT='/tmp/claude-0/s/415688884659/scratchpad/arch-video/out';
const S=JSON.parse(fs.readFileSync(HERE+'/script.json'));
const cs=S.clipStart, n=(i,x)=>cs[i-1]+x;
// busiest moment of each scene (plus extras)
const STILLS={
 s0:n(1,1.6), s1:n(1,4.6), s2a:n(2,1.0), s2b:n(2,4.0), s2:n(2,7.0), s3a:n(3,2.6), s3:n(3,4.7), s5c:n(5,3.9), s4a:n(4,12.0), s4b:n(4,17.6), s5a:n(5,7.6), s5b:n(5,11.8),
 s6:n(6,9.8), s7a:n(7,5.0), s7b:n(7,9.6), s8:n(8,5.6)
};
const POSTER=n(7,7.55);
(async()=>{
  const mode=process.argv[2]||'stills';
  const b=await chromium.launch();
  const pg=await b.newPage({viewport:{width:1920,height:1080},deviceScaleFactor:1});
  pg.on('console',m=>console.log('[page]',m.text())); pg.on('pageerror',e=>console.log('[pageerror]',e.message));
  await pg.goto('file://'+HERE+'/index.html');
  await pg.evaluate(()=>window.ready);
  if(mode==='caps'){
    const w=await pg.evaluate(()=>{const o=[];const el=document.querySelector('#band text');for(const c of SCRIPT.captions){el.textContent=c.text;o.push([Math.round(el.getComputedTextLength()),c.text]);}return o;});
    w.forEach(x=>console.log(x[0],x[0]>1580?'TOO WIDE':'ok',x[1]));
  } else if(mode==='stills'){
    const only=process.argv[3];
    for(const [k,t] of Object.entries(STILLS)){ if(only&&k!==only)continue;
      await pg.evaluate(t=>render(t),t);
      await pg.screenshot({path:`${OUT}/frames/${k}.jpg`,type:'jpeg',quality:92}); console.log(k,t.toFixed(2));}
  } else if(mode==='poster'){
    await pg.evaluate(t=>render(t),POSTER);
    await pg.screenshot({path:`${OUT}/poster.png`,type:'png'}); console.log('poster',POSTER);
  } else if(mode==='at'){
    const t=parseFloat(process.argv[3]); await pg.evaluate(t=>render(t),t);
    await pg.screenshot({path:process.argv[4],type:'jpeg',quality:92});
  } else {
    const final=`${OUT}/video_silent_src.mp4`, part=final.replace('.mp4','.part.mp4');
    const ff=spawn('ffmpeg',['-y','-v','error','-f','image2pipe','-framerate','30','-c:v','mjpeg','-i','-','-c:v','libx264','-crf','18','-preset','medium','-pix_fmt','yuv420p','-r','30','-movflags','+faststart',part],{stdio:['pipe','inherit','inherit']});
    const done=new Promise(r=>ff.on('close',r));
    const N=2700;
    for(let f=0;f<N;f++){
      await pg.evaluate(t=>render(t),f/30);
      const buf=await pg.screenshot({type:'jpeg',quality:92});
      if(!ff.stdin.write(buf))await new Promise(r=>ff.stdin.once('drain',r));
      if(f%100===0)console.log('frame',f,new Date().toISOString());
    }
    ff.stdin.end(); const code=await done;
    if(code===0){fs.renameSync(part,final);console.log('DONE');}else{console.log('ffmpeg failed',code);process.exit(1);}
  }
  await b.close();
})();
