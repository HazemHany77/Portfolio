'use strict';
// Large geographic scatter rendered on Canvas from the complete saved Plotly figure.
// Points with missing coordinates are kept in the downloadable source but not plotted.
async function renderRevenueMap(target,spec){
  const trace=spec.data[0],layout=spec.layout;
  const rawLat=trace.lat,rawLon=trace.lon,rawRevenue=trace.marker.color,rawSizes=trace.marker.size;
  if(!Array.isArray(rawLat)||![rawLon,rawRevenue,rawSizes].every(a=>Array.isArray(a)&&a.length===rawLat.length))throw Error('Invalid revenue map trace.');
  const topo=await fetch(new URL('assets/world_110m.json',document.baseURI)).then(r=>{if(!r.ok)throw Error('Map boundaries unavailable.');return r.json()});
  if(!target.isConnected)return;
  const pointLat=[],pointLon=[],pointRevenue=[],pointSize=[];
  let low=Infinity,high=-Infinity;
  for(let i=0;i<rawLat.length;i++){
    const a=rawLat[i],b=rawLon[i],v=rawRevenue[i],s=rawSizes[i];
    if(a===null||b===null||v===null||s===null||![a,b,v,s].every(Number.isFinite))continue;
    pointLat.push(a);pointLon.push(b);pointRevenue.push(v);pointSize.push(s);
    low=Math.min(low,v);high=Math.max(high,v);
  }
  const n=pointLat.length;
  if(!n)throw Error('No valid map points.');
  const [sx,sy]=topo.transform.scale,[tx,ty]=topo.transform.translate;
  const arcs=topo.arcs.map(arc=>{let x=0,y=0;return arc.map(([dx,dy])=>{x+=dx;y+=dy;return[x*sx+tx,y*sy+ty]})});
  const ring=indices=>{const coords=[];for(const i of indices){const a=i>=0?arcs[i]:arcs[~i].slice().reverse();coords.push(...(coords.length?a.slice(1):a));}return coords};
  const countries=new Set(['BRA','ARG','CHL','PER','BOL','COL','ECU','VEN','URY','PRY','GUY','SUR','FLK','FRA','GUF','PAN','CRI','NIC','HND','SLV','GTM','BLZ','MEX','CUB','HTI','DOM','JAM']);
  const polygons=[];
  for(const country of topo.objects.countries.geometries){
    if(!countries.has(country.id))continue;
    for(const poly of country.type==='Polygon'?[country.arcs]:country.arcs){
      if(!poly.length)continue;
      const rings=poly.map(ring).filter(r=>r.length>2);
      if(rings.length&&rings[0].some(p=>p[0]>=-105&&p[0]<=-25&&p[1]>=-62&&p[1]<=25))polygons.push(rings);
    }
  }
  const stops=layout.coloraxis.colorscale;
  const parse=c=>{const m=c.match(/\d+/g);return m?[+m[0],+m[1],+m[2]]:[0,0,0]};
  function rgbAt(t){let a=stops[0],b=stops[stops.length-1];for(let i=1;i<stops.length;i++)if(t<=stops[i][0]){a=stops[i-1];b=stops[i];break}const x=parse(a[1]),y=parse(b[1]),f=(t-a[0])/(b[0]-a[0]||1);return x.map((v,j)=>Math.round(v+(y[j]-v)*Math.max(0,Math.min(1,f))))}
  const palette=Array.from({length:256},(_,i)=>'rgb('+rgbAt(i/255).join(',')+')');
  const colors=pointRevenue.map(v=>palette[Math.max(0,Math.min(255,Math.round(255*(v-low)/(high-low||1))))]);
  const radii=pointSize.map(v=>Math.max(.8,Math.sqrt(Math.max(0,v)/(trace.marker.sizeref||1))*.5));
  const create=(tag,cls,str)=>{const e=document.createElement(tag);e.className=cls||'';if(str!=null)e.textContent=str;return e};
  const wrap=create('div','fallback-map brazil-revenue-map');
  const toolbar=create('div','map-controls'),help=create('span','','Drag to pan · Hover for revenue · Scroll or use +/− to zoom'),buttons=create('div','map-buttons');
  toolbar.append(help,buttons);
  const area=create('div','map-canvas-area');area.style.height='min(62vw, 530px)';area.style.minHeight='360px';area.style.position='relative';
  const canvas=create('canvas','');canvas.tabIndex=0;canvas.setAttribute('aria-label','Interactive map of Brazilian e-commerce revenue. Use plus and minus or arrow keys to zoom and pan.');canvas.style.cssText='width:100%;height:100%;display:block;touch-action:none;cursor:grab';
  const tip=create('div','map-tooltip');tip.hidden=true;tip.style.pointerEvents='none';area.append(canvas,tip);
  const legend=create('div','map-color-legend'),gradient=create('div','map-gradient');gradient.style.background='linear-gradient(to right,'+stops.map(([x,c])=>c+' '+x*100+'%').join(',')+')';
  const money=new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL',maximumFractionDigits:2});
  legend.append(create('strong','','Revenue (BRL)'),create('span','',money.format(low)),gradient,create('span','',money.format(high)));
  const note=create('div','map-controls');note.append(create('span','',n.toLocaleString()+' geocoded rows · '+(rawLat.length-n).toLocaleString()+' missing coordinates'),Object.assign(create('a','btn','Original Plotly JSON ↗'),{href:'data/brazil-revenue-map.json',download:'brazil_revenue_map.json'}));
  wrap.append(toolbar,area,legend,note);target.replaceChildren(wrap);
  const ctx=canvas.getContext('2d');if(!ctx)throw Error('Canvas unavailable.');
  let width=0,height=0,dpr=1,centerX=-54,centerY=-14,zoom=1,base=1,drag=null,frame=0;
  const px=x=>(x-centerX)*base*zoom+width/2,py=y=>(centerY-y)*base*zoom+height/2;
  const raster=document.createElement('canvas'),rctx=raster.getContext('2d');
  // Full-density original markers: use an offscreen canvas and batch points of the same color.
  function render(){
    frame=0;if(!width||!height)return;
    ctx.setTransform(dpr,0,0,dpr,0,0);ctx.fillStyle='#e8eef4';ctx.fillRect(0,0,width,height);
    for(const poly of polygons){ctx.beginPath();for(const coords of poly){ctx.moveTo(px(coords[0][0]),py(coords[0][1]));for(let i=1;i<coords.length;i++)ctx.lineTo(px(coords[i][0]),py(coords[i][1]));ctx.closePath()}ctx.fillStyle='#f5f7fa';ctx.fill('evenodd');ctx.strokeStyle='#aebdcc';ctx.lineWidth=.75;ctx.stroke()}
    rctx.clearRect(0,0,width,height);
    rctx.globalAlpha=.76;
    for(let i=0;i<n;i++){
      const x=px(pointLon[i]),y=py(pointLat[i]),r=radii[i];if(x<-r||x>width+r||y<-r||y>height+r)continue;
      rctx.fillStyle=colors[i];rctx.beginPath();rctx.arc(x,y,r,0,2*Math.PI);rctx.fill();
    }
    ctx.drawImage(raster,0,0,width,height);
  }
  const queue=()=>{if(!frame)frame=requestAnimationFrame(render)};
  function resize(){const rect=area.getBoundingClientRect();if(rect.width<50||rect.height<50)return;width=Math.round(rect.width);height=Math.round(rect.height);dpr=Math.min(2,devicePixelRatio||1);canvas.width=Math.round(width*dpr);canvas.height=Math.round(height*dpr);raster.width=width;raster.height=height;base=Math.min((width-28)/52,(height-28)/47);queue()}
  const pos=e=>{const b=canvas.getBoundingClientRect();return[e.clientX-b.left,e.clientY-b.top]};
  function zoomBy(f,x=width/2,y=height/2){
    const old=base*zoom,z=Math.max(.45,Math.min(64,zoom*f)),lon=centerX+(x-width/2)/old,lat=centerY-(y-height/2)/old;zoom=z;centerX=lon-(x-width/2)/(base*zoom);centerY=lat+(y-height/2)/(base*zoom);tip.hidden=true;queue();
  }
  function b(text,label,fn){const e=create('button','',text);e.type='button';e.setAttribute('aria-label',label);e.addEventListener('click',fn);buttons.append(e);}
  b('+','Zoom in',()=>zoomBy(1.45));b('−','Zoom out',()=>zoomBy(1/1.45));b('Reset','Reset map',()=>{centerX=-54;centerY=-14;zoom=1;tip.hidden=true;queue()});
  canvas.addEventListener('pointerdown',e=>{if(e.button!==0)return;const[x,y]=pos(e);drag={x,y,cx:centerX,cy:centerY};canvas.setPointerCapture(e.pointerId);canvas.style.cursor='grabbing';tip.hidden=true});
  canvas.addEventListener('pointermove',e=>{const[x,y]=pos(e);if(drag){centerX=drag.cx-(x-drag.x)/(base*zoom);centerY=drag.cy+(y-drag.y)/(base*zoom);queue();return}
    let idx=-1,best=Infinity;for(let i=0;i<n;i++){const dx=px(pointLon[i])-x;if(Math.abs(dx)>Math.max(8,radii[i]))continue;const dy=py(pointLat[i])-y,d=dx*dx+dy*dy;if(d<best&&d<=Math.max(8,radii[i])**2){idx=i;best=d}}
    if(idx<0){tip.hidden=true;return}tip.textContent='Revenue: '+money.format(pointRevenue[idx])+'\nLat: '+pointLat[idx].toFixed(4)+'  Lon: '+pointLon[idx].toFixed(4);tip.hidden=false;tip.style.left=Math.max(5,Math.min(width-210,x+12))+'px';tip.style.top=Math.max(5,Math.min(height-65,y+12))+'px';
  });
  function end(e){drag=null;canvas.style.cursor='grab';if(canvas.hasPointerCapture(e.pointerId))canvas.releasePointerCapture(e.pointerId)}
  canvas.addEventListener('pointerup',end);canvas.addEventListener('pointercancel',end);canvas.addEventListener('pointerleave',()=>{tip.hidden=true});
  canvas.addEventListener('wheel',e=>{e.preventDefault();const[x,y]=pos(e);zoomBy(e.deltaY<0?1.18:1/1.18,x,y)},{passive:false});
  canvas.addEventListener('keydown',e=>{if(e.key==='+'||e.key==='=')zoomBy(1.25);else if(e.key==='-')zoomBy(.8);else if(e.key==='ArrowLeft')centerX-=40/(base*zoom);else if(e.key==='ArrowRight')centerX+=40/(base*zoom);else if(e.key==='ArrowUp')centerY+=40/(base*zoom);else if(e.key==='ArrowDown')centerY-=40/(base*zoom);else return;e.preventDefault();tip.hidden=true;queue()});
  new ResizeObserver(resize).observe(area);resize();
}
