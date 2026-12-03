/* Student/teacher question finder and custom quiz. */
(function () {
  "use strict";

  const QUESTIONS = window.FINDER_QUESTIONS || [];
  const BY_ID = new Map(QUESTIONS.map((q) => [q.id, q]));
  const TOPICS = [
    ["A1","Kinematics"],["A2","Forces and momentum"],["A3","Work, energy and power"],["A4","Rigid body mechanics"],
    ["A5","Galilean and special relativity"],["B1","Thermal energy transfers"],["B2","Greenhouse effect"],["B3","Gas laws"],
    ["B4","Thermodynamics"],["B5","Current and circuits"],["C1","Simple harmonic motion"],["C2","Wave model"],
    ["C3","Wave phenomena"],["C4","Standing waves and resonance"],["C5","Doppler effect"],["D1","Gravitational fields"],
    ["D2","Electric and magnetic fields"],["D3","Motion in electromagnetic fields"],["D4","Induction"],
    ["E1","Structure of the atom"],["E2","Quantum physics"],["E3","Radioactive decay"],["E4","Fission"],
    ["E5","Fusion and stars"],["T3","Mathematics (units and measurement)"]
  ];
  const TOPIC_TITLE = Object.fromEntries(TOPICS);
  const state = {
    auth: null,
    view: "finder",
    filters: { topic:"", level:"", year:"", mode:"", search:"", definition:false },
    limit: 60,
    selected: new Set(),
    round: [],
    index: 0,
    choice: "",
    revealed: false,
    answers: [],
    quizStartedAt: null,
    quizLevel: "SL",
    attemptKey: "",
    saved: ""
  };

  function esc(v) { return String(v == null ? "" : v).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c])); }
  function toast(m) { const e=document.getElementById("toast"); if(!e)return; e.textContent=m; e.classList.add("show"); clearTimeout(toast.t); toast.t=setTimeout(()=>e.classList.remove("show"),2200); }
  function setAccount(auth) {
    const name=auth&&(auth.profile?.display_name||auth.user?.email);
    const n=document.getElementById("accountName"), o=document.getElementById("signOutBtn"), t=document.getElementById("teacherDashLink");
    if(n){n.textContent=name||"";n.classList.toggle("hidden",!name);} if(o)o.classList.toggle("hidden",!auth||!["student","teacher"].includes(auth.status)); if(t)t.classList.toggle("hidden",!auth||auth.status!=="teacher");
  }
  function questionNumber(q) { return q.text.match(/^\s*(\d{1,3})\./)?.[1] || ""; }
  function shuffle(values) { const a=values.slice(); for(let i=a.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]];} return a; }
  function yearOptions() {
    return [...new Set(QUESTIONS.flatMap(q => q.years || []))].sort().map(y=>`<option value="${y}">${y}</option>`).join("");
  }
  function topicOptions() {
    return TOPICS.map(([c,t])=>`<option value="${c}">${c} — ${esc(t)}</option>`).join("");
  }
  function filtered() {
    const f=state.filters; const words=f.search.trim().toLowerCase();
    return QUESTIONS.filter(q => {
      if(f.topic && q.topic!==f.topic) return false;
      if(f.level && !q.levels.includes(f.level)) return false;
      if(f.year && !q.years.includes(f.year)) return false;
      if(f.mode && q.displayMode!==f.mode) return false;
      if(f.definition && !q.definitionStyle) return false;
      if(words && !((q.text||"")+" "+q.id+" "+q.topic+" "+q.source).toLowerCase().includes(words)) return false;
      return true;
    });
  }
  function images(q) { return (q.images && q.images.length) ? q.images : [q.image].filter(Boolean); }
  function imageLink(q, cls="qimage") {
    return images(q).map(src=>`<a href="${esc(src)}" target="_blank" rel="noopener"><img class="${cls}" src="${esc(src)}" alt="${esc(q.id)}" loading="lazy"></a>`).join("");
  }

  function renderLogin(message) {
    setAccount(null);
    document.getElementById("app").innerHTML = `<div class="hero"><h1>Question Finder</h1><p>Sign in to browse and select questions.</p></div>
      <div class="authcard"><h1>Sign in</h1><p>Students use the username and password from the teacher. Teachers use their email address.</p>
      <form class="auth-form" onsubmit="submitFinderLogin(event)"><label for="finderId">Username or email</label><input id="finderId" autocomplete="username" autocapitalize="none" spellcheck="false" required>
      <label for="finderPassword">Password</label><input id="finderPassword" type="password" autocomplete="current-password" required><button class="btn primary" type="submit" id="finderLoginBtn">Sign in</button></form>
      <div class="form-error" id="finderLoginError">${esc(message||"")}</div></div>`;
    const i=document.getElementById("finderId"); if(i)i.focus();
  }
  function renderError(message) { setAccount(null); document.getElementById("app").innerHTML=`<div class="authcard"><h1>Could not load Question Finder</h1><p>${esc(message||"Try signing in again.")}</p><button class="btn primary" onclick="finderBoot()">Try again</button></div>`; }

  function renderFilters() {
    const f=state.filters;
    return `<section class="toolbar card">
      <div class="field"><label for="topicFilter">Topic</label><select class="input" id="topicFilter" onchange="finderSetFilter('topic',this.value)"><option value="">All topics</option>${topicOptions()}</select></div>
      <div class="field"><label for="levelFilter">Level</label><select class="input" id="levelFilter" onchange="finderSetFilter('level',this.value)"><option value="">SL + HL</option><option value="SL">SL</option><option value="HL">HL</option></select></div>
      <div class="field"><label for="yearFilter">Year</label><select class="input" id="yearFilter" onchange="finderSetFilter('year',this.value)"><option value="">All years</option>${yearOptions()}</select></div>
      <div class="field"><label for="modeFilter">Display</label><select class="input" id="modeFilter" onchange="finderSetFilter('mode',this.value)"><option value="">All</option><option value="text">Text</option><option value="text+image">Text + diagram</option><option value="image">Image required</option></select></div>
      <div class="field" style="flex:2"><label for="searchFilter">Search question text</label><input class="input" id="searchFilter" value="${esc(f.search)}" placeholder="e.g. momentum, gas, unit" onchange="finderSetFilter('search',this.value)" onkeydown="if(event.key==='Enter')finderSetFilter('search',this.value)"></div>
      <label class="toggle"><input type="checkbox" ${f.definition?"checked":""} onchange="finderSetFilter('definition',this.checked)"> Definition-style</label>
    </section>`;
  }

  function renderSelectionBar() {
    const n=state.selected.size;
    return `<div class="selection-bar"><b>${n} selected</b><span class="grow"></span>
      <button class="btn ghost" type="button" onclick="finderClearSelection()">Clear</button>
      <button class="btn primary" type="button" onclick="finderStartSelected()" ${n?"":"disabled"}>Start selected quiz</button>
      <button class="btn ghost" type="button" onclick="finderExportPdf()" ${n?"":"disabled"}>Export selected PDF</button></div>`;
  }

  function cardHtml(q, index) {
    const checked=state.selected.has(q.id);
    const parts=images(q);
    return `<article class="qcard ${checked?"selected":""}">
      <div class="qhead"><b>${esc(q.id)}</b><span class="pill ${q.levels.includes("HL")&&!q.levels.includes("SL")?"hl":""}">${esc(q.levels.join(" + "))}</span><span class="pill">${esc(q.topic)}</span><span class="spacer"></span><label class="toggle"><input type="checkbox" ${checked?"checked":""} onchange="finderToggle('${esc(q.id)}',this.checked)"> Select</label></div>
      <div class="qmeta"><span>${esc(q.source)}</span>${parts.length>1?`<span class="pill">${parts.length} image parts</span>`:""}</div>
      ${parts.length?`<button class="result-image-wrap" type="button" onclick="finderPreview('${esc(q.id)}')" aria-label="Preview ${esc(q.id)}"><img class="result-image" src="${esc(parts[0])}" alt="${esc(q.id)}" loading="lazy"></button>`:'<div class="empty" style="padding:18px">No image available.</div>'}
      <div class="actions"><button class="btn ghost" type="button" onclick="finderPreview('${esc(q.id)}')">Preview</button><a class="btn ghost" href="${esc(parts[0]||q.image)}" target="_blank" rel="noopener">View original</a></div>
    </article>`;
  }

  function renderFinder() {
    setAccount(state.auth);
    const all=filtered(); const shown=all.slice(0,state.limit);
    const matchingSelected=all.filter(q=>state.selected.has(q.id)).length;
    const allMatchingSelected=all.length>0 && matchingSelected===all.length;
    const someMatchingSelected=matchingSelected>0 && !allMatchingSelected;
    document.getElementById("app").innerHTML=`<div class="hero"><h1>Question Finder</h1><p>Search the active MC bank, read text-based questions, select questions and start a custom quiz.</p></div>
      ${state.auth.status==="teacher"?'<div class="notice warn" style="margin-bottom:12px">Teacher practice mode — custom quiz attempts are not saved.</div>':''}
      ${renderFilters()}
      <div class="toolbar-line"><span class="sub"><b>${all.length}</b> questions match · showing ${shown.length}</span>
        <label class="toggle select-all-toggle"><input id="finderSelectAll" type="checkbox" ${allMatchingSelected?"checked":""} ${all.length?"":"disabled"} onchange="finderToggleAllMatching(this.checked)"> Select all matching <b>(${all.length.toLocaleString()})</b></label>
      </div>
      ${renderSelectionBar()}
      <div class="result-grid">${shown.map(cardHtml).join("")||'<div class="empty" style="grid-column:1/-1">No questions match these filters.</div>'}</div>
      ${shown.length<all.length?`<div class="loadmore"><button class="btn primary" onclick="finderMore()">Load more</button></div>`:""}
      <p class="sub" style="margin-top:14px">${QUESTIONS.length} active current-syllabus MCs. Diagram questions retain their original crop; text-based questions can be read directly.</p>`;
    const map={topic:"topicFilter",level:"levelFilter",year:"yearFilter",mode:"modeFilter"};
    for(const [k,id] of Object.entries(map)){const e=document.getElementById(id);if(e)e.value=state.filters[k];}
    const selectAllBox=document.getElementById("finderSelectAll");
    if(selectAllBox) selectAllBox.indeterminate=someMatchingSelected;
  }

  function previewQuestion(id) {
    const q=BY_ID.get(id); if(!q)return;
    const w=window.open("","_blank","width=900,height=800");
    if(!w)return;
    w.document.write(`<!doctype html><title>${esc(q.id)}</title><style>body{font:14px system-ui;padding:20px;max-width:1000px;margin:auto}img{display:block;max-width:100%;height:auto;border:1px solid #ddd;border-radius:8px;margin:8px 0;background:#fff}.pill{background:#eef2ff;padding:3px 8px;border-radius:20px;font-size:11px}</style><h2>${esc(q.id)} <span class="pill">${esc(q.topic)}</span></h2><p>${esc(q.source)}</p>${images(q).map(s=>`<img src="${esc(new URL(s,location.href).href)}">`).join("")}`);
    w.document.close();
  }

  function startSelected() {
    if(!state.selected.size){toast("Select at least one question.");return;}
    state.round=[...state.selected].map(id=>BY_ID.get(id)).filter(Boolean);
    state.round=shuffle(state.round);
    state.index=0; state.choice=""; state.revealed=false; state.answers=[]; state.saved="";
    state.quizStartedAt=Date.now(); state.attemptKey=QuizAuth.newAttemptId();
    state.quizLevel=state.round.some(q=>q.levels.includes("HL"))?"HL":"SL";
    state.view="quiz"; renderQuiz(); window.scrollTo({top:0,behavior:"smooth"});
  }

  function renderQuiz() {
    if(state.index>=state.round.length){finishQuiz();return;}
    const q=state.round[state.index]; const selected=state.choice; const revealed=state.revealed;
    const imgs=images(q);
    document.getElementById("app").innerHTML=`<div class="quiz-wrap">
      <div class="quiz-head"><div><h1>Custom quiz</h1><p>${state.index+1} of ${state.round.length} · ${state.auth.status==="teacher"?"teacher practice — not saved":"progress will be saved"}</p></div><button class="btn ghost" onclick="exitQuiz()">Exit</button></div>
      <div class="card quiz-card"><div class="quiz-meta"><span class="pill">${esc(q.id)}</span><span class="pill">${esc(q.topic)} — ${esc(q.topicTitle)}</span><span class="pill">${esc(q.levels.join(" + "))}</span></div>
      <p class="sub">${esc(q.source)}</p>
      ${imgs.length?`<div>${imgs.map(s=>`<img class="quiz-image" src="${esc(s)}" alt="${esc(q.id)}" loading="eager">`).join("")}</div>`:'<div class="empty" style="padding:18px">No image available for this question.</div>'}
      <div class="choices">${["A","B","C","D"].map(l=>{let c="choice";if(selected===l)c+=" selected";if(revealed&&l===q.answer)c+=" correct";if(revealed&&selected===l&&selected!==q.answer)c+=" wrong";return `<button class="${c}" type="button" onclick="finderChoose('${l}')" ${revealed?"disabled":""}>${l}</button>`;}).join("")}</div>
      ${revealed?`<div class="feedback ${selected===q.answer?"correct":"wrong"}">${selected===q.answer?"Correct":"Wrong — correct answer is "+esc(q.answer)}</div>`:""}
      <div class="quiz-actions"><span class="grow"></span>${revealed?`<button class="btn primary" onclick="finderNext()">${state.index+1<state.round.length?"Next question":"Finish"}</button>`:`<button class="btn primary" onclick="finderSubmit()" ${selected?"":"disabled"}>Submit</button>`}</div></div></div>`;
  }

  function finderChoose(letter) { if(state.revealed)return; state.choice=letter; renderQuiz(); }
  function finderSubmit() {
    if(!state.choice||state.revealed)return;
    const q=state.round[state.index]; const correct=state.choice===q.answer;
    state.answers.push({qid:q.id,selected:[state.choice],answer:q.answer,result:correct?"correct":"learn",count:correct?1:0,marks:1,topic:q.topic,topicTitle:q.topicTitle,source:q.source,type:q.definitionStyle?"definition":"mc"});
    state.revealed=true; renderQuiz();
  }
  function finderNext() { state.index++; state.choice=""; state.revealed=false; if(state.index>=state.round.length)finishQuiz(); else renderQuiz(); }

  async function finishQuiz() {
    const total=state.round.length; const correct=state.answers.filter(a=>a.result==="correct").length; const wrong=total-correct;
    const status=state.auth.status==="teacher"?"Teacher practice mode — this attempt is not saved.":"";
    document.getElementById("app").innerHTML=`<div class="card result-card"><h1>Custom quiz complete</h1><p>${correct} of ${total} correct</p><div class="score">${correct} / ${total}</div><div class="save-status ${status?"":""}" id="finderSaveStatus">${status||"Saving attempt…"}</div><div class="actions" style="justify-content:center;margin-top:16px"><button class="btn primary" onclick="startSelected()">Repeat selection</button><button class="btn ghost" onclick="exitQuiz()">Back to finder</button></div></div>`;
    if(state.auth.status!=="teacher"){
      try{
        const completed=Date.now();
        const payload={clientAttemptId:state.attemptKey,level:state.quizLevel,mode:"all",selection:"CUSTOM",totalQuestions:total,correctCount:correct,almostCount:0,learnCount:wrong,durationSeconds:Math.max(0,Math.round((completed-state.quizStartedAt)/1000)),startedAt:new Date(state.quizStartedAt||completed).toISOString(),completedAt:new Date(completed).toISOString(),answers:state.answers};
        const result=await QuizAuth.recordAttempt(payload);
        const el=document.getElementById("finderSaveStatus");
        if(result.ok){el.textContent="Attempt saved.";el.className="save-status saved";}
        else if(result.queued){el.textContent="Saved on this device; will retry.";el.classList.add("queued");}
        else {el.textContent=result.message||"Attempt not saved.";el.className="save-status error";}
      }catch(e){const el=document.getElementById("finderSaveStatus");if(el){el.textContent=e.message||"Attempt not saved.";el.className="save-status error";}}
    }
  }

  function exitQuiz() { state.view="finder"; renderFinder(); window.scrollTo({top:0,behavior:"smooth"}); }
  function setFilter(k,v) { state.filters[k]=v; if(k==="search")state.limit=60; renderFinder(); }
  function toggle(id,checked) { if(checked)state.selected.add(id);else state.selected.delete(id); renderFinder(); }
  function clearSelection() { state.selected.clear(); renderFinder(); }
  function toggleAllMatching(checked) {
    for(const q of filtered()) {
      if(checked) state.selected.add(q.id);
      else state.selected.delete(q.id);
    }
    renderFinder();
  }
  function selectAllMatching() { toggleAllMatching(true); }
  function more() { state.limit+=60; renderFinder(); }

  async function exportPdf() {
    const JsPDF=window.jspdf&&window.jspdf.jsPDF;
    if(!JsPDF){toast("PDF library did not load.");return;}
    const chosen=[...state.selected].map(id=>BY_ID.get(id)).filter(Boolean);
    if(!chosen.length){toast("Select at least one question.");return;}
    toast("Preparing PDF…");
    const pdf=new JsPDF({unit:"pt",format:"a4"}); const W=595.28,H=841.89,M=34,bottom=820;
    let y=M;
    const header=()=>{pdf.setFont("helvetica","bold");pdf.setFontSize(15);pdf.text("Question Finder — Selected Questions",M,32);pdf.setFont("helvetica","normal");pdf.setFontSize(9);pdf.text(`Student: ${state.auth.profile?.display_name||state.auth.user?.email||""}`,M,49);pdf.text(new Date().toLocaleDateString(undefined,{year:"numeric",month:"long",day:"numeric"}),W-M,49,{align:"right"});pdf.setDrawColor(205,212,225);pdf.line(M,59,W-M,59);y=72;};
    for(let i=0;i<chosen.length;i++){
      const q=chosen[i];
      if(i>0){pdf.addPage();header();}
      pdf.setFont("helvetica","bold");pdf.setFontSize(9);pdf.setTextColor(47,69,168);
      pdf.text(`${q.id}  ·  ${q.source}  ·  ${q.topic}`,M,y);y+=13;pdf.setTextColor(20,20,20);
      const parts=images(q);
      let drew=false;
      for(const src of parts){
        try{
          const img=await loadImage(src);
          if(y+30>=bottom){pdf.addPage();header();}
          const availW=W-2*M, availH=bottom-y-8;
          const scale=Math.min(availW/img.width,availH/img.height);
          const iw=img.width*scale,ih=img.height*scale;
          pdf.addImage(img.data,"JPEG",M,y,iw,ih,undefined,"FAST");y+=ih+10;drew=true;
        }catch(_){}
      }
      if(!drew){pdf.setFont("helvetica","normal");pdf.setFontSize(10);pdf.text("Image unavailable.",M,y);y+=18;}
    }
    pdf.addPage();header();pdf.setFont("helvetica","bold");pdf.setFontSize(13);pdf.text("Answer Key",M,y);y+=20;pdf.setFontSize(8);
    for(const q of chosen){if(y>790){pdf.addPage();header();}pdf.text(`${q.id}  ${q.answer}`,M,y);y+=11;}
    const pages=pdf.getNumberOfPages();for(let i=1;i<=pages;i++){pdf.setPage(i);pdf.setFont("helvetica","normal");pdf.setFontSize(7);pdf.setTextColor(102,112,133);pdf.text(`Page ${i} of ${pages}`,W-M,824,{align:"right"});}
    pdf.save(`question-finder-${new Date().toISOString().slice(0,10)}.pdf`);toast("PDF exported.");
  }

  function loadImage(url){return new Promise((resolve,reject)=>{const img=new Image();img.crossOrigin="anonymous";img.onload=()=>{const c=document.createElement("canvas");c.width=img.naturalWidth;c.height=img.naturalHeight;const x=c.getContext("2d");x.fillStyle="#fff";x.fillRect(0,0,c.width,c.height);x.drawImage(img,0,0);resolve({data:c.toDataURL("image/jpeg",0.92),width:img.naturalWidth,height:img.naturalHeight});};img.onerror=reject;img.src=url;});}

  async function submitLogin(event) {
    event.preventDefault();const id=document.getElementById("finderId"),pw=document.getElementById("finderPassword"),err=document.getElementById("finderLoginError"),btn=document.getElementById("finderLoginBtn");
    if(!id||!pw||!err||!btn)return;err.textContent="";btn.disabled=true;btn.textContent="Signing in…";
    try{await QuizAuth.signIn(id.value,pw.value);await boot();}catch(e){err.textContent=e.message||"Could not sign in.";}finally{btn.disabled=false;btn.textContent="Sign in";}
  }
  async function signOut(){try{await QuizAuth.signOut();await boot();}catch(e){toast(e.message||"Could not sign out.");}}
  async function boot(){
    setAccount(null);
    document.getElementById("app").innerHTML=`<div class="card" style="max-width:500px;margin:30px auto"><p>Loading Question Finder…</p></div>`;
    if(!window.QuizAuth)return renderError("The account script did not load.");
    if(!QuizAuth.configured)return renderError("Account configuration is incomplete.");
    try{const auth=await QuizAuth.getState();state.auth=auth;if(auth.status==="signed_out")return renderLogin();if(auth.status==="unlinked")return renderError(auth.message||"Your account is not linked to a class roster.");if(auth.status==="student"||auth.status==="teacher"){state.view="finder";return renderFinder();}return renderError(auth.message||"Unexpected account state.");}catch(e){return renderError(e.message||"Could not load your account.");}
  }

  window.finderSetFilter=setFilter; window.finderToggle=toggle; window.finderClearSelection=clearSelection; window.finderToggleAllMatching=toggleAllMatching; window.finderSelectVisible=selectAllMatching; window.finderSelectAllMatching=selectAllMatching; window.finderMore=more; window.finderStartSelected=startSelected; window.finderExportPdf=exportPdf; window.finderPreview=previewQuestion; window.finderChoose=finderChoose; window.finderSubmit=finderSubmit; window.finderNext=finderNext; window.exitQuiz=exitQuiz; window.submitFinderLogin=submitLogin; window.finderSignOut=signOut; window.finderBoot=boot;
  boot();
})();
