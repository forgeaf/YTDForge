"use strict";
(() => {
 const $ = id => document.getElementById(id), dialog = $("manualDialog");
 let pages = [], page = 1, zoom = 1, fitPage = false, textView = false, pending = null;
 const reader = $("manualReader"), paper = $("manualPaper"), contents = $("manualContents"), links = $("manualLinks");
 function sizePage() {
   paper.style.width = Math.round(zoom * 100) + "%";
   paper.style.maxWidth = fitPage ? Math.max(100,Math.floor((reader.clientHeight-28)*612/792)) + "px" : Math.round(zoom * 900) + "px";
   $("manualMinus").disabled = !pages.length || textView || zoom <= .7;
   $("manualPlus").disabled = !pages.length || textView || zoom >= 2.5;
   $("manualFit").disabled = !pages.length || textView;
   $("manualFitPage").disabled = !pages.length || textView;
   $("manualFit").textContent = zoom === 1 || fitPage ? "Fit width" : Math.round(zoom * 100) + "% · Fit";
 }
 function renderContents() {
   const q = $("manualSearch").value.trim().toLocaleLowerCase();
   const matching = pages.filter(p => !q || (p.title + "\n" + p.text).toLocaleLowerCase().includes(q));
   contents.replaceChildren();
   for (const p of matching) {
     const b = document.createElement("button");
     b.type = "button"; b.className = "manual-toc"; b.textContent = String(p.page).padStart(2,"0") + "  " + p.title;
     if (p.page === page) b.setAttribute("aria-current","page");
     b.addEventListener("click", () => showPage(p.page)); contents.append(b);
   }
   $("manualSearchStatus").textContent = q ? matching.length + " matching section" + (matching.length === 1 ? "" : "s") : "";
 }
 function showPage(n) {
   if (!Number.isInteger(n) || n < 1 || n > pages.length) return;
   page = n; const p = pages[n - 1];
   $("manualPage").textContent = "Page " + page + " / " + pages.length;
   $("manualPrev").disabled = page === 1; $("manualNext").disabled = page === pages.length;
   $("manualTextToggle").disabled = false; $("manualTextToggle").textContent = textView ? "Page view" : "Text view";
   $("manualTextToggle").setAttribute("aria-pressed",String(textView));
   $("manualImage").src = "/manual/page-" + String(n).padStart(2,"0") + ".png"; $("manualImage").alt = p.title + " — page " + n;
   $("manualText").textContent = p.text; $("manualText").hidden = !textView; paper.hidden = textView;
   $("manualError").hidden = true; links.replaceChildren();
   for (const l of p.links) {
     if (!Number.isInteger(l.page) || l.page < 1 || l.page > pages.length || !Array.isArray(l.rect) || l.rect.length !== 4 || l.rect.some(v => !Number.isFinite(v) || v < 0 || v > 100)) continue;
     const b = document.createElement("button"); b.type = "button"; b.className = "manual-link"; b.title = l.label; b.setAttribute("aria-label",l.label);
     ["left","top","width","height"].forEach((name,i) => b.style[name] = l.rect[i] + "%");
     b.addEventListener("click",() => showPage(l.page)); links.append(b);
   }
   sizePage(); renderContents(); reader.scrollTop = 0; reader.scrollLeft = 0;
 }
 async function load() {
   if (pages.length) return showPage(page);
   if (pending) return pending;
   $("manualError").hidden = false; $("manualError").textContent = "Loading offline manual…";
   pending = (async () => {
     try {
       const res = await fetch("/manual/manifest.json"); if (!res.ok) throw new Error("Manual is unavailable");
       const data = await res.json();
       if (!Array.isArray(data.pages) || !data.pages.length || data.pages.some((p,i) => p.page !== i + 1 || typeof p.text !== "string" || typeof p.title !== "string" || !Array.isArray(p.links))) throw new Error("Invalid manual index");
       pages = data.pages; showPage(1);
     } catch (err) {
       $("manualPage").textContent = "Manual unavailable"; $("manualError").textContent = "The page viewer could not load. Download the PDF instead, or restart the application and try again.";
     } finally { pending = null; }
   })();
   return pending;
 }
 $("manualOpen").addEventListener("click",() => { if (!dialog.open) dialog.showModal(); return load(); });
 $("manualClose").addEventListener("click",() => dialog.close());
 $("manualSearch").addEventListener("input",renderContents);
 $("manualPrev").addEventListener("click",() => showPage(page-1));
 $("manualNext").addEventListener("click",() => showPage(page+1));
 $("manualTextToggle").addEventListener("click",() => { textView = !textView; showPage(page); });
 $("manualMinus").addEventListener("click",() => { fitPage=false; zoom = Math.max(.7,Math.round((zoom-.15)*100)/100); sizePage(); });
 $("manualPlus").addEventListener("click",() => { fitPage=false; zoom = Math.min(2.5,Math.round((zoom+.15)*100)/100); sizePage(); });
 $("manualFit").addEventListener("click",() => { fitPage=false; zoom=1; sizePage(); });
 $("manualFitPage").addEventListener("click",() => {fitPage=true;zoom=1;sizePage();});
 if(typeof ResizeObserver==="function")new ResizeObserver(()=>{if(fitPage)sizePage();}).observe(reader);
})();
