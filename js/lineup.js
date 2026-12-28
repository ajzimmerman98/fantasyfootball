// Lineup tab: candidates, the best lineup, lineup cards (points, matchup preview, kickoff, weather, locks), building.
// Loaded as a plain script by index.html, in order; files share one global scope.
const cmp=(a,b)=>{for(let i=0;i<Math.max(a.length,b.length);i++){const x=a[i]??0,y=b[i]??0;if(x!==y)return x<y?-1:1}return 0};
function fk(c,slot){
  const cur=c.cur?0:1;
  if(slot==="SUPER_FLEX"){if(c.rsf!=null)return[0,c.rsf,cur];return[1,c.pos==="QB"?0:1,...fk(c,"FLEX")]}
  if(c.rf!=null)return[0,c.rf,cur];
  if(c.rp!==Infinity)return[1,c.rp,cur];
  return[2,0,cur];
}
const realIds=a=>(a||[]).filter(x=>x&&x!=="0");
function candidates(roster,starters,players,ranks,allowDoubt){
  const benchOnly=new Set([...(roster.reserve||[]),...(roster.taxi||[])]);
  const cur=new Set(realIds(starters));
  const out=[];
  for(const id of roster.players||[]){
    if(benchOnly.has(id))continue;const p=players[id];if(!p)continue;
    const isSk=["RB","WR","TE"].includes(p.p),isSf=p.p!=="K"&&p.p!=="DEF";
    let rp=lookup(ranks[p.p],p);if(rp==null&&["RB","WR","TE"].includes(p.p))rp=lookup(ranks.FLEX,p);
    out.push({id,name:p.n||(p.f+" "+p.l),pos:p.p,team:p.t,inj:p.i,
      out:OUT.has(p.i)||(!allowDoubt&&p.i==="Doubtful"),
      rp:rp??Infinity,pr:isSk?lookupPosRank(ranks.FLEX,p):null,rf:isSk?lookup(ranks.FLEX,p):null,rsf:isSf?lookup(ranks.SUPERFLEX,p):null,cur:cur.has(id)});
  }
  return out;
}
// fixed = {slot index: player} for starters whose game has started (they stay); frozen = ids that can't be moved
function build(slots,cands,fixed={},frozen=new Set()){
  const res=Array(slots.length).fill(null),used=new Set(),av=cands.filter(c=>!c.out&&!frozen.has(c.id));
  for(const [i,c] of Object.entries(fixed)){res[i]=c;used.add(c.id)}
  slots.forEach((s,i)=>{if(res[i]||!STRICT.has(s))return;
    const pool=av.filter(c=>c.pos===s&&!used.has(c.id)).sort((a,b)=>cmp([a.rp,a.cur?0:1],[b.rp,b.cur?0:1]));
    if(pool[0]){res[i]=pool[0];used.add(pool[0].id)}});
  for(const st of FLEX_ORDER)slots.forEach((s,i)=>{if(s!==st||res[i])return;
    const pool=av.filter(c=>FLEX[s].includes(c.pos)&&!used.has(c.id)).sort((a,b)=>cmp(fk(a,s),fk(b,s)));
    if(pool[0]){res[i]=pool[0];used.add(pool[0].id)}});
  return res;
}

