'use strict';
const $ = selector => document.querySelector(selector);
const tool = $('#tool');
const dialog = $('dialog');
const paths = {
  book: '<path d="M12 6c-3-2-6-2-10-1v14c4-1 7-1 10 1 3-2 6-2 10-1V5c-4-1-7-1-10 1v14"/>',
  swords: '<path d="m3 3 4 1 12 12-3 3L4 7 3 3Zm12 17 5-5m-2 3 4 4M14.5 6.5 17 4l4-1-1 4-3 3M7.5 13.5 5 16l3 3 2.5-2.5M4 15l5 5m-3-2-4 4"/>',
  play:'<circle cx="12" cy="12" r="9.5"/><path fill="currentColor" stroke="none" d="M9.6 7.6v8.8L16.5 12z"/>',
  plus:'<path d="M5 12h14M12 5v14"/>',
  shield:'<path d="M12 2c2 2 5 3 8 3v6c0 5-3 8-8 11-5-3-8-6-8-11V5c3 0 6-1 8-3Z"/>',
  skull:'<path d="M8 17H5a9 9 0 1 1 14 0h-3v4H8zM12 18v3"/><circle cx="9" cy="11" r="1.5"/><circle cx="15" cy="11" r="1.5"/>',
  edit:'<path d="m4 16 13-13a2 2 0 0 1 3 0l1 1a2 2 0 0 1 0 3L8 20l-5 1zM15 5l4 4"/>',
  trash:'<path d="M3 6h18M9 6V3h6v3M5.5 6l1 15h11l1-15M10 10v7m4-7v7"/>',
  save:'<path d="M6 3h12v18l-6-4-6 4z"/>',
  flag:'<path d="M5 22V4c6-5 9 4 16-1v11c-7 5-10-4-16 1"/>',
  reset:'<path d="M3 12a9 9 0 1 0 3-6.7L3 8m0-6v6h6"/>',
  check:'<path d="M4 12l5 5L20 6"/>'
};
function icon(name, size=19) {
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name]}</svg>`;
}
document.querySelectorAll('[data-icon]').forEach(el => el.innerHTML = icon(el.dataset.icon));
const esc = str => String(str).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const key = 'dm-tools.initiative-tracker.v2';
function fresh(roster=[]) {
  return {phase:'roster', roster, rolls:[], turn:0};
}
// Read the previous tracker's storage once. Keep the original intact for rollback.
function importRoster(entries) {
  let characters=0, enemies=0;
  return entries.map(({name,kind}) => kind==='enemy'
    ? {name,role:'Enemy',portrait:3+enemies++%2}
    : {name,role:'Player',portrait:[0,1,2,5][characters++%4]});
}
function importLegacy(previous) {
  const presets=(previous.presets||[]).map(({id,name,combatants})=>
    ({id,name,roster:importRoster(combatants)}));
  const combat=previous.combat;
  const game=fresh();
  if(combat?.entries?.length) {
    // The old entries are already in turn order. Stable sorting preserves ties.
    game.phase='combat';
    game.roster=importRoster(combat.entries);
    game.rolls=combat.entries.map(entry=>entry.initiative);
    game.turn=(combat.round-1)*combat.entries.length+combat.turnIndex;
  }
  return {presets,game};
}
let state={presets:[],game:fresh()};
try {
  const raw=localStorage.getItem(key);
  if(raw) state=JSON.parse(raw);
  else {
    const old=localStorage.getItem('dm-tools.initiative-tracker.v1');
    const preview=localStorage.getItem('turnkeep-v1');
    if(old)state=importLegacy(JSON.parse(old));
    else if(preview)state=JSON.parse(preview);
    if(old||preview)persist();
  }
} catch { $('#warning').hidden=false; }
function persist() {
  try { localStorage.setItem(key,JSON.stringify(state)); $('#warning').hidden=true; }
  catch { $('#warning').hidden=false; }
}
let timer;
function notify(msg) {
  clearTimeout(timer);
  $('#toast').textContent = msg;
  timer = setTimeout(() => $('#toast').textContent='',2400);
}
const sample = [
  {name:'Lyra Moonfall',role:'Player'}, {name:'Bram Ironwood',role:'Player'},
  {name:'Elowen',role:'Player'}, {name:'Goblin Scout',role:'Enemy'}, {name:'Ogre',role:'Enemy'}
];
let demo, page, selectedRole='Player', pendingName='';
function overview(title,copy,label='Encounter setup',control='') {
  return `<div class="title"><div><div class="eyebrow"><i></i>${label}</div><h1>${title}</h1>${copy?`<p>${copy}</p>`:''}</div>${control}</div>`;
}
function roleToggle(role) {
  return `<div class="toggle" role="group" aria-label="Combatant type">${['Player','Enemy'].map(type=>
    `<button type="button" data-role="${type}" class="${type.toLowerCase()}" aria-pressed="${role===type}">${icon(type==='Player'?'shield':'skull',17)}${type==='Player'?'Character':type}</button>`).join('')}</div>`;
}
const portraits=['Ranger','Dwarf','Mage','Goblin','Ogre','Knight'];
function portraitIndex(p) {
  if(Number.isInteger(p.portrait))return p.portrait;
  const known=sample.findIndex(s=>s.name===p.name);
  if(known>=0)return known;
  return p.role==='Player'?5:3;
}
function face(p) {
  return `<span class="face f${portraitIndex(p)}" aria-hidden="true"></span>`;
}
function person(p) {
  return `${face(p)}<span class="person">${esc(p.name)}<small class="${p.role.toLowerCase()}">${p.role==='Player'?'Character':p.role}</small></span>`;
}
function portraitChoices(p) {
  return `<fieldset><legend>Portrait</legend><div class="choices">${portraits.map((name,i)=>
    `<label title="${name}"><input type="radio" name="portrait" value="${i}" aria-label="${name}" ${i===portraitIndex(p)?'checked':''}>${face({portrait:i})}</label>`).join('')}</div></fieldset>`;
}
function action(id, label, symbol, className='text', disabled=false) {
  return `<button type="button" data-action="${id}" class="${className}" ${disabled?'disabled':''}>${symbol?icon(symbol):''}${label}</button>`;
}
function iconButton(id,label,symbol) {
  return `<button type="button" class="icon" data-action="${id}" aria-label="${esc(label)}" title="${esc(label)}">${icon(symbol,18)}</button>`;
}
function rosterScreen() {
  const list=state.game.roster;
  return overview('Build your roster','Add the characters and enemies in this combat.', 'Encounter setup',
    `<a class="button secondary compact" href="#presets">${icon('book')}Load preset</a>`) + `
  <div class="columns roster">
    <form class="paper entry" id="entry">
      <h2>Add combatant</h2>
      <label for="new-name">Name</label>
      <input id="new-name" placeholder="e.g. Lyra Moonfall" maxlength="55" required autocomplete="off" value="${esc(pendingName)}">
      <div class="field-label">Type</div>${roleToggle(selectedRole)}
      <button class="primary">${icon('plus')}Add to roster</button>
    </form>
    <section class="sheet">
      <div class="panel-head"><h2>Combatants <span class="count">${list.length}</span></h2>
        ${list.length?action('clear','Clear roster','trash'):''}</div>
      ${list.length?list.map((p,i)=>`<div class="row">${person(p)}
        <div class="controls">${iconButton('edit:'+i,'Edit '+p.name,'edit')}${iconButton('remove:'+i,'Remove '+p.name,'trash')}</div>
      </div>`).join(''):`<div class="empty"><div class="group">${sample.slice(0,3).map(face).join('')}</div><h3>Your roster is empty</h3><p>Add a combatant or load a preset to begin.</p>${action('sample','Use sample roster','plus')}</div>`}
      <div class="bar">${action('save','Save preset','save','text',!list.length)}
        ${action('initiative','Enter initiative',null,'primary',!list.length)}
      </div>
    </section>
  </div>`;
}
function presetScreen() {
  const presets=state.presets;
  return overview('My presets','Saved on this browser. Load a roster to start with fresh rolls.','Roster library',
    presets.length?action('new','New roster','plus','primary compact'):'')+`
    ${presets.length?`<div class="library">`+presets.map(({name,roster},i)=>`<section class="paper preset">
      <div class="panel-head"><div class="group">${roster.slice(0,4).map(face).join('')}</div>
        ${iconButton('delete:'+i,'Delete '+name,'trash')}</div>
      <h2>${esc(name)}</h2><p>${roster.map(p=>esc(p.name)).join(', ')}</p>
      <div class="bar"><span>${roster.length} combatant${roster.length===1?'':'s'}</span>
        ${action('load:'+i,'Load preset','book','secondary compact')}</div>
    </section>`).join('')+'</div>':`<div class="paper empty library-empty"><div class="group">${sample.slice(0,3).map(face).join('')}</div>
      <h2>No saved presets</h2><p>Choose “Save preset” on your roster to keep the group here for your next encounter.</p>
      <a class="button primary" href="#tracker">${icon('swords')}${state.game.phase==='combat'?'Resume combat':'Open tracker'}</a></div>`}
  `;
}
function initiativeScreen(game) {
  return overview('Enter initiative','Use the total for each roll, including any modifiers.','Encounter setup',action('roster','Edit roster','edit','secondary compact'))+`
    <form class="columns" id="rolls" novalidate>
      <div class="sheet">
        <div class="panel-head"><h2>Combatants <span class="count">${game.roster.length}</span></h2><span class="kicker">Initiative</span></div>
        ${game.roster.map((p,i)=>`<label class="row">${person(p)}
          <input class="roll" aria-label="Initiative for ${esc(p.name)}" data-index="${i}" required type="number" step="1" placeholder="—" value="${esc(game.rolls[i]??'')}"></label>`).join('')}
      </div>
      <aside class="paper summary">
        <div class="eyebrow">Initiative rolls</div>
        <h2 id="progress"></h2><progress max="${game.roster.length}" aria-label="Rolls entered"></progress>
        <p>Highest roll goes first. Tied combatants keep their roster order.</p>
        <p id="error" role="alert"></p>
        <button class="primary">${icon('swords')}Start combat</button>
      </aside>
    </form>`;
}
function updateProgress() {
  const fields=[...document.querySelectorAll('.roll')];
  const n=fields.filter(f=>f.validity.valid).length;
  $('#progress').textContent=n+' of '+fields.length+' entered';
  $('progress').value=n;
  const missing=fields.filter(f=>f.hasAttribute('aria-invalid'));
  $('#error').textContent=missing.length?'Enter a whole number for '+missing.map(f=>state.game.roster[f.dataset.index].name).join(', ')+'.':'';
}
function turnRows(order,current) {
  const upcoming=(current+1)%order.length;
  return order.map((p,i)=>`<div class="row ${i===current?'active':''}" ${i===current?'aria-current="step"':''}>
    <span class="score" aria-label="Initiative ${p.score}">${p.score}</span>${person(p)}
    ${i===current?`<span class="tag">${icon('swords',16)}Current</span>`:i===upcoming?'<span class="tag next">Up next</span>':''}
  </div>`).join('');
}
let exampleTurn=0;
function example() {
  const order=[{...sample[0],score:19},{...sample[3],score:15},{...sample[1],score:13}];
  $('#example').innerHTML=`<div class="panel-head"><h3>Round ${1+Math.floor(exampleTurn/3)}</h3><span class="kicker">Sample combat</span></div>
    ${turnRows(order,exampleTurn%3)}
    <div class="bar">${action('restart','Reset','reset') }${action('advance','Next turn','swords','primary compact')}</div>`;
}
function combatScreen(game) {
  const order=game.roster.map((p,i)=>({...p,score:Number(game.rolls[i])})).sort((a,b)=>b.score-a.score);
  const current=game.turn%order.length, upcoming=(current+1)%order.length;
  const isDemo=page==='demo';
  const end=isDemo?'<a href="#tracker" class="secondary button compact end">Exit demo</a>':action('end','End combat','flag','secondary compact end');
  return overview('Turn order',isDemo?'This sample encounter leaves your roster untouched.':'',isDemo?'Demo encounter':'Combat tracker',end)+`
    <section class="columns combat">
      <div class="sheet">
        <div class="panel-head"><h2>Round ${1+Math.floor(game.turn/order.length)}</h2><span class="kicker">Turn ${1+current} of ${order.length}</span></div>
        ${turnRows(order,current)}
      </div>
      <aside class="turn-panel">
        <div class="eyebrow">${icon('swords')}Current turn</div>
        ${face(order[current])}
        <h3>${esc(order[current].name)}</h3>
        <p>Up next <strong>${esc(order[upcoming].name)}</strong></p>
        <div class="bar">${action('prev','Previous',null,'secondary',!game.turn)}${action('next','Next turn',null,'primary')}</div>
      </aside>
    </section>`;
}
example();
function render() {
  const home=page==='home'||page==='how-it-works';
  $('#home').hidden=!home;
  tool.hidden=home;
  $('.preset-link').setAttribute('aria-current',page==='presets'?'page':'false');
  $('#open').setAttribute('aria-current',page==='tracker'?'page':'false');
  const active=state.game.phase==='combat';
  $('#open').textContent=active?'Resume combat':'Open tracker';
  $('#start span:last-child').textContent=active?'Resume combat':'Start tracking';
  if(home) {
    document.title='Turnkeep — D&D Initiative Tracker';
    return;
  }
  const game=page==='demo'?demo:state.game;
  let screen;
  if(page==='presets') screen=presetScreen();
  else if(game.phase==='roster') screen=rosterScreen();
  else if(game.phase==='rolls') screen=initiativeScreen(game);
  else screen=combatScreen(game);
  tool.innerHTML='<div class="workspace">'+screen+'</div>';
  if($('#rolls'))updateProgress();
  document.title=$('#tool h1').textContent+' — Turnkeep';
}
function navigate() {
  if(dialog.open) dialog.close();
  let route=location.hash.slice(1);
  // Accept bookmarks from the original tracker without discarding current work.
  if(route.startsWith('/')) {
    const [,section,id,setupId]=route.split('/');
    const presetId=section==='combat' && id==='setup'?setupId:id;
    const preset=presetId && state.presets.find(p=>p.id===presetId);
    if(preset && !state.game.roster.length) {
      state.game=fresh(structuredClone(preset.roster));
      if(section==='combat') state.game.phase='rolls';
      persist();
      route='tracker';
    } else if(section==='presets' && id==='new' && !state.game.roster.length) route='tracker';
    else if(section==='presets' || (section==='combat' && setupId)) route='presets';
    else route=section==='combat'?'tracker':'home';
    history.replaceState(null,'','#'+route);
  }
  page=['demo','presets','tracker','how-it-works'].includes(route)?route:'home';
  if(page==='demo') demo={...fresh(sample),phase:'combat',rolls:[19,13,16,15,6]};
  render();
  if(page==='how-it-works') $('#how-it-works').scrollIntoView();
  else window.scrollTo(0,0);
}
$('#skip').onclick=e=>{e.preventDefault();(tool.hidden?$('#home'):tool).focus();};
window.addEventListener('hashchange',()=>{navigate();if(!tool.hidden)tool.focus({preventScroll:true});});
navigate();

// Dialog content only receives escaped user-entered names.
function modal(title,body,submit,callback,destructive=false) {
  dialog.setAttribute('role',destructive?'alertdialog':'dialog');
  dialog.innerHTML=`<form><h2 id="modal-title">${title}</h2>${body}
    <div class="actions"><button type="button" class="secondary compact" id="cancel">Cancel</button>
      <button class="${destructive?'danger':'primary'} compact">${submit}</button></div></form>`;
  $('#cancel').onclick=()=>dialog.close();
  $('dialog form').onsubmit=e=>{
    e.preventDefault();
    const field=$('dialog input');
    if(field&&!valid(field))return;
    const value=field?.value.trim();
    const role=$('dialog [aria-pressed=true]')?.dataset.role;
    dialog.close();
    callback(value,role,Number($('dialog [name=portrait]:checked')?.value));
  };
  dialog.showModal();
  $('dialog input')?.select();
}
function valid(field) {
  if(field.value.trim())return true;
  field.setCustomValidity('Enter a name.');
  field.reportValidity();
  return false;
}
function savePreset() {
  const {roster}=state.game;
  modal('Save preset',`<p>Save these names and roles for future encounters.</p>
    <label for="preset-name">Preset name</label><input id="preset-name" required maxlength="55" placeholder="The adventuring party" autofocus>`,
    'Save preset',name=>{
      const index=state.presets.findIndex(p=>p.name.toLowerCase()===name.toLowerCase());
      const write=()=>{
        const preset={id:state.presets[index]?.id,name,roster:structuredClone(roster)};
        if(index<0)state.presets.unshift(preset);
        else state.presets[index]=preset;
        persist();
        notify(index<0?'Preset saved':'Preset updated');
      };
      if(index<0)write();
      else modal('Update preset?',`<p>Replace the names and roles saved in “${esc(state.presets[index].name)}” with this roster?</p>`,'Update preset',write);
    });
}
function changeRoster(roster=[]) {
  const replace=()=>{
    state.game=fresh(structuredClone(roster));
    pendingName='';
    selectedRole='Player';
    persist();
    if(page!=='tracker')location.hash='tracker';
    else {render();window.scrollTo(0,0);}
  };
  if(!state.game.roster.length && !pendingName.trim()) return replace();
  const active=state.game.phase==='combat';
  modal(active?'End current combat?':roster.length?'Load this preset?':'Clear roster?',
    `<p>${active?'This ends combat and replaces the current roster.':'This replaces the current roster and clears any rolls.'} Saved presets will stay in your library.</p>`,
    roster.length?'Load preset':'Clear roster',replace,true);
}
function update(focus,scroll=false) {
  persist();
  render();
  if(scroll)window.scrollTo(0,0);
  if(focus)$(focus)?.focus({preventScroll:true});
}
document.addEventListener('input',e=>{
  const field=e.target;
  if(field.tagName!=='INPUT')return;
  field.setCustomValidity('');
  if(field.closest('#entry')) pendingName=field.value;
  if(field.classList.contains('roll')) {
    if(field.validity.valid)field.removeAttribute('aria-invalid');
    state.game.rolls[field.dataset.index]=field.value;
    updateProgress();
    persist();
  }
});
tool.addEventListener('submit',e=>{
  e.preventDefault();
  const game=state.game;
  if(e.target.id==='entry') {
    const input=$('#entry input');
    if(!valid(input))return;
    const name=input.value.trim();
    const options=selectedRole==='Player'?[0,1,2,5]:[3,4];
    const n=game.roster.filter(p=>p.role===selectedRole).length;
    game.roster.push({name,role:selectedRole,portrait:options[n%options.length]});
    $('#live').textContent=name+' added to the roster.';
    game.rolls.push('');
    pendingName='';
    update('#entry input');
  } else if(e.target.id==='rolls') {
    const invalid=[...e.target.querySelectorAll('input')].filter(f=>!f.validity.valid);
    if(invalid.length) {
      for(const f of invalid)f.setAttribute('aria-invalid','true');
      updateProgress();
      invalid[0].focus();return;
    }
    game.rolls=Array.from(e.target.querySelectorAll('input'),input=>input.value);
    game.phase='combat';
    game.turn=0;
    update(null,true);
  }
});
document.addEventListener('click',e=>{
  const btn=e.target.closest('button');
  if(!btn)return;
  if(btn.dataset.role) {
    btn.parentElement.querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',String(b===btn)));
    if(btn.closest('#entry'))selectedRole=btn.dataset.role;
    return;
  }
  if(!btn.dataset.action)return;
  const [name,id]=btn.dataset.action.split(':');
  const game=page==='demo'?demo:state.game;
  switch(name) {
    case 'restart':
    case 'advance':
      exampleTurn=name==='restart'?0:exampleTurn+1;
      example();
      $('#example [data-action='+name+']').focus({preventScroll:true});
      $('#live').textContent=$('#example .active .person').firstChild.textContent+' is up.';
      break;
    case 'sample':changeRoster(sample);break;
    case 'new':
    case 'clear':changeRoster();break;
    case 'save':savePreset();break;
    case 'load':changeRoster(state.presets[id].roster);break;
    case 'delete':
      modal('Delete preset?',`<p>“${esc(state.presets[id].name)}” will be removed from this browser. Your current roster will stay in place.</p>`,'Delete preset',()=>{
        state.presets.splice(id,1);update();notify('Preset deleted');
      },true);
      break;
    case 'edit': {
      const p=game.roster[id];
      modal('Edit combatant',`<label for="rename">Combatant name</label><input autofocus id="rename" value="${esc(p.name)}" maxlength="55" required>${roleToggle(p.role)}${portraitChoices(p)}`,
        'Save changes',(name,role,portrait)=>{game.roster[id]={name,role,portrait};update('[data-action="edit:'+id+'"]');});
      break;
    }
    case 'remove':
      game.roster.splice(id,1);
      game.rolls.splice(id,1);
      update(game.roster.length?'[data-action="edit:'+Math.min(id,game.roster.length-1)+'"]':'#new-name');break;
    case 'roster':game.phase='roster';update(null,true);break;
    case 'initiative':
      if(pendingName.trim()) {
        $('#entry input').focus();
        notify('Add the pending name or clear it first.');
        break;
      }
      game.phase='rolls';
      update(null,true);break;
    case 'next':
    case 'prev':
      game.turn=Math.max(0,game.turn+(name==='next'?1:-1));
      update(game.turn?'[data-action='+name+']':'[data-action=next]');
      $('.combat .active').scrollIntoView({block:'nearest'});
      $('#live').textContent=$('.combat .panel-head h2').textContent+'. '+$('.combat .active .person').firstChild.textContent+' is up.';
      break;
    case 'end':
      modal('End combat?','<p>Keep this roster and clear all rolls and rounds for the next encounter.</p>','End combat',()=>{
        state.game=fresh(game.roster);update(null,true);notify('Combat ended');
      },true);
      break;
  }
});

