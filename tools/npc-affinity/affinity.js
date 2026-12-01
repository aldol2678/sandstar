// World-save relationship data. The reset is 05:00 in Korea (20:00 UTC).
const SS_AFFINITY_THRESHOLDS = [0, 30, 70, 120, 180];
const SS_AFFINITY_LEVELS = ['첫인사', '낯익은 사이', '친한 이웃', '믿는 사이', '오랜 벗'];
const SS_AFFINITY_DELIVERIES = {
  'npc:carpenter': 'harin', 'npc:farmer': 'sola', 'npc:fisher': 'yeoul'
};

// These short notebook entries unlock separately from the original voiced dialogue.
const SS_AFFINITY_NOTES = {
  harin: ['하린이 내 손에 맞는 망치 자루를 골라 주었다.', '수리한 집 문틀에 둘이 키를 재고 연필금을 그었다.', '하린은 새로 단 문이 잘 닫히는지 내게 먼저 물었다.', '빈집에 불이 들어왔다. 하린이 나를 첫 손님으로 불렀다.'],
  sola: ['솔아가 내 손바닥에 밀 씨앗을 놓고 결을 보여 주었다.', '밭일을 마치고 둘이 흙 묻은 손으로 관찰 일지를 넘겼다.', '솔아가 반딧불나무 그늘에 내 자리를 비워 두었다.', '올해 첫 이삭을 발견한 사람으로 내 이름도 일지에 남았다.'],
  yeoul: ['여울과 돌을 하나씩 던져 물결이 퍼지는 쪽을 맞혔다.', '둘이 강가에 앉아 물살 소리만 듣고 저녁을 보냈다.', '여울은 물빛이 달라지면 나부터 불러 준다.', '강가에 나란히 앉았다. 오늘은 여울이 먼저 내 이야기를 기다렸다.'],
  seoon: ['서온이 수정에 비스듬히 빛을 비추는 법을 보여 주었다.', '서온의 표본 꼬리표에 내가 주운 자리도 적혔다.', '아직 설명이 안 되는 별맥 기록을 둘이 같이 펼쳐 보았다.', '서온이 조사 일지 첫 장에 내 이름을 나란히 적었다.'],
  maru: ['마루가 장터를 한 바퀴 돌며 단골들의 이름을 알려 주었다.', '장이 파한 뒤 마루와 못생긴 당근을 반씩 나눠 먹었다.', '마루가 자리를 비우며 잠깐 가게를 봐 달라고 했다.', '마루가 좌판 뒤 의자를 하나 더 놨다. 내 자리라고 한다.'],
  tobak: ['토박이 망치질을 멈추고 쇠가 식는 소리를 들려주었다.', '대장간 한구석에 내 키에 맞춘 앞치마가 걸렸다.', '토박이 처음 벼렸던 휘어진 못을 손에 쥐여 주었다.', '불을 끌 무렵 토박이 찻잔 두 개를 꺼냈다.'],
  gaengi: ['갱이가 오래된 헬멧의 흠집 하나를 짚으며 한참을 웃었다.', '갱이가 갱도에서 쉬기 좋은 바위턱을 알려 주었다.', '갱이가 처음 길을 잃었던 날 이야기를 내게 들려주었다.', '갱이가 내 옆에 램프를 걸었다. 오늘은 내가 앞장섰다.']
};

function ssAffinityDay(now = Date.now()) {
  return new Date(now + 4 * 3600000).toISOString().slice(0, 10);
}

// Use the already-shifted game day so Monday 04:59 and 05:00 fall in different weeks.
function ssAffinityWeek(day) {
  const monday = new Date(day + 'T00:00:00Z');
  monday.setUTCDate(monday.getUTCDate() - (monday.getUTCDay() + 6) % 7);
  return monday.toISOString().slice(0, 10);
}

function ssAffinityLevel(points) {
  return SS_AFFINITY_THRESHOLDS.filter(min => points >= min).length;
}

function ssAffinityCount(value, max) {
  return Number.isSafeInteger(value) ? Math.min(max, Math.max(0, value)) : 0;
}

