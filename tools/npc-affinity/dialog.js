function ssNpcFrame(npc) {
  const dialog = $('dialog'), title = dialog.querySelector('h2'), close = $('backBtn');
  const heading = document.createElement('header');
  heading.className = 'ss-npc-head';
  heading.innerHTML = '<span class="ss-npc-portrait" aria-hidden="true"></span><div class="ss-npc-id"><span></span></div>';
  const portrait = heading.querySelector('.ss-npc-portrait');
  portrait.style.setProperty('--coat',npc.coat);
  const source = T24_IMAGES['npc-' + npc.id];
  portrait.textContent = npc.emoji;
  function drawPortrait() {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 144;
    const context = canvas.getContext('2d');
    if (!context) return;
    const w = source.naturalWidth, h = source.naturalHeight;
    context.drawImage(source,w * .315,h * .148,w / 2.7,h / 2.7,0,0,144,144);
    portrait.replaceChildren(canvas);
  }
  if (source?.complete && source.naturalWidth) drawPortrait();
  else source?.addEventListener('load',drawPortrait,{once:true});
  heading.querySelector('.ss-npc-id span').textContent = npc.role;
  title.textContent = npc.name;
  title.id = 'ssNpcSpeaker';
  heading.querySelector('.ss-npc-id').append(title);
  const oldStack = close.parentElement;
  close.className = 'ss-npc-close';
  close.setAttribute('aria-label','대화 끝내기');
  close.title = '대화 끝내기';
  close.textContent = '×';
  heading.append(close);
  oldStack.remove();
  dialog.prepend(heading);
  dialog.scrollTop = 0;
  $('overlay').setAttribute('aria-labelledby',title.id);
  close.focus({preventScroll:true});
}

function ssNpcSay(npc, text, voice) {
  $('ssNpcLine').textContent = '“' + text + '”';
  if (voice) ssNpcPlayVoice(npc.id,voice);
  else ssNpcSpeak(npc.id,[text]);
}

function ssNpcQuestGuide(npc,field) {
  const story = game.storyM1;
  if (story.springRepaired) return '';
  if (npc.id === 'harin') return story.crystalSeen
    ? '광산에서 본 빛 말이야. 잔빛숲 동쪽 샘에 가면 같은 자국이 있을 거야.'
    : '광산 X55에서 묘한 빛이 보여. 근처 땅을 조금 캐보고 살펴줄래?';
  if (field && npc.id === 'seoon') return '샘은 이 길 끝에 있어. 광산의 별광을 조사하고 원목 두 개와 돌 두 개를 가져와 줘.';
  return '';
}

// An unseen milestone is heard once on encounter. Revisits draw from voiced lines that still fit the world.
function ssNpcEncounterLine(npc, previous, guide) {
  const story = game.storyM1, r = game.affinity?.v === 1 && game.affinity.npc[npc.id];
  const voice = SS_CHAPTER_ONE_VOICES[npc.id], topics = ssChapterTopics(story).reverse();
  const unseen = r && topics.find(topic => !r.chapterHeard.includes(topic.key));
  if (unseen) {
    const saved = ssChapterListen(npc,unseen.key);
    return {text:voice[unseen.key], error:saved ? '' : '단서를 저장하지 못했어요. 다시 말을 걸어 주세요.'};
  }
  const pool = [];
  const add = (text, number) => { if (text) pool.push({text,voice:number}); };
  if (topics.length) {
    add(voice[topics[0].key]);
    if (story.springRepaired && r?.level >= 3) add(voice.personal[r.memory]);
    if (story.springRepaired && npc.id === 'yeoul' && game.livingP0?.river?.rewards?.includes('river-record-marks-1'))
      add('전에 네 도감으로 짚은 물길, 그 표식부터 다시 보자.');
    if (story.springRepaired && npc.id === 'harin') add('수문턱에 금을 그었어. 다음 물높이도 같이 재자.');
    // These observations apply both before and after the water returns.
    const observations = {harin:[2,5],sola:[4,5],yeoul:[1,4],seoon:[1,5],maru:[3,6],tobak:[4,6],gaengi:[5,6]}[npc.id];
    const lines = ssNpcFlat(npc);
    for (const number of observations) add(lines[number - 1],number);
    if (!story.springRepaired && topics.length > 1) add(voice[topics[1].key]);

  } else {
    add(voice.arrival);
    add(SS_AFFINITY_RESIDENTS[npc.id].hint.slice(1,-1));

    for (const [i,text] of npc.idle.entries()) add(text,i + 4);
    if (!r || r.points <= 6) for (const [i,text] of npc.first.entries()) add(text,i + 1);
  }
  add(guide);
  const candidates = pool.filter(line => line.text !== previous);
  return candidates[Math.floor(Math.random() * candidates.length)];
}

function ssNpcOrder(npc) {
  const life = game.livingP0;
  const orders = {harin:['carpenter','원목 6개',game.inv.wood >= 6],
    sola:['farmer','밀 3개',life.bag.wheat >= 3],
    yeoul:['fisher','물고기 2마리',Object.keys(LIVING_FISH).reduce((n,item) => n + ssAffinityGiftCount(game,item),0) >= 2]};
  const order = orders[npc.id];
  return order && order[2] && life.npcs[order[0]].readyAt <= life.clock ? order : null;
}

