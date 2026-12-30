'use strict';
// Interactive 2D canvas fallback for devices that cannot initialize WebGL.
// All coordinates and prices are retained; map geometry is the same local basemap.
function supportsMapWebGL() {
  try {
    const canvas=document.createElement('canvas');
    return !!(canvas.getContext('webgl')||canvas.getContext('experimental-webgl'));
  } catch {return false;}
}
function renderMapCanvas(target,trace,layout) {
  target.replaceChildren();
  const wrap=document.createElement('div');wrap.className='fallback-map';
  const toolbar=document.createElement('div');toolbar.className='map-controls';
  const help=document.createElement('span');help.textContent='Drag to pan · Hover for listing details';toolbar.append(help);
  const buttons=document.createElement('div');buttons.className='map-buttons';toolbar.append(buttons);
  function control(text,label,fn){
    const b=document.createElement('button');b.type='button';b.textContent=text;b.setAttribute('aria-label',label);b.addEventListener('click',fn);buttons.append(b);return b;
  }
  const mapArea=document.createElement('div');mapArea.className='map-canvas-area';
  const canvas=document.createElement('canvas');canvas.tabIndex=0;canvas.setAttribute('aria-label','Interactive United States car prices map. Use plus and minus to zoom, and arrow keys to pan.');mapArea.append(canvas);
  const tooltip=document.createElement('div');tooltip.className='map-tooltip';tooltip.hidden=true;mapArea.append(tooltip);
  const legend=document.createElement('div');legend.className='map-color-legend';
  wrap.append(toolbar,mapArea,legend);target.append(wrap);
  const ctx=canvas.getContext('2d');if(!ctx)throw Error('2D Canvas is unavailable.');
  const lat=trace.lat,lon=trace.lon,prices=trace.marker.color,states=trace.hovertext,n=lat.length;
  const x=new Float64Array(n),y=new Float64Array(n);let minPrice=Infinity,maxPrice=-Infinity;
  function projectY(v){const rad=v*Math.PI/180;return -Math.log(Math.tan(Math.PI/4+rad/2))*180/Math.PI;}
  for(let i=0;i<n;i++){x[i]=lon[i];y[i]=projectY(lat[i]);if(prices[i]<minPrice)minPrice=prices[i];if(prices[i]>maxPrice)maxPrice=prices[i];}
  const scale=layout.coloraxis.colorscale;
  const rgba=new Uint8ClampedArray(256*3);
  const rgb=c=>[parseInt(c.slice(1,3),16),parseInt(c.slice(3,5),16),parseInt(c.slice(5,7),16)];
  for(let b=0;b<256;b++){
    const t=b/255;let a=scale[0],z=scale[scale.length-1];for(let j=1;j<scale.length;j++){if(t<=scale[j][0]){a=scale[j-1];z=scale[j];break;}}
    const f=(t-a[0])/(z[0]-a[0]||1),c1=rgb(a[1]),c2=rgb(z[1]);
    for(let k=0;k<3;k++)rgba[b*3+k]=Math.round(c1[k]+f*(c2[k]-c1[k]));
  }
  const colorIndex=new Uint8Array(n);
  for(let i=0;i<n;i++)colorIndex[i]=Math.round(255*(prices[i]-minPrice)/(maxPrice-minPrice||1));
  const features=layout.mapbox.style.sources.states.data.features.map(feature=>{
    const geom=feature.geometry,polys=geom.type==='Polygon'?[geom.coordinates]:geom.coordinates;
    return polys.map(poly=>poly.map(ring=>ring.map(a=>[a[0],projectY(a[1])])));
  });
  const money=new Intl.NumberFormat('en-US',{style:'currency',currency:'USD',maximumFractionDigits:0});
  const legTitle=document.createElement('strong');legTitle.textContent='Price (USD)';
  const low=document.createElement('span');low.textContent=money.format(minPrice);
  const high=document.createElement('span');high.textContent=money.format(maxPrice);
  const bar=document.createElement('div');bar.className='map-gradient';bar.style.background='linear-gradient(to right,'+scale.map(s=>s[1]+' '+(s[0]*100)+'%').join(',')+')';
  legend.append(legTitle,low,bar,high);
  let width=0,height=0,viewX=-96,viewY=projectY(38.7),zoom=1,base=1,frame=0,drag=null,dpr=1;
  let overlay=document.createElement('canvas');const octx=overlay.getContext('2d');
  const bounds={minX:-126,maxX:-65,minY:projectY(50.5),maxY:projectY(23.8)};
  function size(){
    const r=mapArea.getBoundingClientRect();const w=Math.round(r.width),h=Math.round(r.height);
    if(w<50||h<50)return;
    if(w===width&&h===height)return;
    width=w;height=h;dpr=Math.min(2,window.devicePixelRatio||1);
    canvas.width=Math.round(width*dpr);canvas.height=Math.round(height*dpr);
    overlay.width=width;overlay.height=height;
    base=Math.min((width-32)/(bounds.maxX-bounds.minX),(height-28)/(bounds.maxY-bounds.minY));
    queue();
  }
  const toX=v=>(v-viewX)*base*zoom+width/2;
  const toY=v=>(v-viewY)*base*zoom+height/2;
  function render(){
    frame=0;if(!width||!height)return;
    ctx.setTransform(dpr,0,0,dpr,0,0);
    ctx.fillStyle='#e8eef4';ctx.fillRect(0,0,width,height);
    for(const polys of features)for(const poly of polys){
      ctx.beginPath();for(const ring of poly){if(!ring.length)continue;ctx.moveTo(toX(ring[0][0]),toY(ring[0][1]));for(let j=1;j<ring.length;j++)ctx.lineTo(toX(ring[j][0]),toY(ring[j][1]));ctx.closePath();}
      ctx.fillStyle='#fbfaf5';ctx.fill('evenodd');ctx.strokeStyle='#a4b3bf';ctx.lineWidth=.7;ctx.stroke();
    }
    // Paint the full dataset in a pixel buffer. No geographic aggregation or sampling.
    const im=octx.createImageData(width,height),pixels=im.data,sc=base*zoom,dx=width/2-viewX*sc,dy=height/2-viewY*sc;
    const radius=zoom>5?2:1;
    for(let i=0;i<n;i++){
      const a=Math.round(x[i]*sc+dx),b=Math.round(y[i]*sc+dy);
      if(a<radius||a>=width-radius||b<radius||b>=height-radius)continue;
      const c=colorIndex[i]*3,r=rgba[c],g=rgba[c+1],bl=rgba[c+2];
      for(let yy=-radius;yy<=radius;yy++)for(let xx=-radius;xx<=radius;xx++){
        if(radius===2&&Math.abs(xx)+Math.abs(yy)>3)continue;
        const k=((b+yy)*width+a+xx)*4;pixels[k]=r;pixels[k+1]=g;pixels[k+2]=bl;pixels[k+3]=222;
      }
    }
    octx.putImageData(im,0,0);ctx.drawImage(overlay,0,0,width,height);
  }
  function queue(){if(!frame)frame=requestAnimationFrame(render);}
  function changeZoom(f,cx=width/2,cy=height/2){
    const old=base*zoom,newZoom=Math.min(64,Math.max(.65,zoom*f));if(old<=0)return;
    const px=viewX+(cx-width/2)/old,py=viewY+(cy-height/2)/old;zoom=newZoom;
    viewX=px-(cx-width/2)/(base*zoom);viewY=py-(cy-height/2)/(base*zoom);
    tooltip.hidden=true;queue();
  }
  control('+','Zoom in',()=>changeZoom(1.45));control('−','Zoom out',()=>changeZoom(1/1.45));
  control('Reset','Reset map',()=>{viewX=-96;viewY=projectY(38.7);zoom=1;tooltip.hidden=true;queue();});
  function pointerPos(e){const r=canvas.getBoundingClientRect();return[e.clientX-r.left,e.clientY-r.top];}
  function hover(e){
    const [px,py]=pointerPos(e);const sc=base*zoom,dx=width/2-viewX*sc,dy=height/2-viewY*sc;
    let best=-1,dist=64;
    for(let i=0;i<n;i++){const a=x[i]*sc+dx-px;if(Math.abs(a)>9)continue;const b=y[i]*sc+dy-py,d=a*a+b*b;if(d<=dist){dist=d;best=i;}}
    if(best<0){tooltip.hidden=true;return;}
    tooltip.textContent=String(states[best]).toUpperCase()+' · '+money.format(prices[best])+'\nLat: '+lat[best].toFixed(4)+'  Lon: '+lon[best].toFixed(4);
    tooltip.hidden=false;
    tooltip.style.left=Math.max(4,Math.min(width-210,px+12))+'px';tooltip.style.top=Math.max(4,Math.min(height-65,py+12))+'px';
  }
  canvas.addEventListener('pointerdown',e=>{if(e.button!==0)return;const [px,py]=pointerPos(e);drag={px,py,viewX,viewY};canvas.setPointerCapture(e.pointerId);tooltip.hidden=true;canvas.classList.add('dragging');});
  canvas.addEventListener('pointermove',e=>{if(drag){const [px,py]=pointerPos(e);viewX=drag.viewX-(px-drag.px)/(base*zoom);viewY=drag.viewY-(py-drag.py)/(base*zoom);queue();}else hover(e);});
  function endDrag(e){drag=null;canvas.classList.remove('dragging');if(canvas.hasPointerCapture(e.pointerId))canvas.releasePointerCapture(e.pointerId);}
  canvas.addEventListener('pointerup',endDrag);canvas.addEventListener('pointercancel',endDrag);canvas.addEventListener('pointerleave',()=>{tooltip.hidden=true;});
  canvas.addEventListener('wheel',e=>{e.preventDefault();const [px,py]=pointerPos(e);changeZoom(e.deltaY<0?1.18:1/1.18,px,py);},{passive:false});
  canvas.addEventListener('keydown',e=>{const nudge=40/(base*zoom);if(e.key==='+'||e.key==='=')changeZoom(1.25);else if(e.key==='-')changeZoom(.8);else if(e.key==='ArrowLeft')viewX-=nudge;else if(e.key==='ArrowRight')viewX+=nudge;else if(e.key==='ArrowUp')viewY-=nudge;else if(e.key==='ArrowDown')viewY+=nudge;else return;e.preventDefault();tooltip.hidden=true;queue();});
  const ro=new ResizeObserver(size);ro.observe(mapArea);size();
}