function ssAffinityNormalize(raw) {
  if (raw && raw.v != null && raw.v !== 1) return raw;
  const npc = { ...raw?.npc };
  for (const id of Object.keys(SS_AFFINITY_NOTES)) {
    const old = npc[id];
    const points = ssAffinityCount(old?.points, 180);
    const profile = SS_AFFINITY_RESIDENTS[id];
    const tastes = Object.keys(profile.gifts).filter(item => Array.isArray(old?.tastes) && old.tastes.includes(item));
    const choice = profile.choices.find(c => c.id === old?.memory);
    const chapterHeard = SS_CHAPTER_ONE_TOPICS.map(t => t.key)
      .filter(key => Array.isArray(old?.chapterHeard) && old.chapterHeard.includes(key));
    npc[id] = { ...old, points, level: ssAffinityLevel(points), tastes, chapterHeard,
      giftWeek: typeof old?.giftWeek === 'string' ? old.giftWeek : '',
      memory: choice?.id || '', recalled: !!choice && old.recalled === true };
  }
  return { ...raw, v: 1, npc, tickets: ssAffinityCount(raw?.tickets, 30),
    dayKey: typeof raw?.dayKey === 'string' ? raw.dayKey : '',
    deliveryPoints: ssAffinityCount(raw?.deliveryPoints, 10) };
}

// A gift may still teach a taste at the point cap. The caller commits the full transaction.
function ssAffinityGain(state, id, source, day, item) {
  if (state.v !== 1 || !Object.hasOwn(SS_AFFINITY_NOTES, id) || day < state.dayKey) return null;
  const resident = state.npc[id];
  const deliveries = day === state.dayKey ? state.deliveryPoints : 0;
  let gain;
  if (source === 'talk') {
    if (resident.greetedDay >= day) return null;
    gain = 6;
  } else if (source === 'delivery') {
    gain = Math.min(2, 10 - deliveries);
  } else if (source === 'gift') {
    const profile = SS_AFFINITY_RESIDENTS[id];
    if (!Object.hasOwn(profile.gifts, item) || resident.giftWeek >= ssAffinityWeek(day)) return null;
    gain = item === profile.favorite ? 10 : 4;
  } else return null;
  const points = Math.min(180, resident.points + gain);
  if (points === resident.points && source !== 'gift') return null;
  const level = ssAffinityLevel(points);
  const next = { ...resident, points, level };
  if (source === 'talk') next.greetedDay = day;
  if (source === 'gift') {
    next.giftWeek = ssAffinityWeek(day);
    next.tastes = [...new Set([...resident.tastes, item])];
  }
  return { ...state, npc: { ...state.npc, [id]: next }, dayKey: day,
    deliveryPoints: deliveries + (source === 'delivery' ? points - resident.points : 0),
    tickets: Math.min(30, state.tickets + (level - resident.level) * 2) };
}

// A 2.5D villager fulfils the same order and uses the same cooldown as the 2D counter.
function ssAffinityAtResident(id) {
  if (!town25dActive || ssRegion !== TOWN_WORLD_ID) return false;
  const target = t25Closest();
  return target?.npc === id && t25Distance(target) <= 2.65;
}

function ssAffinityGiftCount(world, item) {
  if (Object.hasOwn(LIVING_FISH, item) && typeof livingFishFree === 'function')
    return livingFishFree(world.livingP0, item);
  if (Object.hasOwn(LIVING_ITEM_NAMES, item)) return livingInt(world.livingP0.bag[item]);
  return sellableOreCount(item, world);
}

function ssAffinityGive(npc, item) {
  const profile = SS_AFFINITY_RESIDENTS[npc.id];
  if (!Object.hasOwn(profile.gifts, item) || !ssAffinityAtResident(npc.id)) return {message:'주민 곁에서 건넬 수 있어요.'};
  let notice = '이번 주 선물은 이미 건넸어요.';
  let gain = 0;
  const ok = safeMarketTransaction(world => {
    const next = ssAffinityGain(world.affinity, npc.id, 'gift', ssAffinityDay(), item);
    if (!next) return false;
    if (ssAffinityGiftCount(world, item) < 1) {
      notice = '건넬 수 있는 물건이 없어요.';
      return false;
    }
    const bag = Object.hasOwn(LIVING_ITEM_NAMES, item) ? world.livingP0.bag : world.inv;
    bag[item]--;
    gain = next.npc[npc.id].points - world.affinity.npc[npc.id].points;
    world.affinity = next;
    notice = '선물을 저장하지 못했어요. 다시 건네 주세요.';
    return true;
  });
  if (!ok) return {message:notice};
  const message = npc.name + ' “' + profile.gifts[item] + '” · ' + (item === profile.favorite ? '특히 좋아하는 선물' : '좋아하는 선물') + (gain ? ' · 호감도 +' + gain : '');
  return {message,line:profile.gifts[item]};
}

