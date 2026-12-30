'use strict';
const $ = id => document.getElementById(id);
const validProjects = new Set(['customer-behavior','global-economics','hr-data','london-housing','used-cars','war-economies','brazilian-ecommerce']);
let plotlyPromise;
function loadPlotly() {
  if (window.Plotly) return Promise.resolve(window.Plotly);
  if (!plotlyPromise) plotlyPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://cdn.plot.ly/plotly-2.35.2.min.js';
    script.onload = () => window.Plotly ? resolve(window.Plotly) : reject(Error('Plotly did not initialize.'));
    script.onerror = () => reject(Error('The Plotly library could not be loaded.'));
    document.head.append(script);
  });
  return plotlyPromise;
}
function el(tag, cls, text) {
  const result = document.createElement(tag);
  if (cls) result.className = cls;
  if (text !== undefined) result.textContent = text;
  return result;
}
function link(text, href, cls='btn') {
  const result = el('a',cls,text);
  result.href = href;
  return result;
}
function showError(container, project, error, chart) {
  container.replaceChildren();
  const message = el('div','chart-placeholder', (chart?.mapParts||chart?.revenueMapFile)?'The map could not load. Try refreshing or opening it in a WebGL-enabled browser.':'Interactive chart is unavailable. Open the notebook to see the static version.');
  if (project && project.notebook) message.append(link('Open notebook ↗',project.notebook));
  container.append(message);
  console.warn(error);
}
async function mapData(chart) {
  const base = chart.spec.data[0];
  const chunks = await Promise.all(chart.mapParts.map(path => fetch(path).then(r => {
    if (!r.ok) throw Error('A map data file could not be loaded.');
    return r.json();
  })));
  const trace = {...base,lat:[],lon:[],hovertext:[],marker:{...base.marker,color:[]}};
  for (const chunk of chunks) {
    const length=chunk.lat.length;
    if (chunk.lon.length!==length || chunk.hovertext.length!==length || chunk.price.length!==length) throw Error('Invalid map data.');
    for (let i=0;i<length;i++) {
      trace.lat.push(chunk.lat[i]);
      trace.lon.push(chunk.lon[i]);
      trace.hovertext.push(chunk.hovertext[i]);
      trace.marker.color.push(chunk.price[i]);
    }
  }
  if (trace.lat.length!==chart.pointCount) throw Error('Incomplete map data.');
  return [trace];
}
function mountChart(target, chart, project) {
  if (target.dataset.mounted) return;
  target.dataset.mounted = 'true';
  if(chart.revenueMapFile){
    target.replaceChildren(el('div','chart-placeholder','Loading '+chart.pointCount.toLocaleString()+' geocoded revenue records…'));
    fetch(chart.revenueMapFile).then(r=>{if(!r.ok)throw Error('Revenue map data unavailable.');return r.json()}).then(spec=>renderRevenueMap(target,spec)).catch(error=>showError(target,project,error,chart));
    return;
  }
  if (chart.mapParts) target.replaceChildren(el('div','chart-placeholder','Loading '+chart.pointCount.toLocaleString()+' vehicle locations…'));
  (async()=>{
    const data=chart.mapParts?await mapData(chart):chart.spec.data;
    if (!target.isConnected) return;
    if(chart.mapParts&&!supportsMapWebGL()){
      renderMapCanvas(target,data[0],chart.spec.layout);
      return;
    }
    try {
      const Plotly=await loadPlotly();
      target.replaceChildren();
      const layout = {...chart.spec.layout, autosize:true};
      const sourceHeight = Number(layout.height) || 600;
      delete layout.width;
      if(chart.mapParts) layout.mapbox={...layout.mapbox,zoom:Math.max(1.25,Math.min(layout.mapbox.zoom,Math.log2((Math.max(320,target.clientWidth)-55)/95)))};
      layout.height = Math.max(430,Math.min(sourceHeight,950));
      const config = {...chart.spec.config,responsive:true,displayModeBar:true,displaylogo:false,topojsonURL:new URL('assets/',document.baseURI).href};
      await Plotly.newPlot(target,data,layout,config);
    }catch(error){
      if(!chart.mapParts)throw error;
      try{window.Plotly?.purge(target)}catch{}
      renderMapCanvas(target,data[0],chart.spec.layout);
    }
  })().catch(error => showError(target,project,error,chart));
}
function init(data) {
  const p=data.project, charts=data.charts;
  $('project-title').textContent=p.name;document.title=p.name+' | Hazem Hany Mohamed';
  $('category').textContent=p.category;$('project-summary').textContent=p.summary;
  $('methods').replaceChildren(...p.methods.map(m=>el('span','chip',m)));
  const metric=el('div','metric');
  metric.textContent=p.interactive+' interactive · '+(charts.length-p.interactive)+' static visualizations';
  $('project-meta').replaceChildren(link('Open notebook on GitHub ↗',p.notebook,'btn primary'),metric);
  $('controls').hidden=false;
  if (!p.interactive) $('chart-type').querySelector('option[value="plotly"]').disabled=true;
  const results=$('chart-results'), groups=new Map(), items=[];
  results.replaceChildren();
  const observe = 'IntersectionObserver' in window ? new IntersectionObserver(entries => {
    for (const e of entries) {
      if (e.isIntersecting) {
        const item=items.find(i=>i.target===e.target);
        if (item) mountChart(item.target,item.chart,p);
        observe.unobserve(e.target);
      }
    }
  },{rootMargin:'250px 0px'}) : null;
  charts.forEach((chart,index) => {
    const groupName=chart.section || 'Visualizations';
    let group=groups.get(groupName);
    if (!group) {
      group=el('section','chart-group');group.append(el('h3','group-title',groupName));
      groups.set(groupName,group);results.append(group);
    }
    const card=el('article','chart-card');
    const caption=el('div','chart-caption');
    const title=el('h3','',chart.title||'Notebook visualization');title.id='chart-title-'+index;
    caption.append(title,el('span','',(chart.mapParts||chart.revenueMapFile)?'Interactive · '+chart.pointCount.toLocaleString()+' points':chart.kind==='plotly'?'Interactive':'Static'));
    card.append(caption);
    let target;
    if (chart.kind==='plotly') {
      const scroller=el('div','chart-scroll');scroller.tabIndex=0;scroller.setAttribute('aria-labelledby',title.id);
      target=el('div',(chart.mapParts||chart.revenueMapFile)?'chart-frame map-frame':'chart-frame');target.style.minHeight=Math.max(430, Math.min(Number(chart.spec.layout.height)||600,950))+'px';
      target.append(el('div','chart-placeholder','Loading interactive plot…'));
      scroller.append(target);card.append(scroller);
    } else {
      const img=el('img','chart-image');img.alt=chart.title||'Notebook visualization';img.loading='lazy';
      img.src='data:image/png;base64,'+chart.png;card.append(img);
    }
    const note=chart.beforeText?el('p','analysis-note',chart.beforeText):null;
    if(note) group.append(note);
    group.append(card);items.push({card,chart,group,target,note});
    if (target) {if(observe)observe.observe(target);else mountChart(target,chart,p);}
  });
  const empty=el('p','status','No charts match this filter.');empty.hidden=true;results.append(empty);
  function filter() {
    const query=$('chart-search').value.trim().toLowerCase(),kind=$('chart-type').value;
    let count=0;
    for(const item of items) {
      const match=(!query||[item.chart.title,item.chart.section].join(' ').toLowerCase().includes(query))&&(kind==='all'||item.chart.kind===kind);
      const wasHidden=item.card.hidden;item.card.hidden=!match;if(item.note)item.note.hidden=!match;if(match){count++;if(wasHidden && item.target?.dataset.mounted && window.Plotly && item.target.data) requestAnimationFrame(()=>{try{window.Plotly.Plots.resize(item.target)}catch{}});}
      if(match&&item.target&&!item.target.dataset.mounted&&observe)observe.observe(item.target);
    }
    for(const [name,group] of groups)group.hidden=!items.some(i=>i.group===group&&!i.card.hidden);
    empty.hidden=count!==0;
    $('chart-count').textContent=count+' of '+charts.length+' visualizations. '+(p.interactive?'Hover, zoom and use the legend on interactive charts.':'Saved notebook visualizations.');
  }
  $('chart-search').addEventListener('input',filter);
  $('chart-type').addEventListener('change',filter);
  filter();
  const requested=document.getElementById(location.hash.slice(1));
  if(requested){requestAnimationFrame(()=>{requested.scrollIntoView({block:'start'});const item=items.find(i=>i.card.contains(requested));if(item?.target)mountChart(item.target,item.chart,p);});}
}
const slug=new URLSearchParams(location.search).get('project');
const excelSlugs=new Set(['gun-violence','olympics','african-crises']);
function showExcel(p){
  if(!p)throw Error('Excel project not found');
  $('project-title').textContent=p.name;document.title=p.name+' | Hazem Hany Mohamed';
  $('category').textContent='Microsoft Excel';$('project-summary').textContent=p.summary;
  $('project-meta').replaceChildren(link('View project on GitHub ↗',p.archive,'btn primary'));
  $('charts-section').hidden=true;
  const section=$('excel-workbook');section.hidden=false;section.append(el('h2','','Excel workbook'));
  const card=el('div','workbook-file');card.append(el('strong','',p.file));
  if(p.workbook){card.append(el('p','','Original Excel file. Open in Microsoft Excel to use the workbook and its built-in dashboard.'));card.append(link('Open workbook on GitHub ↗',p.workbook,'btn primary'));}
  else {card.append(el('p','','Original workbook is not published yet.'));}
  section.append(card);
}

if(excelSlugs.has(slug)){
  fetch('data/projects.json').then(r=>{if(!r.ok)throw Error('Project could not be loaded.');return r.json()}).then(items=>showExcel(items.find(p=>p.id===slug))).catch(e=>{$('project-title').textContent='Unable to load project';$('charts-section').hidden=true;console.warn(e)});
}else if(!validProjects.has(slug)){
 $('project-title').textContent='Project not found';
 $('chart-results').replaceChildren(el('p','status','Choose a project from the portfolio.'));
 $('chart-count').textContent='';
}else{
 fetch('data/'+slug+'.json').then(r=>{if(!r.ok)throw Error('Project could not be loaded.');return r.json();}).then(init).catch(error=>{
  $('project-title').textContent='Unable to load project';
  $('chart-count').textContent='';
  $('chart-results').replaceChildren(el('p','status','The project could not be loaded. Please reload or return to all projects.'));
  console.warn(error);
 });
}