function ssNpcOpenEncounter(npc, field = false) {
  showModal(npc.name,'<section class="ss-npc-speech"><p id="ssNpcLine" aria-live="polite" aria-atomic="true"></p></section>'
    + '<div id="ssNpcActions"></div><p id="ssNpcNotice" role="status"></p>');
  ssNpcFrame(npc);
  const host = $('ssNpcActions'), notice = $('ssNpcNotice'), profile = SS_AFFINITY_RESIDENTS[npc.id];
  const atResident = ssAffinityAtResident(npc.id);
  let mode = '';
  function button(label, handler, attrs = {}) {
    const el = document.createElement('button');
    el.type = 'button'; el.className = 'ghost'; el.textContent = label; el.onclick = handler;
    Object.assign(el,attrs);
    host.append(el);
    return el;
  }
  function render(focus = false) {
    host.replaceChildren();
    const r = game.affinity?.v === 1 && game.affinity.npc[npc.id];
    function back() { mode = ''; render(true); }
    if (mode === 'gifts' && r) {
      for (const item of Object.keys(profile.gifts)) {
        const count = ssAffinityGiftCount(game,item);
        const el = button(ssAffinityItemName(item) + (count ? ' 1개 건네기' : ' · 0개'), () => {
          const reply = ssAffinityGive(npc,item);
          if (!reply.line) { notice.textContent = reply.message; return; }
          notice.textContent = ''; ssNpcSay(npc,reply.line); back();
        }, {disabled:count < 1});
        el.dataset.affinityGift = item;
        el.setAttribute('aria-label',ssAffinityItemName(item) + ' 1개 선물 · 건넬 수 있는 수량 ' + count + '개');
      }
      button('취소',back);
    } else if (mode === 'moment' && r) {
      for (const choice of profile.choices) {
        const el = button(choice.label,() => {
          const reply = ssAffinityChoose(npc,choice);
          if (!reply.line) { notice.textContent = reply.message; return; }
          notice.textContent = ''; ssNpcSay(npc,reply.line); back();
        });
        el.dataset.affinityChoice = choice.id;
      }
    } else {
      if (atResident && r) {
        const order = ssNpcOrder(npc);
        if (order) button(order[1] + ' 납품',() => {
          const reply = livingAction('npc.deliver','npc:' + order[0],undefined,npc.id);
          notice.textContent = reply.ok ? '' : reply.reason;
          render(true);
        },{id:'ssAffinityDeliver'});
        if (npc.id === 'yeoul' && typeof ssYeoulRecordAct === 'function' && !livingRiverMarked(game.livingP0)) {
          const accept = game.livingP0.river.record.quest !== 1, count = livingFishRecordCount(game.livingP0);
          // accepted but fewer than 3 species: progress button (official progress line) + a short dex check
          const act = accept ? 'accept' : count >= 3 ? 'claim' : 'progress';
          // affinity gains (+4/+12) show in the toast and the residents menu, not in the dialogue
          const label = {accept:'물고기 기록 의뢰 받기', claim:'물고기 기록 보여 주기',
            progress:'물고기 기록 ' + count + '/3 · 진행 이야기 듣기'}[act];
          const el = button(label,() => { ssYeoulRecordAct(act); if (act !== 'progress') render(true); });
          el.dataset.yrec = act;
          if (act === 'progress') {
            const dex = document.createElement('p');
            dex.className = 'ss-yeoul-dex';
            dex.textContent = Object.keys(LIVING_FISH).map(id => (game.livingP0.fishDex.includes(id) ? '✓ ' : '· ') + LIVING_FISH[id].name).join('  ');
            dex.setAttribute('aria-label','물고기 기록 ' + count + '/3 · ' + dex.textContent);
            host.append(dex);
          }
        }
        if (r.level >= 2 && !r.memory) button(profile.title,() => {
          mode = 'moment'; notice.textContent = ''; ssNpcStopVoice(); $('ssNpcLine').textContent = profile.prompt; render(true);
        },{id:'ssNpcMoment'});
        if (r.giftWeek < ssAffinityWeek(ssAffinityDay()) && ssAffinityDay() >= game.affinity.dayKey)
          button('선물하기',() => {mode = 'gifts'; notice.textContent = ''; render(true);},{id:'ssNpcGifts'});
      }
    }
    if (focus) (host.querySelector('button:not(:disabled)') || $('backBtn')).focus({preventScroll:true});
  }
  const {recall,error} = ssAffinityGreet(npc);
  render();
  const key = 'resident-line:' + SAVE_KEY + ':' + game.seed + ':' + npc.id;
  const guide = ssNpcQuestGuide(npc,field);
  let previous, lastGuide;
  try { previous = sessionStorage.getItem(key); lastGuide = sessionStorage.getItem(key + ':guide'); } catch {}
  const priority = recall || (guide !== lastGuide && guide);
  const line = priority ? {text:priority} : ssNpcEncounterLine(npc,previous,guide);
  try {
    sessionStorage.setItem(key,line.text);
    if (guide && guide === line.text) sessionStorage.setItem(key + ':guide',guide);
  } catch {}
  ssNpcSay(npc,line.text,line.voice);
  notice.textContent = error || line.error || '';
}