function ssAffinityChoose(npc, choice) {
  const old = game.affinity, resident = old.npc[npc.id];
  if (resident.level < 2 || resident.memory || !SS_AFFINITY_RESIDENTS[npc.id].choices.includes(choice)) return {message:''};
  game.affinity = { ...old, npc: { ...old.npc, [npc.id]: { ...resident, memory: choice.id, recalled: false } } };
  if (saveGame(true)) return {message:npc.name + ' “' + choice.reply + '”',line:choice.reply};
  game.affinity = old;
  return {message:'이야기를 저장하지 못했어요. 다시 골라 주세요.'};
}

function ssAffinityGreet(npc) {
  const old = game.affinity;
  if (old?.v !== 1) return {};
  const resident = old.npc[npc.id];
  const memory = !resident.recalled && SS_AFFINITY_RESIDENTS[npc.id].choices.find(c => c.id === resident.memory);
  const gained = ssAffinityGain(old, npc.id, 'talk', ssAffinityDay());
  if (!gained && !memory) return {};
  const next = gained || old;
  game.affinity = memory ? {...next, npc:{...next.npc, [npc.id]:{...next.npc[npc.id], recalled:true}}} : next;
  if (saveGame(true)) return {recall:memory?.recall};
  game.affinity = old;
  return {error:'인사를 저장하지 못했어요. 다시 말을 걸어 주세요.'};
}

function ssAffinityItemName(item) {
  return LIVING_ITEM_NAMES[item] || MATERIAL_NAMES[item];
}

function ssAffinityMenu() {
  const state = game.affinity;
  if (state?.v !== 1) { showModal('주민 호감도','<p>이 저장본의 주민 기록을 읽을 수 없어요.</p>'); return; }
  const cards = SS_NPC_DATA.map(npc => {
    const r = state.npc[npc.id], profile = SS_AFFINITY_RESIDENTS[npc.id];
    const next = SS_AFFINITY_THRESHOLDS[r.level] || 180;
    const choice = profile.choices.find(c => c.id === r.memory);
    const notes = SS_AFFINITY_NOTES[npc.id].slice(0,r.level - 1);
    const tastes = r.tastes.map(item => ssAffinityItemName(item) + (item === profile.favorite ? ' · 특히 좋아함' : ' · 좋아함'));
    return '<details class="ss-resident-card" data-resident="' + npc.id + '"><summary>'
      + '<span class="ss-resident-mark" style="--coat:' + npc.coat + '" aria-hidden="true">' + npc.emoji + '</span>'
      + '<span><strong>' + npc.name + '</strong><small>' + SS_AFFINITY_LEVELS[r.level - 1] + '</small></span>'
      + '<span class="ss-resident-score">' + r.points + ' / ' + next + '</span></summary><div class="ss-resident-detail">'
      + '<p>' + npc.role + ' · ' + (r.giftWeek === ssAffinityWeek(ssAffinityDay()) ? '이번 주 선물 전달함' : '이번 주 선물 가능') + '</p>'
      + '<p>선물 힌트 · ' + profile.hint + '</p>' + (tastes.length ? '<p>' + tastes.join(' / ') + '</p>' : '')
      + (notes.length ? '<ul>' + notes.map(note => '<li>' + note + '</li>').join('') + '</ul>' : '')
      + (choice ? '<p>' + profile.title + ' · 내 선택 “' + choice.label + '”</p><p>“' + choice.reply + '”</p>'
        : '<p>' + profile.title + ' · ' + (r.level >= 2 ? '만나서 이야기할 수 있어요.' : '호감도 30점에서 열려요.') + '</p>')
      + '</div></details>';
  }).join('');
  showModal('주민 호감도','<div class="ss-resident-list">' + cards + '</div><p class="ss-resident-rules">축제 티켓 ' + state.tickets
    + '장 · 첫 대화 +6 · 납품 +2 (하루 합계 10점) · 선물 +4 또는 +10<br>첫 대화는 매일, 선물은 월요일 오전 5시에 갱신돼요.</p>');
  $('dialog').scrollTop = 0;
  $('dialog').querySelector('summary').focus({preventScroll:true});
}
