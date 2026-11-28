"""Attach resident bonds to the existing NPC modal and world-save transactions."""
from pathlib import Path
import sys
import json
from voice_assets import voice_map


def patch(html, inline_voices=False):
    def replace(old, new):
        nonlocal html
        if html.count(old) != 1:
            raise ValueError(f"Expected one NPC affinity anchor: {old[:80]}")
        html = html.replace(old, new)

    source = "\n".join(Path(__file__).with_name(name).read_text(encoding="utf-8")
                       for name in ("residents.js", "chapter-one.js", "affinity.js", "dialog.js", "voices.js"))
    source = "const SS_NPC_EXTRA_VOICES=" + json.dumps(voice_map(inline_voices), ensure_ascii=False) + ";\n" + source
    start = html.index("function ssNpcStopVoice(")
    end = html.index("function ssNpcById(", start)
    replace(html[start:end], """function ssNpcStopVoice() {
 const active = ssNpcAudio;
 if (!active) return;
 ssNpcAudio = null;
 active.onended = active.onerror = null;
 active.pause();
 active.removeAttribute('src');
 active.load();
}
function ssNpcPlayVoice(id,lineNo) {
 const first = SS_NPC_VOICE_BASE+'/'+id+'-'+String(lineNo).padStart(2,'0')+'.mp3';
 ssNpcPlayQueue([first]);
}
""")
    replace("if($('ssNpcLine'))ssNpcStopVoice();", "if($('ssNpcSpeaker')||$('ssNpcLine'))ssNpcStopVoice();")
    replace("function setSoundEnabled(value){sfxState.enabled=!!value;", "function setSoundEnabled(value){if(!value)ssNpcStopVoice();sfxState.enabled=!!value;")
    replace("if(sfxState.master)sfxState.master.gain.value=sfxState.volume;saveSoundPref();","if(ssNpcAudio)ssNpcAudio.volume=sfxState.volume; if(sfxState.master)sfxState.master.gain.value=sfxState.volume;saveSoundPref();")
    replace("function newGame(seed=", source + "\nfunction newGame(seed=")
    replace("return {storyM1:ssM1Fresh(),livingP0:freshLivingP0()",
            "return {affinity:ssAffinityNormalize(),storyM1:ssM1Fresh(),livingP0:freshLivingP0()")
    replace("d.livingP0=normalizeLivingP0(d.livingP0);",
            "d.affinity=ssAffinityNormalize(d.affinity);d.livingP0=normalizeLivingP0(d.livingP0);")
    start = html.index("function ssNpcTalk(id){")
    end = html.index("window.__sandstarNpc=", start)
    replace(html[start:end], """function ssNpcTalk(id){
 const npc=ssNpcById(id);if(npc)ssNpcOpenEncounter(npc);
}
""")
    start = html.index("function ssM1Talk(role){")
    end = html.index("\n}",start) + 2
    replace(html[start:end], """function ssM1Talk(role){
 const npc=ssNpcById(role==='seon'?'seoon':role);
 if(!npc)return false;
 ssNpcOpenEncounter(npc,true);
 return true;
}""")
    replace("function showModal(title,html){", "function showModal(title,html){\n if($('ssNpcSpeaker'))ssNpcStopVoice();$('overlay').removeAttribute('aria-labelledby');")
    anchor = '<button class="ss-hub-link" type="button" data-ss-hub="stats">'
    replace(anchor, '<button class="ss-hub-link" type="button" data-ss-hub="residents"><span class="ss-hub-icon" aria-hidden="true">♡</span>주민 호감도</button>\n  ' + anchor)
    replace("case 'cargo': ssCargoMenu();break;", "case 'residents': ssAffinityMenu();break;\n  case 'cargo': ssCargoMenu();break;")

    # Show heard testimony at the physical spring, on either side of the one-time repair.
    replace("생활·채굴은 계속할 수 있습니다.</p>');return true;}",
            "생활·채굴은 계속할 수 있습니다.</p>'+ssChapterFieldNotes(game));return true;}")
    replace("지역을 오가도 소지품은 보존됩니다.</p>`);",
            "지역을 오가도 소지품은 보존됩니다.</p>`+ssChapterFieldNotes(game));")
    replace("미발견 · 마을 X55", "미발견 · 광산 X55")
    # Limit the hook to livingAction. Cooking has a separate transaction with a similar shape.
    replace("if(!anywhereFood&&Math.abs(context.y-context.groundY)>5)",
            "const townDelivery=cmd.type==='npc.deliver' && context.townRecipient && "
            "SS_AFFINITY_DELIVERIES[cmd.target]===context.townRecipient;\n "
            "if(!anywhereFood&&!townDelivery&&Math.abs(context.y-context.groundY)>5)")
    replace("if(tx===null||Math.abs(context.x-tx)>5.2)",
            "if(tx===null||(!townDelivery&&Math.abs(context.x-tx)>5.2))")
    start = html.index("function livingAction(")
    end = html.index("function livingMenu()", start)
    old_action = html[start:end]
    action = old_action.replace("function livingAction(type,target,item){", """function livingAction(type,target,item,townRecipient){
 if (townRecipient && (type !== 'npc.deliver' || SS_AFFINITY_DELIVERIES[target] !== townRecipient || !ssAffinityAtResident(townRecipient))) {
   return {ok:false,reason:'주민에게 가까이 다가가 주세요'};
 }""")
    action = action.replace("if(!townOnly&&target", "if(!townRecipient&&!townOnly&&target")
    action = action.replace("groundY:terrain(p.x)-1,inv:", "groundY:terrain(p.x)-1,townRecipient,inv:")
    action = action.replace("if(!saveGame(true)){", """const oldAffinity = game.affinity;
 const recipient = type === 'npc.deliver' ? SS_AFFINITY_DELIVERIES[target] : null;
 const bond = recipient && ssAffinityGain(oldAffinity, recipient, 'delivery', ssAffinityDay());
 if (bond) game.affinity = bond;
 if(!saveGame(true)){
   game.affinity = oldAffinity;""")
    action = action.replace("updHud();flash(r.message);", """if (bond) {
   const gain = bond.npc[recipient].points - oldAffinity.npc[recipient].points;
   r.message += ' · ' + ssNpcById(recipient).name + ' 호감도 +' + gain;
 }
 updHud();flash(r.message);""")
    if action.count("if (bond)") != 2 or "townRecipient,inv:" not in action or "if(!townRecipient&&!townOnly" not in action:
        raise ValueError("Incomplete living delivery transaction")
    replace(old_action, action)
    css = Path(__file__).with_name("dialog.css").read_text(encoding="utf-8")
    replace("</head>", "<style>" + css + "</style>\n</head>")
    return html


if __name__ == "__main__":
    source, output = map(Path, sys.argv[1:3])
    output.write_text(patch(source.read_text(encoding="utf-8"), "--inline-voices" in sys.argv[3:]), encoding="utf-8")