// Rank at his position (QB6, WR21) and, for RB/WR/TE, his FLEX rank too (the list that decides flex spots)
const rankTxt=c=>c.rp===Infinity?"--":["QB","K","DEF"].includes(c.pos)?c.pos+c.rp:(c.pr?c.pr+" · ":"")+"FLEX "+c.rp;
const fmtKick=d=>d.toLocaleString([],{weekday:"short",hour:"numeric",minute:"2-digit"});
const ptsHtml=v=>v==null?"":`<div class="pts">${v} pts</div>`;
function render(lg,roster,cur,players,ranks,opts){
  const {starters,src}=cur;
  const pv=c=>opts.pts?opts.pts(players[c.id]):null;
  const slots=lg.roster_positions.filter(p=>!NON.has(p));
  const cands=candidates(roster,starters,players,ranks,opts.allowDoubt),byId=Object.fromEntries(cands.map(c=>[c.id,c]));
  // Kickoff/weather from the NFL schedule; once a player's game starts he's locked: starters stay put, bench players can't come in
  const gm=c=>opts.games?opts.games[teamKey(c.team)]||null:null,locked=c=>{const g=gm(c);return!!g&&g.state!=="pre"};
  const fixed={},frozen=new Set();
  if(opts.games){const cs=starters||[];slots.forEach((s,i)=>{const c=byId[cs[i]];if(c&&locked(c))fixed[i]=c});for(const c of cands)if(locked(c))frozen.add(c.id)}
  const line=build(slots,cands,fixed,frozen);
  // Kickoff and weather only for games still to come; a player whose game has started is shown faded with a 🔒
  const gameLine=c=>{if(!opts.games)return"";const g=gm(c);if(!g||g.state!=="pre")return"";
    const opp=teamKey(c.team)===g.home?`vs ${g.away}`:`@ ${g.home}`;
    const fl=g.v?.roof==="open"?wxFlags(g.wx).map(([t,k])=>`<span class="chip ${k}">${esc(t)}</span>`).join(""):"";
    const cl=opts.standings?clinchChip(opts.standings[teamKey(c.team)],opts.week):"";
    return`<div class="gm">${esc(fmtKick(g.date))} ${esc(opp)}${fl}${cl}</div>`};
  const lockCls=c=>locked(c)?" lk":"",lockIco=c=>locked(c)?`<span class="lki" title="Game started">🔒</span> `:"";
  const nw=new Set(line.filter(Boolean).map(c=>c.id)),old=new Set(realIds(starters));
  // Close calls: rank only compares within one list (QB, FLEX for RB/WR/TE, K, DEF)
  const listOf=c=>c.pos==="QB"?"QB":["RB","WR","TE"].includes(c.pos)?"FLEX":c.pos;
  const fits=(slot,pos)=>STRICT.has(slot)?pos===slot:!!FLEX[slot]?.includes(pos);
  const ranked=c=>c&&c.rp!==Infinity&&!c.out;
  const close=(a,b)=>ranked(a)&&ranked(b)&&listOf(a)===listOf(b)&&Math.abs(a.rp-b.rp)<=CLOSE_RANKS;
  const rk=c=>c.out?(c.inj||"out"):c.rp===Infinity?"unranked":rankTxt(c);
  const ptsOf=c=>{const v=pv(c);return v==null?null:+v};
  // The bench player closest behind a kept starter (within a few places on the same list), for a "Close call" note
  const rival=(c,slot)=>cands.filter(b=>!nw.has(b.id)&&!frozen.has(b.id)&&fits(slot,b.pos)&&close(c,b)&&b.rp>=c.rp).sort((x,y)=>x.rp-y.rp)[0];
  let h="",mu=null;
  // Free agents for an empty spot: the best-ranked player on the week's list who's on no roster in this league and
  // whose game hasn't started (ranked lists leave out players on bye)
  const listKey=pos=>pos==="QB"?"QB":["RB","WR","TE"].includes(pos)?"FLEX":pos;
  let taken=null;
  const freeAgentFor=slot=>{
    if(!opts.lists)return null;
    if(!taken){taken={};for(const k of Object.keys(opts.lists)){const t=ranks[k];taken[k]=new Set();if(!t)continue;
      for(const id of opts.rostered||[]){const p=players[id];if(p){const r=lookup(t,p);if(r!=null)taken[k].add(r)}}}}
    const poss=STRICT.has(slot)?[slot]:FLEX[slot]||[],best=[];
    for(const k of [...new Set(poss.map(listKey))]){const ps=opts.lists[k];if(!ps)continue;
      const pc={};
      for(const e of ps){const pos=k==="FLEX"?e.pos:k;pc[pos]=(pc[pos]||0)+1;
        if(!poss.includes(pos)||taken[k].has(e.r))continue;
        const g=opts.games?opts.games[teamKey(e.t)]:null;if(opts.games&&(!g||g.state!=="pre"))continue;
        const fp={n:e.n,f:"",l:"",p:pos,t:e.t};
        best.push({n:e.n,pos,t:e.t,r:e.r,rank:k==="FLEX"?`${pos}${pc[pos]} · FLEX ${e.r}`:pos+e.r,pts:opts.pts?opts.pts(fp):null,kick:g?`${fmtKick(g.date)} ${teamKey(e.t)===g.home?"vs "+g.away:"@ "+g.home}`:"",cl:opts.standings?clinchChip(opts.standings[teamKey(e.t)],opts.week):""});break}}
    // A superflex spot: QB or skill player, whoever projects for more
    return best.sort((a,b)=>(b.pts??-1)-(a.pts??-1))[0]||null;
  };
  // Matchup preview: projected points of the suggested lineup (and your current one) vs the opponent's set lineup
  if(opts.opp&&opts.pts){const sum=a=>a.reduce((t,v)=>t+(v||0),0),my=sum(line.filter(Boolean).map(pv)),curPts=sum(realIds(starters).map(id=>opts.pts(players[id]))),them=sum(opts.opp.starters.map(id=>opts.pts(players[id])));
    if(my>0||them>0){mu={opp:opts.opp.name,my:+my.toFixed(1),them:+them.toFixed(1),win:Math.round(winProb(my,them)*100)};h+=matchupHtml(opts.opp,my,curPts,them,opts.week)}}
  // Guillotine: no opponent; where your suggested lineup stands against the chop line (every team left)
  if(opts.chop&&opts.pts){const sum=a=>a.reduce((t,v)=>t+(v||0),0),my=sum(line.filter(Boolean).map(pv));
    const others=opts.chop.teams.map(t=>({...t,proj:sum(t.starters.map(id=>opts.pts(players[id])))}));
    if(my>0||others.some(t=>t.proj>0)){const c=chopOdds({proj:my,pts:opts.chop.myPoints},others);mu={chop:true,my:+my.toFixed(1),risk:Math.round(c.risk*100),left:others.length+1};h+=chopHtml(c,opts.week)}}
  slots.forEach((s,i)=>{const c=line[i];
    if(!c){const f=freeAgentFor(s);
      h+=`<div class="slot"><span class="s">${esc(s.replace("_"," "))}</span><span>Nobody eligible${f?`<div class="fas">➕ Pick up ${esc(f.n)} <span class="r">${esc(f.pos)} ${esc(f.t||"FA")}</span>${f.kick?`<div class="gm">${esc(f.kick)}${f.cl||""}</div>`:""}</div>`:""}</span><span class="r">${f?esc(f.rank):""}${f?ptsHtml(f.pts):""}</span></div>`;return}
    const notes=[];if(opts.games&&!gm(c))notes.push("BYE");else if(c.rp===Infinity&&(ranks[c.pos]||(["RB","WR","TE"].includes(c.pos)&&ranks.FLEX)))notes.push(opts.games?"UNRANKED":"UNRANKED (bye?)");if(c.inj)notes.push(c.inj);
    const cc=!fixed[i]&&old.has(c.id)?rival(c,s):null,ccp=cc&&ptsOf(cc);
    const ccHtml=cc?`<div class="cc">Close call: ${esc(cc.name)} (${esc(rk(cc))}${ccp!=null?` · ${ccp} pts`:""})</div>`:"";
    h+=`<div class="slot${lockCls(c)}"><span class="s">${esc(s.replace("_"," "))}</span><span>${lockIco(c)}${esc(c.name)} <span class="r">${esc(c.pos)} ${esc(c.team||"")}</span>${notes.length?`<div class="n">${esc(notes.join(", "))}</div>`:""}${gameLine(c)}${ccHtml}</span><span class="r">${esc(rankTxt(c))}${ptsHtml(pv(c))}</span></div>`});
  const hasL=c=>ranks[c.pos]||(["RB","WR","TE"].includes(c.pos)&&ranks.FLEX);
  const tg=c=>c.out?` (${c.inj||"out"})`:!c.pos||!hasL(c)?"":c.rp===Infinity?" (unranked)":` (${c.pr?c.pr+", ":""}#${c.rp})`;
  const byName=(a,b)=>a.name.localeCompare(b.name);
  const starts=[...nw].filter(i=>!old.has(i)).map(i=>byId[i]).sort(byName);
  const sits=[...old].filter(i=>!nw.has(i)).map(i=>byId[i]||{name:players[i]?.n||`Unknown player (${i})`}).sort(byName);
  h+=`<div class="swaps">`;
  const nLocked=Object.keys(fixed).length;
  if(nLocked)h+=`<div class="ok" style="margin-bottom:4px">🔒 ${nLocked} starter${nLocked>1?"s":""} already playing or done, so ${nLocked>1?"they stay":"he stays"} put.</div>`;
  if(!starts.length&&!sits.length)h+=`<div class="ok">No changes: your lineup already matches the rankings.</div>`;
  else h+=`<h3 class="swh">Make these swaps</h3>`+swapsHtml(pairSwaps(starts,sits,{slots,starters,line,gm,fits}),{rk,ptsOf,close});
  const espn=lg.provider==="espn",link=espn?`https://fantasy.espn.com/football/team?leagueId=${encodeURIComponent(String(lg.league_id).replace(/^espn:/,""))}&teamId=${encodeURIComponent(roster.roster_id)}`:`https://sleeper.com/leagues/${encodeURIComponent(lg.league_id)}`;
  h+=`<a class="openl" href="${esc(link)}" target="_blank" rel="noopener">Open in ${espn?"ESPN":"Sleeper"} ↗</a>`;
  h+=`</div>`;
  const bench=cands.filter(c=>!nw.has(c.id)).sort((a,b)=>a.rp===b.rp?a.name.localeCompare(b.name):a.rp<b.rp?-1:1);
  const row=(c,tag)=>`<div class="slot${lockCls(c)}"><span class="s">${tag}</span><span>${lockIco(c)}${esc(c.name)} <span class="r">${esc(c.pos)} ${esc(c.team||"")}</span>${c.inj?`<div class="n">${esc(c.inj)}</div>`:""}${gameLine(c)}</span><span class="r">${esc(rankTxt(c))}${ptsHtml(pv(c))}</span></div>`;
  if(bench.length)h+=`<details class="bn"><summary>Bench (${bench.length})</summary>`+bench.map(c=>row(c,"BN")).join("")+`</details>`;
  // Taxi squad (dynasty) and IR: can't start, but worth seeing; ranked like everyone else
  const held=(ids,tag,label)=>{const cs=candidates({players:ids},[],players,ranks,opts.allowDoubt).sort((a,b)=>a.rp===b.rp?a.name.localeCompare(b.name):a.rp<b.rp?-1:1);
    return cs.length?`<details class="bn"><summary>${label} (${cs.length})</summary>`+cs.map(c=>row(c,tag)).join("")+`</details>`:""};
  h+=held(roster.taxi||[],"TAXI","Taxi squad")+held(roster.reserve||[],"IR","Injured reserve");
  if(opts.debug)h+=debugBlock(slots,starters,line,src,players,byId);
  if(opts.collect)opts.collect.push({leagueId:lg.league_id,leagueName:lg.name,scoring:opts.scoring,rankingsPub:opts.pub,result:{matchup:mu,
    slots:slots.map((s,i)=>{const c=line[i];return c?{slot:s,name:c.name,pos:c.pos,team:c.team||"",rank:rankTxt(c),pts:pv(c)}:{slot:s,name:null}}),
    starts:starts.map(c=>c.name+tg(c)),sits:sits.map(c=>c.name+tg(c))}});
  const needs=!!(starts.length||sits.length||line.some(x=>!x));
  // Swaps = players coming in; a starter benched with nobody to replace him leaves an empty spot instead
  const nSw=starts.length,empty=line.filter(x=>!x).length,win=!mu?"":mu.chop?` · ${mu.risk}% chop risk`:` · ${mu.win}% to win`;
  const what=[nSw?`${nSw} swap${nSw>1?"s":""}`:"",empty?`${empty} empty spot${empty>1?"s":""}`:""].filter(Boolean).join(", ");
  const tag=needs?`<span class="ndc">${esc(what)}${win}</span>`:`<span class="okc">✓ Lineup is set${win}</span>`;
  const html=`<details class="card lg${needs?" need":" set"}" id="lg-${esc(String(lg.league_id).replace(/[^\w-]/g,"_"))}"${needs?" open":""}><summary><b>${esc(lg.name)}</b> ${tag}</summary>${h}</details>`;
  return{html,needs,id:"lg-"+String(lg.league_id).replace(/[^\w-]/g,"_"),name:lg.name,swaps:nSw,empty};
}
const CLOSE_RANKS=3; // within this many places on the same rankings list counts as a close call
// Pair each player coming in with one going out (preferring one whose spot he can take), soonest kickoff first
function pairSwaps(starts,sits,{slots,starters,line,gm,fits}){
  const kick=c=>{const g=c&&gm(c);return g&&g.state==="pre"?+g.date:Infinity};
  const outs=sits.map(c=>({c,slot:slots[(starters||[]).indexOf(c.id)]||""})),pairs=[];
  for(const c of starts.slice().sort((a,b)=>kick(a)-kick(b))){
    const slot=slots[line.findIndex(x=>x&&x.id===c.id)]||"";
    let k=outs.findIndex(o=>fits(o.slot,c.pos));if(k<0)k=outs.length?0:-1;
    const o=k>=0?outs.splice(k,1)[0].c:null;
    pairs.push({in:c,out:o,slot,at:Math.min(kick(c),kick(o))});
  }
  for(const o of outs)pairs.push({in:null,out:o.c,slot:o.slot,at:kick(o.c)});
  return pairs.sort((a,b)=>a.at-b.at);
}
function swapsHtml(pairs,{rk,ptsOf,close}){
  return pairs.map(p=>{
    const a=p.in,b=p.out,pa=a&&ptsOf(a),pb=b&&b.pos?ptsOf(b):null,tags=[];
    if(a&&b&&b.pos&&close(a,b))tags.push(`<span class="cc">close call</span>`);
    if(a&&b&&pa!=null&&pb!=null&&!b.out&&pa<pb-0.5)tags.push(`<span class="cc">projections favor keeping ${esc(b.name)}</span>`);
    const head=a&&b?`🔁 <span class="start">Start</span> ${esc(a.name)} · <span class="sit">bench</span> ${esc(b.name)}`:a?`<span class="start">Start</span> ${esc(a.name)} · empty spot`:`<span class="sit">Bench</span> ${esc(b.name)} · nobody eligible to replace him`;
    const meta=[p.slot.replace("_"," "),isFinite(p.at)?fmtKick(new Date(p.at)):"",a&&b&&b.pos?`${rk(a)} vs ${rk(b)}`:a?rk(a):b.pos?rk(b):"",pa!=null&&pb!=null?`${pa} vs ${pb} pts`:pa!=null?`${pa} pts`:""].filter(Boolean);
    return`<div class="sw"><div>${head}</div><div class="m">${esc(meta.join(" · "))}${tags.length?" · "+tags.join(" · "):""}</div></div>`}).join("");
}
function debugBlock(slots,starters,line,src,players,byId){
  const nm=id=>!id||id==="0"?"(empty)":byId[id]?.name||players[id]?.n||null;
  const cell=id=>{const n=nm(id);return n==null?`<span class="miss">missing from player data (${esc(id)})</span>`:`${esc(n)} <span class="r">${esc(id||"")}</span>`};
  let h=`<details class="dbg" open><summary>Debug</summary><div>Current starters from: ${esc(src)}</div><table><tr><td>Slot</td><td>Current</td><td>Suggested</td></tr>`;
  slots.forEach((s,i)=>{h+=`<tr><td>${esc(s)}</td><td>${cell((starters||[])[i])}</td><td>${line[i]?cell(line[i].id):"(none)"}</td></tr>`});
  return h+`</table></details>`;
}
async function run(force,auto){
  const user=$("user").value.trim(),source=$("rsrc").value;
  store.set("user",user);
  const out=$("out"),st=$("status");out.innerHTML="";showWarn("l_warn",[]);
  if(!user){st.textContent="Enter your Sleeper username.";return}
  $("go").disabled=true;
  try{
    const {state,week,leagues,players,rosters,matchups,mineAll,curAll,espnErrors}=await loadSleeper(user,force,st,auto);
    store.set("cur_week",String(week));
    const idx=leagues.map((lg,i)=>mineAll[i]?i:-1).filter(i=>i>=0);
    const scOf=lg=>leagueFormat(lg).sc;
    const need=[...new Set(idx.map(i=>scOf(leagues[i])))],ptsNeed=[...new Set(idx.map(i=>leagueFormat(leagues[i]).sc))];
    st.textContent=`Loading ${srcLabel(source)} rankings…`;
    // Rankings from the chosen source; Sleeper projections (in each league's own scoring) for the points; trade values for TV tags
    const [rk,pj,users,games,standings]=await Promise.all([
      Promise.all(need.map(sc=>rankLists(source,"week",state.season,week,sc))),
      Promise.all(ptsNeed.map(sc=>rankLists("sleeper","week",state.season,week,sc).catch(()=>null))),
      // Team names for the matchup preview (Sleeper leagues with a matchup this week)
      Promise.all(leagues.map((lg,i)=>Array.isArray(matchups[i])&&matchups[i].length?api(`/league/${lg.league_id}/users`).catch(()=>[]):null)),
      gameInfo(state,week).catch(()=>null),
      loadStandings(state.season).catch(()=>null)]);
    const fatal=rk.flat().find(r=>r.err&&/not Boone/.test(r.err.message));if(fatal)throw fatal.err;
    const R={},P={},pubs={};
    const RAW={};
    need.forEach((sc,j)=>{const t={},raw={};let pub=0;LISTS.forEach(([k],n)=>{const r=rk[j][n];if(r.ps&&r.ps.length){t[k]=parseList(listText(r.ps),k);raw[k]=r.ps;pub=Math.max(pub,r.pub)}});if(Object.keys(t).length){R[sc]=t;RAW[sc]=raw;pubs[sc]=pub}});
    if(!Object.keys(R).length){const e=rk.flat().find(r=>r.err);throw e?e.err:new Error(`${srcLabel(source)} week ${week} rankings aren't published yet.`)}
    ptsNeed.forEach((sc,j)=>{const res=pj[j];if(!res)return;const t={};LISTS.forEach(([k],n)=>{const r=res[n];if(r&&r.ps&&r.ps.length)t[k]={table:parseList(listText(r.ps),k),pts:Object.fromEntries(r.ps.map(p=>[p.r,p.pts]))}});if(Object.keys(t).length)P[sc]=t});
    st.textContent=`Season ${state.season}, week ${week}. ${idx.length} league(s). ${srcLabel(source)}${source==="sleeper"?"":" rankings"} updated ${fmtTime(Math.max(...Object.values(pubs)))}.`;
    showWarn("l_warn",[...rk.map(r=>r.warn),...pj.map(r=>r&&r.warn),Object.keys(P).length?null:"Sleeper projections didn't load, so projected points and the matchup preview are missing.",...espnErrors.map(e=>`ESPN league ${e.leagueId}: ${e.error}`)]);
    // Doubtful players aren't started; the per-slot debug table shows only with ?debug in the address
    const opts={allowDoubt:false,debug:DEBUG,collect:[]},cards=[];
    leagues.forEach((lg,i)=>{
      const mine=mineAll[i],sc=scOf(lg),ranks=R[sc];
      if(!mine){cards.push({needs:true,html:`<div class="card"><h2>${esc(lg.name)}</h2><div class="ok">Couldn't find your roster.</div></div>`});return}
      if(!ranks){cards.push({needs:true,html:`<div class="card"><h2>${esc(lg.name)}</h2><div class="ok">No ${sc==="HALF"?"half-PPR":"PPR"} rankings available.</div></div>`});return}
      const pt=P[leagueFormat(lg).sc];
      const pts=p=>{const k=p&&secOf(p.p),l=pt&&k&&pt[k];if(!l)return null;const r=lookup(l.table,p);return r==null?null:l.pts[r]??null};
      cards.push(render(lg,mine,curAll[i],players,ranks,{...opts,pts,games,standings,scoring:sc,pub:pubs[sc],week,opp:isGuillotine(lg)?null:opponent(mine,matchups[i],rosters[i],users[i]),chop:isGuillotine(lg)?chopTeams(mine,matchups[i],rosters[i],users[i]):null,
        lists:RAW[sc],rostered:rosters[i].flatMap(r=>r.players||[])}));
    });
    // A summary bar, then leagues with something to change first; the ones already set follow, collapsed
    out.insertAdjacentHTML("beforeend",summaryBar(cards)+[...cards.filter(c=>c.needs),...cards.filter(c=>!c.needs)].map(c=>c.html).join(""));
    if(synced())saveBuilds(+state.season,week,source,opts.collect).catch(e=>{st.textContent+=` Couldn't save: ${e.message}`});
  }catch(e){st.innerHTML=`<span class="err">${esc(e.message)}</span>`}
  $("go").disabled=false;
}
// "2 of 7 leagues need changes · 5 set", with a button per league that needs something (jumps to it and opens it)
function summaryBar(cards){
  const lg=cards.filter(c=>c.id),need=lg.filter(c=>c.needs);if(lg.length<2)return"";
  const what=c=>[c.swaps?`${c.swaps} swap${c.swaps>1?"s":""}`:"",c.empty?`${c.empty} empty spot${c.empty>1?"s":""}`:""].filter(Boolean).join(", ");
  return`<div class="sumbar"><div>${need.length?`<b>${need.length} of ${lg.length} leagues need changes</b> · ${lg.length-need.length} set`:`<b>All ${lg.length} lineups are set</b>`}</div>`+
    (need.length?`<div class="jumps">${need.map(c=>`<button class="jump" data-jump="${esc(c.id)}">${esc(c.name)} · ${esc(what(c))}</button>`).join("")}</div>`:"")+`</div>`;
}
$("out").addEventListener("click",e=>{const id=e.target.closest("[data-jump]")?.dataset.jump;if(!id)return;const el=document.getElementById(id);if(el){el.open=true;el.scrollIntoView({behavior:"smooth",block:"start"})}});
// Guillotine: every other team still alive, with its set lineup and live points (plus yours)
function chopTeams(mine,mm,rosters,users){
  const by=Object.fromEntries((Array.isArray(mm)?mm:[]).map(x=>[x.roster_id,x])),nm=Object.fromEntries((users||[]).map(u=>[u.user_id,u.metadata?.team_name||u.display_name]));
  const teams=aliveRosters(rosters).filter(r=>r.roster_id!==mine.roster_id).map(r=>{const m=by[r.roster_id];
    return{name:nm[r.owner_id]||`Team ${r.roster_id}`,starters:realIds(m&&Array.isArray(m.starters)&&m.starters.length?m.starters:r.starters),pts:+(m&&m.points)||0}});
  return{teams,myPoints:+(by[mine.roster_id]&&by[mine.roster_id].points)||0};
}
// This week's opponent from Sleeper's matchups: their set lineup, live points, and team name
function opponent(mine,mm,rosters,users){
  if(!Array.isArray(mm))return null;
  const me=mm.find(x=>x.roster_id===mine.roster_id);if(!me||me.matchup_id==null)return null;
  const them=mm.find(x=>x.matchup_id===me.matchup_id&&x.roster_id!==mine.roster_id);if(!them)return null;
  const r=(rosters||[]).find(x=>x.roster_id===them.roster_id),u=(users||[]).find(x=>r&&x.user_id===r.owner_id);
  return{name:u?.metadata?.team_name||u?.display_name||`Team ${them.roster_id}`,starters:realIds(them.starters),points:+them.points||0,myPoints:+me.points||0};
}
// Chance to win from projected points: normal model, each team's score spread ~22% of its projection
function winProb(a,b){
  const sd=Math.sqrt(Math.pow(Math.max(10,0.22*a),2)+Math.pow(Math.max(10,0.22*b),2)),z=(a-b)/sd;
  const t=1/(1+0.3275911*Math.abs(z)/Math.SQRT2),y=1-((((1.061405429*t-1.453152027)*t+1.421413741)*t-0.284496736)*t+0.254829592)*t*Math.exp(-z*z/2);
  return 0.5*(1+(z<0?-y:y));
}
// Guillotine: the chance you're the week's lowest score. Each team's score varies around its projection (about 22%,
// at least 10 points, like the win chance), simulated a few thousand times.
function chopOdds(me,others,sims=4000,rng=Math.random){
  const all=[{name:"You",me:true,...me},...others],sd=t=>Math.max(10,0.22*t.proj);
  const g=()=>{let u=0,v=0;while(!u)u=rng();while(!v)v=rng();return Math.sqrt(-2*Math.log(u))*Math.cos(2*Math.PI*v)};
  let low=0;
  for(let s=0;s<sims;s++){let mine=0,min=Infinity;for(const t of all){const x=t.proj+sd(t)*g();if(t.me)mine=x;if(x<min)min=x}if(mine===min)low++}
  const sorted=all.slice().sort((a,b)=>a.proj-b.proj);
  return{risk:low/sims,rank:sorted.length-sorted.findIndex(t=>t.me),left:all.length,me:all[0],lowest:sorted.filter(t=>!t.me).slice(0,2),
    live:all.some(t=>t.pts>0)?all.slice().sort((a,b)=>(a.pts||0)-(b.pts||0)):null};
}
function chopHtml(c,week){
  const pc=Math.round(c.risk*100),safe=100-pc,low=c.lowest.map(t=>`${esc(t.name)} ${t.proj.toFixed(1)}`).join(" · ");
  const liveRank=c.live?c.live.length-c.live.findIndex(t=>t.me):null,liveLow=c.live?c.live.find(t=>!t.me):null;
  return`<div class="mu chop"><div class="mu-top"><span>🪓 Week ${week} · ${c.left} teams left</span><span class="mu-p ${pc<=15?"up":"down"}">${pc}% chop risk</span></div>`+
    `<div class="mu-bar"><i style="width:${Math.min(98,Math.max(2,safe))}%"></i></div>`+
    `<div class="mu-s">Projected: you <b>${c.me.proj.toFixed(1)}</b> (${ordinal(c.rank)} of ${c.left}) · lowest: ${low}</div>`+
    (c.live?`<div class="mu-s">Live: you <b>${(c.me.pts||0).toFixed(1)}</b> (${ordinal(liveRank)} of ${c.left})${liveLow?` · lowest ${esc(liveLow.name)} ${(liveLow.pts||0).toFixed(1)}`:""}</div>`:"")+`</div>`;
}
const ordinal=n=>n+(n%100>=11&&n%100<=13?"th":["th","st","nd","rd"][n%10]||"th");
function matchupHtml(o,my,cur,them,week){
  const p=winProb(my,them),pc=Math.round(p*100),live=o.points+o.myPoints>0;
  return`<div class="mu"><div class="mu-top"><span>Week ${week} vs <b>${esc(o.name)}</b></span><span class="mu-p ${pc>=50?"up":"down"}">${pc}% to win</span></div>`+
    `<div class="mu-bar"><i style="width:${Math.min(98,Math.max(2,pc))}%"></i></div>`+
    `<div class="mu-s">Projected: you <b>${my.toFixed(1)}</b> · them <b>${them.toFixed(1)}</b>${Math.abs(cur-my)>=0.05?` · your current lineup ${cur.toFixed(1)}`:""}${live?` · score ${o.myPoints.toFixed(1)}–${o.points.toFixed(1)}`:""}</div></div>`;
}
